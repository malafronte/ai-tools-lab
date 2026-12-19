export function reconcileLinks(db) {
  const result = {
    linkedWorkerThreads: 0,
    rootThreadsUpdated: 0,
    usageLinkedToRun: 0,
    ambiguousWorkers: 0,
    supersededTurnDeltas: 0,
    crossSourceMatches: 0,
    attemptsWorkerBackfilled: 0,
    attemptsObservedUpdated: 0,
  }

  db.exec('BEGIN IMMEDIATE;')
  try {
    // 0. REV2-03: passaggio deterministico e rieseguibile che ricostruisce worker_thread_id
    // sugli attempts a partire dagli events già presenti nel DB (indipendente dall'ordine dei file).
    const backfillInfo = db.prepare(`
      UPDATE attempts
      SET worker_thread_id = (
        SELECT e.worker_thread_id
        FROM events e
        WHERE e.run_id = attempts.run_id
          AND e.attempt = attempts.attempt
          AND e.worker_thread_id IS NOT NULL
        ORDER BY e.rev DESC
        LIMIT 1
      )
      WHERE worker_thread_id IS NULL
        AND EXISTS (
          SELECT 1 FROM events e
          WHERE e.run_id = attempts.run_id
            AND e.attempt = attempts.attempt
            AND e.worker_thread_id IS NOT NULL
        )
    `).run()
    result.attemptsWorkerBackfilled = Number(backfillInfo.changes || 0)

    // 1. REV5-05: riconciliazione 1-a-1 IDEMPOTENTE e strettamente O(N) tra 'request' e 'turn_delta'.
    // Usa code con cursore avanzante O(1) sulla chiave composita completa così anche migliaia di
    // richieste identiche nello stesso turno vengono abbinate in tempo lineare.
    const reqRows = db.prepare(`
      SELECT id, thread_id, turn_id, at, input_tokens, output_tokens, total_tokens
      FROM usage
      WHERE source = 'codex-native' AND granularity = 'request' AND thread_id IS NOT NULL
      ORDER BY at ASC, id ASC
    `).all().map(r => ({ ...r, ts: Date.parse(r.at || '') }))
    const tdRows = db.prepare(`
      SELECT id, thread_id, turn_id, at, input_tokens, output_tokens, total_tokens, attribution_status
      FROM usage
      WHERE source = 'codex-native' AND granularity = 'turn_delta' AND thread_id IS NOT NULL
      ORDER BY at ASC, id ASC
    `).all().map(td => ({ ...td, ts: Date.parse(td.at || '') }))

    const pushQueue = (map, key, item) => {
      let q = map.get(key)
      if (!q) {
        q = { items: [], cursor: 0 }
        map.set(key, q)
      }
      q.items.push(item)
    }

    const exactQueues = new Map()
    const tdByTurnTotal = new Map()
    const tdByNullTurnTotal = new Map()
    const tdByThread = new Map()
    for (const td of tdRows) {
      if (td.turn_id && td.input_tokens !== null && td.output_tokens !== null && td.total_tokens !== null) {
        pushQueue(exactQueues, `${td.thread_id}|${td.turn_id}|${td.input_tokens}|${td.output_tokens}|${td.total_tokens}`, td)
      }
      if (td.turn_id) {
        pushQueue(tdByTurnTotal, `${td.thread_id}|${td.turn_id}|${td.total_tokens ?? 'null'}`, td)
      } else {
        pushQueue(tdByNullTurnTotal, `${td.thread_id}|${td.total_tokens ?? 'null'}`, td)
      }
      pushQueue(tdByThread, td.thread_id, td)
    }

    const matchedTdIds = new Set()
    const isTdCompatible = (r, td, requireTimeWindow) => {
      if (matchedTdIds.has(td.id)) return false
      if (r.total_tokens !== null && td.total_tokens !== null && r.total_tokens !== td.total_tokens) return false
      if (r.input_tokens !== null && td.input_tokens !== null && r.input_tokens !== td.input_tokens) return false
      if (r.output_tokens !== null && td.output_tokens !== null && r.output_tokens !== td.output_tokens) return false
      if (requireTimeWindow) {
        return Number.isFinite(r.ts) && Number.isFinite(td.ts) && Math.abs(r.ts - td.ts) <= 5000
      }
      return true
    }

    const consumeExact = (q) => {
      if (!q) return null
      while (q.cursor < q.items.length) {
        const cand = q.items[q.cursor++]
        if (!matchedTdIds.has(cand.id)) return cand
      }
      return null
    }

    const consumeFromQueue = (q, r, requireTimeWindow) => {
      if (!q) return null
      if (requireTimeWindow && Number.isFinite(r.ts)) {
        const minTs = r.ts - 5000
        const maxTs = r.ts + 5000
        while (q.cursor < q.items.length && (matchedTdIds.has(q.items[q.cursor].id) || (Number.isFinite(q.items[q.cursor].ts) && q.items[q.cursor].ts < minTs))) {
          q.cursor++
        }
        for (let i = q.cursor; i < q.items.length; i++) {
          const td = q.items[i]
          if (Number.isFinite(td.ts) && td.ts > maxTs) break
          if (isTdCompatible(r, td, true)) return td
        }
        return null
      }
      while (q.cursor < q.items.length && matchedTdIds.has(q.items[q.cursor].id)) {
        q.cursor++
      }
      for (let i = q.cursor; i < q.items.length; i++) {
        const td = q.items[i]
        if (isTdCompatible(r, td, false)) return td
      }
      return null
    }

    const unmatchedReqs = []
    // Pass 1: abbinamento O(1) su chiave composita completa (thread, turn, in, out, total)
    for (const r of reqRows) {
      if (r.turn_id && r.input_tokens !== null && r.output_tokens !== null && r.total_tokens !== null) {
        const q = exactQueues.get(`${r.thread_id}|${r.turn_id}|${r.input_tokens}|${r.output_tokens}|${r.total_tokens}`)
        const match = consumeExact(q)
        if (match) {
          matchedTdIds.add(match.id)
          continue
        }
      }
      unmatchedReqs.push(r)
    }

    // Pass 2: fallback per turn_delta con campi null o turn_id assente
    for (const r of unmatchedReqs) {
      let match = null
      if (r.turn_id) {
        match = consumeFromQueue(tdByTurnTotal.get(`${r.thread_id}|${r.turn_id}|${r.total_tokens ?? 'null'}`), r, false)
      }
      if (!match) {
        match = consumeFromQueue(tdByNullTurnTotal.get(`${r.thread_id}|${r.total_tokens ?? 'null'}`), r, true)
      }
      if (!match && !r.turn_id) {
        match = consumeFromQueue(tdByThread.get(r.thread_id), r, true)
      }
      if (match) matchedTdIds.add(match.id)
    }

    const updTd = db.prepare('UPDATE usage SET attribution_status = ? WHERE id = ?')
    for (const td of tdRows) {
      const targetStatus = matchedTdIds.has(td.id) ? 'superseded' : (td.thread_id ? 'thread' : 'unattributed')
      if (td.attribution_status !== targetStatus) {
        updTd.run(targetStatus, td.id)
      }
      if (matchedTdIds.has(td.id)) result.supersededTurnDeltas++
    }

    // 1b. REV4-05: deduplica cross-source idempotente e O(N) Codex nativo vs Codex Router.
    // - Stesso response_id + provider/input/output/total compatibili → 'superseded' (exact).
    // - Stesso response_id + campi incompatibili → 'conflict' (resta ATTIVA nei totali!).
    // - Senza response_id condiviso, corrispondenza esatta (provider+model+in+out+total+<=10s) → 'ambiguous'.
    // - Altrimenti → 'unattributed'.
    const nativeActive = db.prepare(`
      SELECT id, response_id, provider, model, input_tokens, output_tokens, total_tokens, at
      FROM usage
      WHERE source = 'codex-native' AND attribution_status != 'superseded'
      ORDER BY at ASC, id ASC
    `).all().map(nr => ({ ...nr, ts: Date.parse(nr.at || '') }))
    const nativeByResp = new Map()
    const nativeBySignature = new Map()
    for (const nr of nativeActive) {
      if (nr.response_id) {
        if (!nativeByResp.has(nr.response_id)) nativeByResp.set(nr.response_id, [])
        nativeByResp.get(nr.response_id).push(nr)
      }
      if (nr.provider && nr.model && Number.isFinite(nr.input_tokens) && Number.isFinite(nr.output_tokens) && Number.isFinite(nr.total_tokens)) {
        const sig = `${nr.provider}|${nr.model}|${nr.input_tokens}|${nr.output_tokens}|${nr.total_tokens}`
        pushQueue(nativeBySignature, sig, nr)
      }
    }

    const routerRows = db.prepare(`
      SELECT id, response_id, provider, model, input_tokens, output_tokens, total_tokens, at, attribution_status
      FROM usage
      WHERE source = 'codex-router'
      ORDER BY at ASC, id ASC
    `).all().map(rr => ({ ...rr, ts: Date.parse(rr.at || '') }))
    const now = new Date().toISOString()
    const updRouter = db.prepare('UPDATE usage SET attribution_status = ? WHERE id = ?')
    const insLink = db.prepare(`
      INSERT OR IGNORE INTO links (id, from_type, from_id, to_type, to_id, method, evidence, confidence, status, created_at)
      VALUES (?, 'usage', ?, 'usage', ?, 'cross_source_match', ?, ?, ?, ?)
    `)

    for (const rr of routerRows) {
      let targetStatus = 'unattributed'
      if (rr.response_id && nativeByResp.has(rr.response_id)) {
        const exactMatches = nativeByResp.get(rr.response_id)
        if (exactMatches.length === 1) {
          const em = exactMatches[0]
          const provCompatible = !em.provider || !rr.provider || em.provider === rr.provider
          const totalCompatible = em.total_tokens === null || rr.total_tokens === null || em.total_tokens === rr.total_tokens
          const inCompatible = em.input_tokens === null || rr.input_tokens === null || em.input_tokens === rr.input_tokens
          const outCompatible = em.output_tokens === null || rr.output_tokens === null || em.output_tokens === rr.output_tokens
          if (provCompatible && totalCompatible && inCompatible && outCompatible) {
            targetStatus = 'superseded'
            insLink.run(`lnk:xs:${rr.id}:${em.id}`, rr.id, em.id, 'response_id_exact', 'exact', 'active', now)
            result.crossSourceMatches++
          } else {
            targetStatus = 'conflict'
            insLink.run(`lnk:xs:${rr.id}:${em.id}`, rr.id, em.id, 'response_id_field_mismatch', 'conflict', 'conflict', now)
          }
        } else if (exactMatches.length > 1) {
          targetStatus = 'conflict'
        }
      } else if (rr.provider && rr.model && Number.isFinite(rr.input_tokens) && Number.isFinite(rr.output_tokens) && Number.isFinite(rr.total_tokens) && Number.isFinite(rr.ts)) {
        const sig = `${rr.provider}|${rr.model}|${rr.input_tokens}|${rr.output_tokens}|${rr.total_tokens}`
        const q = nativeBySignature.get(sig)
        if (q) {
          const minTs = rr.ts - 10000
          const maxTs = rr.ts + 10000
          while (q.cursor < q.items.length && Number.isFinite(q.items[q.cursor].ts) && q.items[q.cursor].ts < minTs) {
            q.cursor++
          }
          for (let i = q.cursor; i < q.items.length; i++) {
            const c = q.items[i]
            if (Number.isFinite(c.ts) && c.ts > maxTs) break
            if (rr.response_id && c.response_id && rr.response_id !== c.response_id) continue
            targetStatus = 'ambiguous'
            break
          }
        }
      }
      if (rr.attribution_status !== targetStatus) {
        updRouter.run(targetStatus, rr.id)
      }
    }

    // 2. Propaga root_thread_id lungo le catene di spawn esplicite (max 6 salti).
    for (let step = 0; step < 6; step++) {
      const info = db.prepare(`
        UPDATE threads
        SET root_thread_id = (
          SELECT COALESCE(p.root_thread_id, p.id)
          FROM threads p
          WHERE p.id = threads.parent_thread_id
        )
        WHERE parent_thread_id IS NOT NULL
          AND (root_thread_id IS NULL OR root_thread_id = parent_thread_id)
          AND EXISTS (
            SELECT 1 FROM threads p
            WHERE p.id = threads.parent_thread_id AND p.root_thread_id IS NOT NULL AND p.root_thread_id != threads.root_thread_id
          )
      `).run()
      result.rootThreadsUpdated += Number(info.changes || 0)
      if (!info.changes) break
    }

    // 3. REV5-04: associazione deterministica e INDIPENDENTE DALL'ORDINE DI SYNC tra worker thread e attempts.
    // Rivaluta SEMPRE tutte le righe usage dei worker coinvolti (non solo run_id IS NULL) usando priorità:
    //   1. turn_id esplicito che matcha esattamente un attempt
    //   2. finestra temporale dell'attempt che matcha esattamente un attempt
    //   3. worker univoco (un solo attempt collegato)
    //   4. altrimenti 'ambiguous' (azzera eventuali link precedenti diventati ambigui e observed_model)
    const workerAttempts = db.prepare(`
      SELECT a.run_id, a.attempt, a.worker_thread_id,
             r.thread_id AS parent_thread_id, r.project_id,
             r.started_at AS run_started_at, r.finished_at AS run_finished_at, r.updated_at AS run_updated_at
      FROM attempts a
      JOIN runs r ON r.run_id = a.run_id
      WHERE a.worker_thread_id IS NOT NULL
      ORDER BY r.started_at ASC, a.run_id ASC, a.attempt ASC
    `).all()

    const involvedRunIds = [...new Set(workerAttempts.map(wa => wa.run_id))]
    const attemptTurns = new Map()
    const attemptTimes = new Map()
    if (involvedRunIds.length > 0) {
      const evRows = db.prepare(`
        SELECT run_id, attempt, turn_id, at
        FROM events
        WHERE run_id IN (${involvedRunIds.map(() => '?').join(',')})
        ORDER BY run_id ASC, attempt ASC, rev ASC
      `).all(...involvedRunIds)
      for (const ev of evRows) {
        const key = `${ev.run_id}#${ev.attempt}`
        if (ev.turn_id) {
          if (!attemptTurns.has(key)) attemptTurns.set(key, new Set())
          attemptTurns.get(key).add(ev.turn_id)
        }
        const ts = Date.parse(ev.at || '')
        if (Number.isFinite(ts)) {
          const cur = attemptTimes.get(key)
          if (!cur) attemptTimes.set(key, { min: ts, max: ts })
          else {
            if (ts < cur.min) cur.min = ts
            if (ts > cur.max) cur.max = ts
          }
        }
      }
    }

    const attemptsByWorker = new Map()
    for (const wa of workerAttempts) {
      if (!attemptsByWorker.has(wa.worker_thread_id)) attemptsByWorker.set(wa.worker_thread_id, [])
      attemptsByWorker.get(wa.worker_thread_id).push(wa)
    }

    const updLink = db.prepare(`
      INSERT INTO links (id, from_type, from_id, to_type, to_id, method, evidence, confidence, status, created_at)
      VALUES (?, 'attempt', ?, 'thread', ?, 'worker_thread_flag', '--worker-thread', ?, 'active', ?)
      ON CONFLICT(id) DO UPDATE SET confidence = excluded.confidence
    `)
    const updUsageAssign = db.prepare(`
      UPDATE usage
      SET run_id = ?, attempt = ?, project_id = COALESCE(project_id, ?), attribution_status = 'run'
      WHERE id = ?
    `)
    const updUsageAmbig = db.prepare(`
      UPDATE usage
      SET run_id = NULL, attempt = NULL, attribution_status = 'ambiguous'
      WHERE id = ?
    `)
    const selWorkerUsage = db.prepare(`
      SELECT id, turn_id, at, run_id, attempt, attribution_status
      FROM usage
      WHERE thread_id = ?
        AND source = 'codex-native'
        AND attribution_status != 'superseded'
      ORDER BY at ASC, id ASC
    `)
    const selObsForAttempt = db.prepare(`
      SELECT provider, model, effort, source
      FROM usage
      WHERE run_id = ? AND attempt = ? AND attribution_status != 'superseded' AND model IS NOT NULL
      ORDER BY at DESC, id DESC
      LIMIT 1
    `)
    const selObsCount = db.prepare(`
      SELECT
        COUNT(DISTINCT CASE WHEN provider IS NOT NULL THEN provider END) AS distinct_providers,
        COUNT(DISTINCT model) AS distinct_models,
        COUNT(DISTINCT CASE WHEN effort IS NOT NULL THEN effort END) AS distinct_efforts
      FROM usage
      WHERE run_id = ? AND attempt = ? AND attribution_status != 'superseded' AND model IS NOT NULL
    `)
    const updAttemptObs = db.prepare(`
      UPDATE attempts
      SET provider = COALESCE(?, provider),
          observed_model = ?,
          observed_effort = COALESCE(?, observed_effort),
          attribution_source = ?,
          confidence = ?
      WHERE run_id = ? AND attempt = ?
    `)
    const clrAttemptObs = db.prepare(`
      UPDATE attempts
      SET observed_model = NULL, observed_effort = NULL, attribution_source = 'planned_only', confidence = 'unverified'
      WHERE run_id = ? AND attempt = ?
    `)

    for (const [workerThreadId, list] of attemptsByWorker.entries()) {
      const uniqueParents = [...new Set(list.map(w => w.parent_thread_id).filter(p => p && p !== workerThreadId))]
      const uniqueProjects = [...new Set(list.map(w => w.project_id).filter(Boolean))]
      if (uniqueParents.length === 1) {
        const upd = db.prepare(`
          UPDATE threads
          SET parent_thread_id = ?,
              root_thread_id = ?,
              project_id = COALESCE(project_id, ?),
              is_orchestrated = 1
          WHERE id = ?
        `).run(uniqueParents[0], uniqueParents[0], uniqueProjects.length === 1 ? uniqueProjects[0] : null, workerThreadId)
        if (upd.changes > 0) result.linkedWorkerThreads++
      } else if (uniqueParents.length > 1) {
        // REV6-07: invalida esplicitamente i collegamenti dedotti quando il worker è condiviso tra più genitori!
        db.prepare(`
          UPDATE threads
          SET parent_thread_id = NULL,
              root_thread_id = NULL,
              is_orchestrated = 1
          WHERE id = ?
        `).run(workerThreadId)
      } else {
        db.prepare(`UPDATE threads SET is_orchestrated = 1 WHERE id = ?`).run(workerThreadId)
      }

      const isUnique = list.length === 1
      for (const wa of list) {
        updLink.run(
          `lnk:att:${wa.run_id}:${wa.attempt}:${workerThreadId}`,
          `${wa.run_id}#${wa.attempt}`,
          workerThreadId,
          isUnique ? 'exact' : 'ambiguous',
          now
        )
      }
      if (!isUnique) result.ambiguousWorkers += list.length

      // Prepara le finestre temporali esplicite solo se ogni attempt ha limiti distinti e reali.
      const attMeta = list.map(wa => {
        const key = `${wa.run_id}#${wa.attempt}`
        const t = attemptTimes.get(key)
        const rStart = wa.run_started_at ? Date.parse(wa.run_started_at) : NaN
        const rEnd = wa.run_finished_at ? Date.parse(wa.run_finished_at) : NaN
        const hasEventSpan = Boolean(t && Number.isFinite(t.min) && Number.isFinite(t.max) && t.max > t.min)
        const hasRunSpan = Number.isFinite(rStart) && Number.isFinite(rEnd) && rEnd > rStart
        return {
          wa,
          key,
          turns: attemptTurns.get(key) || null,
          winStart: hasEventSpan ? t.min - 5000 : (hasRunSpan ? rStart - 5000 : NaN),
          winEnd: hasEventSpan ? t.max + 5000 : (hasRunSpan ? rEnd + 5000 : NaN),
        }
      })

      const wUsage = selWorkerUsage.all(workerThreadId)
      for (const u of wUsage) {
        let target = null
        // Priorità 1: turn_id esplicito
        if (u.turn_id) {
          const turnMatches = attMeta.filter(m => m.turns && m.turns.has(u.turn_id))
          if (turnMatches.length === 1) target = turnMatches[0].wa
        }
        // Priorità 2: finestra temporale stretta dell'attempt (solo se >1 attempt)
        if (!target && !isUnique) {
          const uTs = Date.parse(u.at || '')
          if (Number.isFinite(uTs)) {
            const winMatches = attMeta.filter(m => Number.isFinite(m.winStart) && Number.isFinite(m.winEnd) && uTs >= m.winStart && uTs <= m.winEnd)
            if (winMatches.length === 1) target = winMatches[0].wa
          }
        }
        // Priorità 3: worker univoco
        if (!target && isUnique) {
          target = list[0]
        }

        if (target) {
          if (u.run_id !== target.run_id || u.attempt !== target.attempt || u.attribution_status !== 'run') {
            updUsageAssign.run(target.run_id, target.attempt, target.project_id, u.id)
            result.usageLinkedToRun++
          }
        } else if (u.run_id !== null || u.attempt !== null || u.attribution_status !== 'ambiguous') {
          // Priorità 4: ambiguo (azzera anche eventuali link precedentemente dedotti!)
          updUsageAmbig.run(u.id)
        }
      }

      // Ricalcola observed_model / observed_effort / confidence da zero per ogni attempt del worker.
      for (const wa of list) {
        const obs = selObsForAttempt.get(wa.run_id, wa.attempt)
        if (obs) {
          const cntRow = selObsCount.get(wa.run_id, wa.attempt)
          const dProv = Number(cntRow?.distinct_providers || 0)
          const dMod = Number(cntRow?.distinct_models || 0)
          const dEff = Number(cntRow?.distinct_efforts || 0)
          let attrSrc = obs.source
          let conf = 'verified'
          if (dMod > 1) {
            attrSrc = `${obs.source}:multi-model`
            conf = 'mixed_models'
          } else if (dProv > 1) {
            attrSrc = `${obs.source}:multi-provider`
            conf = 'mixed_providers'
          } else if (dEff > 1) {
            attrSrc = `${obs.source}:multi-effort`
            conf = 'mixed_efforts'
          }
          const uInfo = updAttemptObs.run(obs.provider, obs.model, obs.effort, attrSrc, conf, wa.run_id, wa.attempt)
          result.attemptsObservedUpdated += Number(uInfo.changes || 0)
        } else {
          clrAttemptObs.run(wa.run_id, wa.attempt)
        }
      }
    }

    // Propaga nuovamente root_thread_id dopo lo Step 3 così le catene multi-livello sono coerenti.
    for (let step = 0; step < 6; step++) {
      const info = db.prepare(`
        UPDATE threads
        SET root_thread_id = (
          SELECT COALESCE(p.root_thread_id, p.id)
          FROM threads p
          WHERE p.id = threads.parent_thread_id
        )
        WHERE parent_thread_id IS NOT NULL
          AND (root_thread_id IS NULL OR root_thread_id = parent_thread_id)
          AND EXISTS (
            SELECT 1 FROM threads p
            WHERE p.id = threads.parent_thread_id AND p.root_thread_id IS NOT NULL AND p.root_thread_id != threads.root_thread_id
          )
      `).run()
      result.rootThreadsUpdated += Number(info.changes || 0)
      if (!info.changes) break
    }

    db.exec('COMMIT;')
  } catch (err) {
    try { db.exec('ROLLBACK;') } catch {}
    throw err
  }

  return result
}

export function computeCoverage(db, { projectId = null, scope = 'global', fromIso = null, toIso = null } = {}) {
  const conds = ["source != 'codex-router-cache'", "attribution_status != 'superseded'"]
  const params = []
  if (scope === 'project' && !projectId) {
    conds.push('1 = 0')
  } else if (projectId) {
    conds.push('project_id = ?')
    params.push(projectId)
  }
  if (fromIso) {
    conds.push('at >= ?')
    params.push(fromIso)
  }
  if (toIso) {
    conds.push('at <= ?')
    params.push(toIso)
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''

  const row = db.prepare(`
    SELECT
      COUNT(*) AS totalEvents,
      SUM(CASE WHEN thread_id IS NOT NULL THEN 1 ELSE 0 END) AS threadAttributed,
      SUM(CASE WHEN run_id IS NOT NULL THEN 1 ELSE 0 END) AS runAttributed,
      SUM(CASE WHEN project_id IS NOT NULL THEN 1 ELSE 0 END) AS projectAttributed,
      SUM(CASE WHEN attribution_status = 'ambiguous' THEN 1 ELSE 0 END) AS ambiguousEvents,
      SUM(CASE WHEN effort IS NOT NULL AND effort != '' THEN 1 ELSE 0 END) AS withEffort,
      SUM(CASE WHEN input_tokens IS NOT NULL AND cached_input_tokens IS NOT NULL THEN 1 ELSE 0 END) AS withCacheData,
      SUM(CASE WHEN source = 'codex-native' THEN 1 ELSE 0 END) AS codexNativeEvents,
      SUM(CASE WHEN source = 'codex-router' THEN 1 ELSE 0 END) AS codexRouterEvents,
      COALESCE(SUM(COALESCE(total_tokens, 0)), 0) AS totalTokens,
      COALESCE(SUM(CASE WHEN thread_id IS NOT NULL THEN COALESCE(total_tokens, 0) ELSE 0 END), 0) AS attributedTokens
    FROM usage
    ${where}
  `).get(...params)

  const total = Number(row?.totalEvents || 0)
  const attr = Number(row?.threadAttributed || 0)
  const totalTok = Number(row?.totalTokens || 0)
  const attrTok = Number(row?.attributedTokens || 0)
  const overlapWarning = Number(row?.codexNativeEvents || 0) > 0 && Number(row?.codexRouterEvents || 0) > 0

  return {
    totalEvents: total,
    attributedEvents: attr,
    unattributedEvents: Math.max(0, total - attr),
    ambiguousEvents: Number(row?.ambiguousEvents || 0),
    runAttributedEvents: Number(row?.runAttributed || 0),
    projectAttributedEvents: Number(row?.projectAttributed || 0),
    attributionPct: total > 0 ? Math.round((attr / total) * 1000) / 10 : null,
    totalTokens: totalTok,
    attributedTokens: attrTok,
    tokenAttributionPct: totalTok > 0 ? Math.round((attrTok / totalTok) * 1000) / 10 : null,
    effortCoveragePct: total > 0 ? Math.round((Number(row?.withEffort || 0) / total) * 1000) / 10 : null,
    cacheCoveragePct: total > 0 ? Math.round((Number(row?.withCacheData || 0) / total) * 1000) / 10 : null,
    overlapWarning,
    overlapNote: overlapWarning
      ? 'codex-native e codex-router sono entrambi presenti nello stesso intervallo: verificare eventuali richieste osservate da entrambe le fonti.'
      : null,
  }
}
