import fs from 'node:fs'
import { join, dirname } from 'node:path'
import { ensureDir0700, rejectLink } from '../paths.mjs'
import { isId, validateAnalyticsRow } from '../catalog.mjs'
import { smartProjectKeyForRoot, resolveSmartProject } from '../smart-projects.mjs'

export const SCHEMA_VERSION = 5
export const SMART_ANALYTICS_SCHEMA_VERSION = 2

let sqliteModulePromise = null

export async function loadSqlite() {
  if (!sqliteModulePromise) {
    sqliteModulePromise = import('node:sqlite')
  }
  return sqliteModulePromise
}

export async function checkSqliteSupport() {
  try {
    const mod = await loadSqlite()
    if (typeof mod.DatabaseSync !== 'function') {
      return {
        supported: false,
        version: process.version,
        error: 'node:sqlite caricato ma DatabaseSync non è disponibile',
      }
    }
    return { supported: true, version: process.version, error: null }
  } catch (err) {
    return {
      supported: false,
      version: process.version,
      error: err?.message || 'Modulo node:sqlite non disponibile in questa versione di Node.js',
    }
  }
}

const MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS schema_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        pseudonym TEXT UNIQUE NOT NULL,
        root_hash TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'folder',
        included INTEGER NOT NULL DEFAULT 1,
        excluded_at TEXT,
        worktree_group TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY,
        pseudonym TEXT UNIQUE NOT NULL,
        project_id TEXT,
        parent_thread_id TEXT,
        root_thread_id TEXT,
        source TEXT NOT NULL DEFAULT 'orchestrator',
        model_provider TEXT,
        started_at TEXT,
        updated_at TEXT,
        custom_label TEXT,
        is_orchestrated INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS runs (
        run_id TEXT PRIMARY KEY,
        project_id TEXT,
        thread_id TEXT,
        profile TEXT NOT NULL,
        setup_name TEXT,
        setup_origin TEXT,
        config_hash TEXT,
        role TEXT NOT NULL,
        category TEXT NOT NULL,
        complexity INTEGER,
        risk INTEGER,
        uncertainty INTEGER,
        score INTEGER,
        initial_level INTEGER,
        requested_level INTEGER,
        effective_level INTEGER,
        supervisor_model TEXT,
        supervisor_effort TEXT,
        mode TEXT,
        sensitive INTEGER NOT NULL DEFAULT 0,
        started_at TEXT,
        updated_at TEXT,
        finished_at TEXT,
        status TEXT,
        final_action TEXT,
        total_attempts INTEGER NOT NULL DEFAULT 0,
        total_corrections INTEGER NOT NULL DEFAULT 0,
        total_help INTEGER NOT NULL DEFAULT 0,
        schema_version INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS attempts (
        run_id TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        stage TEXT NOT NULL,
        worker_thread_id TEXT,
        requested_model TEXT,
        requested_effort TEXT,
        observed_model TEXT,
        observed_effort TEXT,
        provider TEXT,
        started_at TEXT,
        finished_at TEXT,
        duration_ms INTEGER,
        assisted INTEGER NOT NULL DEFAULT 0,
        outcome TEXT,
        reported_cost REAL,
        source_scope TEXT NOT NULL DEFAULT 'project',
        PRIMARY KEY (run_id, attempt)
      );

      CREATE TABLE IF NOT EXISTS events (
        run_id TEXT NOT NULL,
        rev INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        help_id TEXT,
        action TEXT,
        attempt INTEGER,
        worker_thread_id TEXT,
        turn_id TEXT,
        at TEXT,
        PRIMARY KEY (run_id, rev)
      );

      CREATE TABLE IF NOT EXISTS usage (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        granularity TEXT NOT NULL,
        project_id TEXT,
        thread_id TEXT,
        run_id TEXT,
        attempt INTEGER,
        turn_id TEXT,
        response_id TEXT,
        at TEXT NOT NULL,
        provider TEXT,
        model TEXT,
        requested_model TEXT,
        effort TEXT,
        endpoint TEXT,
        input_tokens INTEGER,
        cached_input_tokens INTEGER,
        cache_write_tokens INTEGER,
        output_tokens INTEGER,
        reasoning_tokens INTEGER,
        total_tokens INTEGER,
        reasoning_included INTEGER,
        duration_ms INTEGER,
        first_token_ms INTEGER,
        response_start_ms INTEGER,
        http_status INTEGER,
        status INTEGER,
        generation_outcome TEXT,
        retries INTEGER,
        upstream_attempts_count INTEGER,
        failover_from TEXT,
        stream_aborted INTEGER NOT NULL DEFAULT 0,
        attribution_status TEXT NOT NULL DEFAULT 'unattributed',
        dedup_key TEXT UNIQUE
      );

      CREATE TABLE IF NOT EXISTS links (
        id TEXT PRIMARY KEY,
        from_type TEXT NOT NULL,
        from_id TEXT NOT NULL,
        to_type TEXT NOT NULL,
        to_id TEXT NOT NULL,
        method TEXT NOT NULL,
        evidence TEXT,
        confidence TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS charges (
        id TEXT PRIMARY KEY,
        usage_id TEXT NOT NULL,
        amount_nanodollars INTEGER,
        currency TEXT NOT NULL DEFAULT 'USD',
        cost_kind TEXT NOT NULL,
        regime TEXT,
        pricing_version_id TEXT,
        cache_discount_nanodollars INTEGER,
        quality TEXT NOT NULL DEFAULT 'estimated',
        at TEXT NOT NULL,
        FOREIGN KEY (usage_id) REFERENCES usage(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS feedback_summary (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        run_id TEXT,
        category TEXT NOT NULL,
        dimension TEXT NOT NULL,
        rating INTEGER,
        source TEXT NOT NULL,
        weight REAL,
        model TEXT,
        effort TEXT,
        role TEXT,
        at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS imports (
        source TEXT NOT NULL,
        file_key TEXT NOT NULL,
        byte_offset INTEGER NOT NULL DEFAULT 0,
        file_size INTEGER NOT NULL DEFAULT 0,
        mtime_ms INTEGER NOT NULL DEFAULT 0,
        last_valid_line INTEGER NOT NULL DEFAULT 0,
        parser_version TEXT NOT NULL DEFAULT '1',
        records_imported INTEGER NOT NULL DEFAULT 0,
        anomalies_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (source, file_key)
      );

      CREATE TABLE IF NOT EXISTS pricing_versions (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        access_channel TEXT NOT NULL DEFAULT 'api',
        currency TEXT NOT NULL DEFAULT 'USD',
        input_per_m REAL,
        cache_per_m REAL,
        output_per_m REAL,
        reasoning_per_m REAL,
        per_request REAL,
        valid_from TEXT NOT NULL,
        valid_to TEXT,
        source_note TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scenarios (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        baseline TEXT NOT NULL,
        filters_json TEXT,
        assumptions_json TEXT,
        method_version TEXT NOT NULL DEFAULT '1',
        result_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS exclusions (
        entity_type TEXT NOT NULL,
        entity_key TEXT NOT NULL,
        reason TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (entity_type, entity_key)
      );

      CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id);
      CREATE INDEX IF NOT EXISTS idx_runs_thread ON runs(thread_id);
      CREATE INDEX IF NOT EXISTS idx_runs_started ON runs(started_at);
      CREATE INDEX IF NOT EXISTS idx_runs_category ON runs(category);
      CREATE INDEX IF NOT EXISTS idx_runs_profile ON runs(profile);
      CREATE INDEX IF NOT EXISTS idx_attempts_outcome ON attempts(outcome);
      CREATE INDEX IF NOT EXISTS idx_attempts_model ON attempts(observed_model, observed_effort);
      CREATE INDEX IF NOT EXISTS idx_attempts_worker ON attempts(worker_thread_id);
      CREATE INDEX IF NOT EXISTS idx_events_type ON events(event_type);
      CREATE INDEX IF NOT EXISTS idx_usage_at ON usage(at);
      CREATE INDEX IF NOT EXISTS idx_usage_source ON usage(source);
      CREATE INDEX IF NOT EXISTS idx_usage_project ON usage(project_id);
      CREATE INDEX IF NOT EXISTS idx_usage_thread ON usage(thread_id);
      CREATE INDEX IF NOT EXISTS idx_usage_model ON usage(provider, model);
      CREATE INDEX IF NOT EXISTS idx_usage_attribution ON usage(attribution_status);
      CREATE INDEX IF NOT EXISTS idx_charges_usage ON charges(usage_id);
      CREATE INDEX IF NOT EXISTS idx_feedback_cat ON feedback_summary(category, model, effort);
      CREATE INDEX IF NOT EXISTS idx_threads_parent ON threads(parent_thread_id);
      CREATE INDEX IF NOT EXISTS idx_threads_root ON threads(root_thread_id);
      CREATE INDEX IF NOT EXISTS idx_links_to ON links(to_type, to_id);
      CREATE INDEX IF NOT EXISTS idx_links_from ON links(from_type, from_id);
    `,
  },
  {
    version: 2,
    sql: `
      ALTER TABLE attempts ADD COLUMN planned_model TEXT;
      ALTER TABLE attempts ADD COLUMN planned_effort TEXT;
      ALTER TABLE attempts ADD COLUMN attribution_source TEXT DEFAULT 'planned_only';
      ALTER TABLE attempts ADD COLUMN confidence TEXT DEFAULT 'unverified';
      UPDATE attempts SET planned_model = COALESCE(planned_model, requested_model, observed_model),
                          planned_effort = COALESCE(planned_effort, requested_effort, observed_effort)
        WHERE planned_model IS NULL;
    `,
  },
  {
    version: 3,
    sql: `
      ALTER TABLE attempts ADD COLUMN execution_status TEXT;
    `,
  },
  {
    version: 4,
    sql: `
      -- REV10-03: ricostruisce lo stato operativo dei tentativi preesistenti
      -- (database v2 e v3) a partire dagli eventi già registrati.
      -- Vince l'ultimo evento del tentativo: 'unavailable' resta indisponibile,
      -- qualunque altro evento prova che il tentativo è stato eseguito.
      -- I tentativi senza alcun evento restano sconosciuti (NULL) e gli esiti
      -- di apprendimento (outcome) non vengono mai modificati.
      UPDATE attempts
      SET execution_status = (
        SELECT CASE WHEN e.event_type = 'unavailable' THEN 'unavailable' ELSE 'executed' END
        FROM events e
        WHERE e.run_id = attempts.run_id
          AND e.attempt = attempts.attempt
        ORDER BY e.rev DESC
        LIMIT 1
      )
      WHERE execution_status IS NULL
        AND EXISTS (
          SELECT 1 FROM events e2
          WHERE e2.run_id = attempts.run_id
            AND e2.attempt = attempts.attempt
        );
    `,
  },
  {
    version: 5,
    sql: `
      CREATE TABLE IF NOT EXISTS review_campaigns (
        campaign_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        started_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        state TEXT NOT NULL, revision INTEGER NOT NULL,
        quality TEXT NOT NULL, log_digest TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS review_project ON review_campaigns(project_id, started_at);
      CREATE INDEX IF NOT EXISTS review_state ON review_campaigns(state, updated_at);
      CREATE INDEX IF NOT EXISTS review_time ON review_campaigns(started_at);

      -- Solo campi proiettati e pseudonimi. Le viste leggono gli stessi eventi
      -- del checkpoint, senza materializzare più copie della cronologia.
      CREATE TABLE IF NOT EXISTS review_events (
        campaign_id TEXT NOT NULL REFERENCES review_campaigns(campaign_id) ON DELETE CASCADE,
        rev INTEGER NOT NULL, event_id TEXT NOT NULL, at TEXT NOT NULL,
        type TEXT NOT NULL, payload TEXT NOT NULL, digest TEXT NOT NULL,
        PRIMARY KEY(campaign_id, rev), UNIQUE(campaign_id, event_id)
      );
      CREATE INDEX IF NOT EXISTS review_type ON review_events(type, at);
      CREATE UNIQUE INDEX IF NOT EXISTS review_accepted_report
        ON review_events(campaign_id, json_extract(payload,'$.round'), json_extract(payload,'$.reviewedVersion'))
        WHERE type = 'review_submitted';
      CREATE UNIQUE INDEX IF NOT EXISTS review_evaluation
        ON review_events(campaign_id, json_extract(payload,'$.findingId'), json_extract(payload,'$.fixAttemptId'))
        WHERE type = 'finding_evaluated';
      CREATE TABLE IF NOT EXISTS review_run_links (
        campaign_id TEXT NOT NULL REFERENCES review_campaigns(campaign_id) ON DELETE CASCADE,
        run_key TEXT NOT NULL, run_id TEXT REFERENCES runs(run_id) ON DELETE SET NULL,
        unit_id TEXT, phase TEXT, round INTEGER, fix_pass INTEGER,
        PRIMARY KEY(campaign_id, run_key)
      );
      CREATE INDEX IF NOT EXISTS review_phase ON review_run_links(phase, run_id);
      CREATE TABLE IF NOT EXISTS review_run_findings (
        campaign_id TEXT NOT NULL, run_key TEXT NOT NULL, finding_id TEXT NOT NULL,
        PRIMARY KEY(campaign_id, run_key, finding_id),
        FOREIGN KEY(campaign_id, run_key) REFERENCES review_run_links(campaign_id, run_key) ON DELETE CASCADE
      );
      CREATE VIEW IF NOT EXISTS review_rounds AS
        SELECT campaign_id, rev, at, type, json_extract(payload,'$.round') AS round, payload
        FROM review_events WHERE type IN ('review_submitted','review_rejected');
      CREATE VIEW IF NOT EXISTS review_finding_events AS
        SELECT campaign_id, rev, at, type, json_extract(payload,'$.findingId') AS finding_id, payload
        FROM review_events WHERE json_extract(payload,'$.findingId') IS NOT NULL;
      CREATE VIEW IF NOT EXISTS review_findings AS
        SELECT * FROM review_finding_events WHERE type = 'finding_registered';
      CREATE VIEW IF NOT EXISTS review_coverage AS
        SELECT r.campaign_id, r.rev, r.round, json_extract(c.value,'$.cellId') AS cell_id,
          json_extract(c.value,'$.status') AS status, json_extract(c.value,'$.proofRef') AS proof_ref
        FROM review_rounds r, json_each(r.payload,'$.coverage') c WHERE r.type = 'review_submitted';
    `,
  },
]

const SMART_SCHEMA_SQL = `
      CREATE TABLE IF NOT EXISTS smart_history (
        id TEXT PRIMARY KEY, at TEXT NOT NULL, project_key TEXT NOT NULL,
        chat TEXT NOT NULL, turn TEXT, kind TEXT NOT NULL, action TEXT,
        reasons TEXT, model TEXT, net INTEGER, threshold INTEGER, outcome TEXT,
        worker TEXT
      );
      CREATE INDEX IF NOT EXISTS smart_history_time ON smart_history(at DESC);
      CREATE INDEX IF NOT EXISTS smart_history_chat ON smart_history(project_key,chat,at);
      CREATE TABLE IF NOT EXISTS smart_decisions (
        project_key TEXT NOT NULL,
        decision_id TEXT NOT NULL,
        request_group_id TEXT NOT NULL,
        supervisor_ref TEXT NOT NULL,
        algorithm_version TEXT NOT NULL,
        setup_version TEXT NOT NULL,
        action TEXT NOT NULL,
        reasons_json TEXT NOT NULL,
        score INTEGER,
        level INTEGER,
        provider TEXT,
        model TEXT,
        effort TEXT,
        estimated_net_context_tokens INTEGER,
        confidence TEXT,
        report_token_limit INTEGER,
        threshold INTEGER,
        role TEXT NOT NULL,
        category TEXT NOT NULL,
        complexity INTEGER NOT NULL,
        risk INTEGER NOT NULL,
        uncertainty INTEGER NOT NULL,
        independent INTEGER NOT NULL,
        estimates_json TEXT NOT NULL,
        estimate_provenance TEXT NOT NULL,
        estimate_coverage TEXT NOT NULL,
        coverage TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_revision INTEGER NOT NULL,
        terminal INTEGER NOT NULL DEFAULT 0,
        final_event_id TEXT,
        outcome TEXT,
        verification TEXT NOT NULL,
        finished_at TEXT,
        observed_external_tokens INTEGER,
        report_token_estimate INTEGER,
        report_token_limit_observed INTEGER,
        report_within_limit INTEGER,
        evidence_count INTEGER,
        reconciled_at TEXT,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        project_ref TEXT,
        conversation_ref TEXT,
        observed_openai_tokens INTEGER,
        reference_openai_tokens INTEGER,
        external_tokens INTEGER,
        costs_by_currency_json TEXT NOT NULL DEFAULT '{}',
        correlation_status TEXT NOT NULL DEFAULT 'unresolved',
        correlation_method TEXT,
        PRIMARY KEY (project_key, decision_id)
      );
      CREATE TABLE IF NOT EXISTS smart_events (
        project_key TEXT NOT NULL,
        event_id TEXT NOT NULL,
        request_group_id TEXT NOT NULL,
        decision_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        type TEXT NOT NULL,
        at TEXT NOT NULL,
        run_ref TEXT,
        payload_json TEXT NOT NULL,
        source_file TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        PRIMARY KEY (project_key, event_id),
        UNIQUE (project_key, decision_id, revision),
        FOREIGN KEY (project_key, decision_id)
          REFERENCES smart_decisions(project_key, decision_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS smart_workers (
        project_key TEXT NOT NULL,
        decision_id TEXT NOT NULL,
        run_ref TEXT NOT NULL,
        unit_id TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        reservation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        effort TEXT NOT NULL,
        estimated_net_context_tokens INTEGER,
        report_token_limit INTEGER NOT NULL,
        linked_at TEXT NOT NULL,
        linked_event_id TEXT NOT NULL,
        review_link_json TEXT,
        effective_event_id TEXT,
        outcome TEXT,
        verification TEXT,
        observed_external_tokens INTEGER,
        coverage TEXT,
        finished_at TEXT,
        reconciled_at TEXT,
        report_token_estimate INTEGER,
        report_token_limit_observed INTEGER,
        report_within_limit INTEGER,
        evidence_count INTEGER,
        reasons_json TEXT,
        correlation_status TEXT NOT NULL DEFAULT 'unresolved',
        project_id TEXT,
        project_ref TEXT,
        conversation_ref TEXT,
        PRIMARY KEY (project_key, decision_id, run_ref),
        FOREIGN KEY (project_key, decision_id)
          REFERENCES smart_decisions(project_key, decision_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS smart_review_links (
        project_key TEXT NOT NULL,
        decision_id TEXT NOT NULL,
        review_id TEXT NOT NULL,
        author_run_ref TEXT NOT NULL,
        reviewer_run_ref TEXT,
        kind TEXT NOT NULL,
        state TEXT NOT NULL,
        independent INTEGER NOT NULL,
        fresh_context INTEGER NOT NULL,
        max_rounds INTEGER NOT NULL,
        round INTEGER NOT NULL,
        max_correction_passes INTEGER NOT NULL,
        correction_passes_used INTEGER NOT NULL,
        automatic_repeats INTEGER NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        effort TEXT NOT NULL,
        PRIMARY KEY (project_key, review_id),
        FOREIGN KEY (project_key, decision_id)
          REFERENCES smart_decisions(project_key, decision_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS smart_correlations (
        project_key TEXT NOT NULL,
        decision_id TEXT NOT NULL,
        run_ref TEXT NOT NULL,
        run_id TEXT,
        attempt INTEGER,
        worker_thread_id TEXT,
        thread_id TEXT,
        project_id TEXT,
        method TEXT,
        status TEXT NOT NULL,
        candidate_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (project_key, decision_id, run_ref),
        FOREIGN KEY (project_key, decision_id)
          REFERENCES smart_decisions(project_key, decision_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS smart_usage_allocations (
        project_key TEXT NOT NULL,
        request_group_id TEXT NOT NULL,
        decision_id TEXT NOT NULL,
        usage_id TEXT NOT NULL,
        run_id TEXT,
        attempt INTEGER,
        tokens INTEGER NOT NULL,
        at TEXT,
        PRIMARY KEY (project_key, usage_id),
        FOREIGN KEY (project_key, decision_id)
          REFERENCES smart_decisions(project_key, decision_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_smart_decisions_request
        ON smart_decisions(project_key, request_group_id);
      CREATE INDEX IF NOT EXISTS idx_smart_decisions_time
        ON smart_decisions(created_at);
      CREATE INDEX IF NOT EXISTS idx_smart_decisions_project
        ON smart_decisions(project_id);
      CREATE INDEX IF NOT EXISTS idx_smart_decisions_category
        ON smart_decisions(category, setup_version);
      CREATE INDEX IF NOT EXISTS idx_smart_events_decision
        ON smart_events(project_key, decision_id, revision);
      CREATE INDEX IF NOT EXISTS idx_smart_events_time
        ON smart_events(at);
      CREATE INDEX IF NOT EXISTS idx_smart_workers_run
        ON smart_workers(run_ref);
      CREATE INDEX IF NOT EXISTS idx_smart_correlations_run
        ON smart_correlations(run_id);
      CREATE INDEX IF NOT EXISTS idx_smart_usage_decision
        ON smart_usage_allocations(project_key, decision_id);
`

function getSchemaVersion(db) {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_meta'")
    .get()
  if (!row) return 0
  const meta = db.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get()
  const n = Number(meta?.value)
  return Number.isInteger(n) && n >= 0 ? n : 0
}

export async function openAnalyticsDb(analyticsDir, { readOnly = false } = {}) {
  const { DatabaseSync } = await loadSqlite()
  const dbPath = join(analyticsDir, 'analytics.db')
  rejectLink(analyticsDir)
  rejectLink(dbPath)
  if (!readOnly) {
    ensureDir0700(dirname(dbPath))
  }
  const db = readOnly ? new DatabaseSync(dbPath, { readOnly: true }) : new DatabaseSync(dbPath)
  if (!readOnly) {
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA foreign_keys = ON;')
    db.exec('PRAGMA busy_timeout = 5000;')
    try {
      fs.chmodSync(dbPath, 0o600)
    } catch {
      // No-op su Windows.
    }
    try {
      migrateDb(db, dbPath)
    } catch (error) {
      try { db.close() } catch {}
      throw error
    }
  } else {
    db.exec('PRAGMA busy_timeout = 5000;')
  }
  return db
}

export function migrateDb(db, dbPath = null) {
  const current = getSchemaVersion(db)
  if (current >= SCHEMA_VERSION) {
    ensureSmartSchema(db, dbPath)
    return { from: current, to: current, migrated: false }
  }

  if (current > 0 && dbPath && fs.existsSync(dbPath)) {
    const bakPath = `${dbPath}.v${current}.bak`
    try {
      fs.copyFileSync(dbPath, bakPath)
      fs.chmodSync(bakPath, 0o600)
    } catch {
      // Il backup best-effort non blocca la migrazione se lo snapshot è già vuoto.
    }
  }

  for (const m of MIGRATIONS) {
    if (m.version <= current) continue
    db.exec('BEGIN IMMEDIATE;')
    try {
      db.exec(m.sql)
      db.prepare(
        "INSERT INTO schema_meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      ).run(String(m.version))
      db.prepare(
        "INSERT INTO schema_meta (key, value) VALUES ('migrated_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      ).run(new Date().toISOString())
      db.exec('COMMIT;')
    } catch (err) {
      try { db.exec('ROLLBACK;') } catch {}
      throw err
    }
  }

  ensureSmartSchema(db, dbPath)
  return { from: current, to: SCHEMA_VERSION, migrated: true }
}

export function ensureSmartSchema(db, dbPath = null) {
  const hasMeta = Boolean(db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_meta'"
  ).get())
  if (!hasMeta) {
    throw new Error('Schema analitico di base non inizializzato')
  }
  const versionRow = db.prepare(
    "SELECT value FROM schema_meta WHERE key = 'smart_schema_version'"
  ).get()
  const current = Number(versionRow?.value || 0)
  const existingTables = new Set(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'smart_%'"
  ).all().map(row => row.name))
  const requiredTables = [
    'smart_history',
    'smart_decisions', 'smart_events', 'smart_workers',
    'smart_review_links', 'smart_correlations', 'smart_usage_allocations',
  ]
  if (Number.isInteger(current) && current >= SMART_ANALYTICS_SCHEMA_VERSION
      && requiredTables.every(name => existingTables.has(name))) {
    return { from: current, to: current, migrated: false }
  }

  if (dbPath && fs.existsSync(dbPath)) {
    try {
      if (fs.statSync(dbPath).size > 0) {
        const bakPath = `${dbPath}.smart-v${SMART_ANALYTICS_SCHEMA_VERSION}.bak`
        if (!fs.existsSync(bakPath)) {
          fs.copyFileSync(dbPath, bakPath)
          try { fs.chmodSync(bakPath, 0o600) } catch {}
        }
      }
    } catch {
      // Il backup è un'ulteriore protezione; la migrazione resta transazionale.
    }
  }

  db.exec('BEGIN IMMEDIATE;')
  try {
    db.exec(SMART_SCHEMA_SQL)
    db.prepare(
      "INSERT INTO schema_meta (key, value) VALUES ('smart_schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(String(SMART_ANALYTICS_SCHEMA_VERSION))
    db.prepare(
      "INSERT INTO schema_meta (key, value) VALUES ('smart_migrated_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(new Date().toISOString())
    db.exec('COMMIT;')
  } catch (error) {
    try { db.exec('ROLLBACK;') } catch {}
    throw error
  }
  return {
    from: Number.isInteger(current) ? current : 0,
    to: SMART_ANALYTICS_SCHEMA_VERSION,
    migrated: true,
  }
}

export function isExcluded(db, entityType, entityKey) {
  if (!entityKey) return false
  const row = db
    .prepare('SELECT 1 FROM exclusions WHERE entity_type = ? AND entity_key = ?')
    .get(entityType, String(entityKey))
  return Boolean(row)
}

export function addExclusion(db, entityType, entityKey, reason = 'user_deleted') {
  db.prepare(
    'INSERT INTO exclusions (entity_type, entity_key, reason, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(entity_type, entity_key) DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at'
  ).run(entityType, String(entityKey), reason, new Date().toISOString())
}

export function getSourceCutoff(db, source) {
  if (!source) return null
  const row = db
    .prepare("SELECT reason FROM exclusions WHERE entity_type = 'source_cutoff' AND entity_key = ?")
    .get(String(source))
  return row?.reason || null
}

function setSourceCutoff(db, source, isoTimestamp) {
  db.prepare(
    "INSERT INTO exclusions (entity_type, entity_key, reason, created_at) VALUES ('source_cutoff', ?, ?, ?) ON CONFLICT(entity_type, entity_key) DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at"
  ).run(String(source), String(isoTimestamp), isoTimestamp)
}

function purgeReviews(db, beforeIso = null) {
  db.prepare(`INSERT OR IGNORE INTO exclusions(entity_type,entity_key,reason,created_at)
    SELECT 'review_campaign',campaign_id,'purged',? FROM review_campaigns
    WHERE ? IS NULL OR started_at < ?`).run(new Date().toISOString(), beforeIso, beforeIso)
  db.prepare('DELETE FROM review_campaigns WHERE ? IS NULL OR started_at < ?').run(beforeIso, beforeIso)
  const cutoff = beforeIso || new Date().toISOString()
  if ((getSourceCutoff(db, 'review-loop') || '') < cutoff) setSourceCutoff(db, 'review-loop', cutoff)
}

function purgeSmart(db, beforeIso = null, reason = null) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='smart_decisions'").get()) {
    return 0
  }
  db.prepare("DELETE FROM smart_history WHERE ? IS NULL OR at < ?").run(beforeIso, beforeIso)
  const rows = beforeIso
    ? db.prepare('SELECT project_key, decision_id FROM smart_decisions WHERE created_at < ?').all(beforeIso)
    : db.prepare('SELECT project_key, decision_id FROM smart_decisions').all()
  const nowIso = new Date().toISOString()
  const insertExclusion = db.prepare(`INSERT OR IGNORE INTO exclusions
    (entity_type, entity_key, reason, created_at) VALUES ('smart_decision', ?, ?, ?)`)
  const remove = db.prepare(
    'DELETE FROM smart_decisions WHERE project_key = ? AND decision_id = ?'
  )
  for (const row of rows) {
    insertExclusion.run(
      `${row.project_key}:${row.decision_id}`,
      reason || (beforeIso ? 'retention' : 'purged'),
      nowIso
    )
    remove.run(row.project_key, row.decision_id)
  }
  const cutoff = beforeIso || nowIso
  if ((getSourceCutoff(db, 'smart') || '') < cutoff) setSourceCutoff(db, 'smart', cutoff)
  return rows.length
}

function deleteSmartProjectInTx(db, projectKey, reason = 'project_deleted') {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='smart_decisions'").get()) {
    return 0
  }
  db.prepare('DELETE FROM smart_history WHERE project_key = ?').run(projectKey)
  addExclusion(db, 'smart_project', projectKey, reason)
  const removed = Number(
    db.prepare('DELETE FROM smart_decisions WHERE project_key = ?').run(projectKey).changes || 0
  )
  const files = db.prepare("SELECT file_key FROM imports WHERE source = 'smart'").all()
  const removeImport = db.prepare("DELETE FROM imports WHERE source = 'smart' AND file_key = ?")
  for (const file of files) {
    if (String(file.file_key).split('/')[0] === projectKey) removeImport.run(file.file_key)
  }
  return removed
}

function deleteProjectDataInTx(db, projectId) {
  const proj = db.prepare('SELECT id, root_hash, pseudonym FROM projects WHERE id = ?').get(projectId)
  if (!proj) return { deleted: false, runsRemoved: 0 }
  const runs = db.prepare('SELECT run_id FROM runs WHERE project_id = ?').all(projectId)
  for (const r of runs) {
    db.prepare('DELETE FROM events WHERE run_id = ?').run(r.run_id)
    db.prepare('DELETE FROM attempts WHERE run_id = ?').run(r.run_id)
    addExclusion(db, 'run', r.run_id, 'project_deleted')
  }
  let smartDecisionsRemoved = 0
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='smart_decisions'").get()) {
    const linkedKeys = db.prepare(
      'SELECT DISTINCT project_key FROM smart_decisions WHERE project_id = ?'
    ).all(projectId)
    const keys = new Set([
      proj.pseudonym, proj.root_hash, smartProjectKeyForRoot(proj.root_hash),
      ...linkedKeys.map(row => row.project_key),
    ])
    for (const key of keys) {
      if (typeof key === 'string' && key.length > 0) {
        smartDecisionsRemoved += deleteSmartProjectInTx(db, key, 'project_deleted')
      }
    }
    smartDecisionsRemoved += Number(
      db.prepare('DELETE FROM smart_decisions WHERE project_id = ?').run(projectId).changes || 0
    )
  }
  db.prepare('DELETE FROM feedback_summary WHERE project_id = ?').run(projectId)
  db.prepare('DELETE FROM usage WHERE project_id = ?').run(projectId)
  db.prepare('DELETE FROM runs WHERE project_id = ?').run(projectId)
  const projThreads = db.prepare('SELECT id FROM threads WHERE project_id = ?').all(projectId)
  for (const t of projThreads) {
    db.prepare("DELETE FROM links WHERE (from_type = 'thread' AND from_id = ?) OR (to_type = 'thread' AND to_id = ?)").run(t.id, t.id)
  }
  db.prepare('DELETE FROM threads WHERE project_id = ?').run(projectId)
  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
  addExclusion(db, 'project', proj.root_hash, 'project_deleted')
  return { deleted: true, runsRemoved: runs.length, threadsRemoved: projThreads.length, smartDecisionsRemoved }
}

export function deleteProjectData(db, projectId) {
  db.exec('BEGIN IMMEDIATE;')
  try {
    const res = deleteProjectDataInTx(db, projectId)
    db.exec('COMMIT;')
    return res
  } catch (err) {
    try { db.exec('ROLLBACK;') } catch {}
    throw err
  }
}

export function deleteByFilter(db, { projectId = null, source = null, beforeIso = null, all = false } = {}) {
  db.exec('BEGIN IMMEDIATE;')
  try {
    let usageDeleted = 0
    let runsDeleted = 0
    const nowIso = new Date().toISOString()
    if (all) {
      purgeReviews(db)
      purgeSmart(db)
      usageDeleted = db.prepare('SELECT count(*) as c FROM usage').get().c
      runsDeleted = db.prepare('SELECT count(*) as c FROM runs').get().c
      const allRuns = db.prepare('SELECT run_id FROM runs').all()
      for (const r of allRuns) {
        if (String(r.run_id).startsWith('global:')) {
          addExclusion(db, 'global_sample_prefix', String(r.run_id).slice(7), 'purged')
        } else {
          addExclusion(db, 'run', r.run_id, 'purged')
        }
      }
      const allUsage = db.prepare('SELECT dedup_key FROM usage WHERE dedup_key IS NOT NULL').all()
      for (const u of allUsage) {
        addExclusion(db, 'usage_key', u.dedup_key, 'purged')
      }
      for (const src of ['orchestrator', 'codex-native', 'codex-router', 'codex-router-cache', 'smart']) {
        setSourceCutoff(db, src, nowIso)
      }
      db.exec('DELETE FROM charges; DELETE FROM links; DELETE FROM events; DELETE FROM attempts; DELETE FROM feedback_summary; DELETE FROM usage; DELETE FROM smart_decisions; DELETE FROM runs; DELETE FROM threads; DELETE FROM projects; DELETE FROM imports;')
    } else if (projectId) {
      const res = deleteProjectDataInTx(db, projectId)
      db.exec('COMMIT;')
      return res
    } else {
      if (source) {
        if (source === 'orchestrator' || source === 'review-loop') purgeReviews(db, beforeIso)
        if (source === 'smart') purgeSmart(db, beforeIso)
        const info = db.prepare(
          beforeIso
            ? 'DELETE FROM usage WHERE source = ? AND at < ?'
            : 'DELETE FROM usage WHERE source = ?'
        ).run(...(beforeIso ? [source, beforeIso] : [source]))
        usageDeleted = Number(info.changes || 0)
        if (source !== 'review-loop') setSourceCutoff(db, source, beforeIso || nowIso)
        db.prepare('DELETE FROM imports WHERE source = ?').run(source)
      } else if (beforeIso) {
        purgeReviews(db, beforeIso)
        purgeSmart(db, beforeIso)
        const oldRuns = db.prepare('SELECT run_id FROM runs WHERE started_at < ?').all(beforeIso)
        for (const r of oldRuns) {
          db.prepare('DELETE FROM events WHERE run_id = ?').run(r.run_id)
          db.prepare('DELETE FROM attempts WHERE run_id = ?').run(r.run_id)
          if (String(r.run_id).startsWith('global:')) {
            addExclusion(db, 'global_sample_prefix', String(r.run_id).slice(7), 'retention')
          } else {
            addExclusion(db, 'run', r.run_id, 'retention')
          }
        }
        runsDeleted = Number(db.prepare('DELETE FROM runs WHERE started_at < ?').run(beforeIso).changes || 0)
        usageDeleted = Number(db.prepare('DELETE FROM usage WHERE at < ?').run(beforeIso).changes || 0)
        db.prepare('DELETE FROM feedback_summary WHERE at < ?').run(beforeIso)
      }
    }
    db.exec('COMMIT;')
    return { deleted: true, usageDeleted, runsDeleted }
  } catch (err) {
    try { db.exec('ROLLBACK;') } catch {}
    throw err
  }
}

function parseStoredJson(value, fallback) {
  if (typeof value !== 'string' || value.length === 0) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

export function readSmartDecisions(db, filters = {}) {
  const exists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='smart_decisions'"
  ).get()
  if (!exists) return []
  const conds = []
  const params = []
  if (filters.projectId) {
    conds.push('project_id = ?')
    params.push(filters.projectId)
  }
  if (filters.projectKey) {
    conds.push('project_key = ?')
    params.push(filters.projectKey)
  }
  if (filters.project) {
    conds.push('(project_key = ? OR project_id = ? OR project_ref = ?)')
    params.push(filters.project, filters.project, filters.project)
  }
  if (filters.projectRef) {
    conds.push('project_ref = ?')
    params.push(filters.projectRef)
  }
  if (filters.requestGroupId) {
    conds.push('request_group_id = ?')
    params.push(filters.requestGroupId)
  }
  if (filters.setupVersion) {
    conds.push('setup_version = ?')
    params.push(filters.setupVersion)
  }
  if (filters.category) {
    conds.push('category = ?')
    params.push(filters.category)
  }
  if (filters.action) {
    conds.push('action = ?')
    params.push(filters.action)
  }
  if (filters.fromIso) {
    conds.push('created_at >= ?')
    params.push(filters.fromIso)
  }
  if (filters.toIso) {
    conds.push('created_at <= ?')
    params.push(filters.toIso)
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  return db.prepare(
    `SELECT * FROM smart_decisions ${where} ORDER BY created_at ASC, project_key ASC, decision_id ASC`
  ).all(...params).map(row => {
    const project = resolveSmartProject(db, row.project_key)
    return {
    projectKey: row.project_key,
    decisionId: row.decision_id,
    requestGroupId: row.request_group_id,
    supervisorRef: row.supervisor_ref,
    algorithmVersion: row.algorithm_version,
    setupVersion: row.setup_version,
    action: row.action,
    reasons: parseStoredJson(row.reasons_json, []),
    score: row.score,
    level: row.level,
    route: row.provider || row.model || row.effort
      ? { provider: row.provider, model: row.model, effort: row.effort }
      : null,
    estimatedNetContextTokens: row.estimated_net_context_tokens,
    confidence: row.confidence,
    reportTokenLimit: row.report_token_limit,
    threshold: row.threshold,
    role: row.role,
    category: row.category,
    complexity: row.complexity,
    risk: row.risk,
    uncertainty: row.uncertainty,
    independent: row.independent === 1,
    estimates: parseStoredJson(row.estimates_json, null),
    estimateProvenance: row.estimate_provenance,
    estimateCoverage: row.estimate_coverage,
    coverage: row.coverage,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastRevision: row.last_revision,
    terminal: row.terminal === 1,
    finalEventId: row.final_event_id,
    outcome: row.outcome,
    verification: row.verification,
    finishedAt: row.finished_at,
    observedExternalTokens: row.observed_external_tokens,
    reportTokenEstimate: row.report_token_estimate,
    reportTokenLimitObserved: row.report_token_limit_observed,
    reportWithinLimit: row.report_within_limit === null ? null : row.report_within_limit === 1,
    evidenceCount: row.evidence_count,
    reconciledAt: row.reconciled_at,
    projectId: row.project_id ?? project?.id ?? null,
    projectRef: row.project_ref ?? project?.pseudonym ?? row.project_key,
    conversationRef: row.conversation_ref,
    observedOpenAiTokens: row.observed_openai_tokens,
    referenceOpenAiTokens: row.reference_openai_tokens,
    externalTokens: row.external_tokens,
    costsByCurrency: parseStoredJson(row.costs_by_currency_json, {}),
    correlationStatus: row.correlation_status,
    correlationMethod: row.correlation_method,
    }
  })
}

export function readSmartAnalyticsRows(db, filters = {}) {
  return readSmartDecisions(db, filters).map(decision => {
    const directOrBlocked = decision.action === 'direct' || decision.action === 'blocked'
    const externalTokens = decision.externalTokens !== null
      ? decision.externalTokens
      : (directOrBlocked ? 0 : null)
    const observedOpenAiTokens = decision.observedOpenAiTokens
    const referenceOpenAiTokens = decision.referenceOpenAiTokens
    const comparable = decision.action !== 'blocked'
      && decision.verification === 'verified'
      && observedOpenAiTokens !== null
      && referenceOpenAiTokens !== null
    return validateAnalyticsRow({
      decisionId: decision.decisionId,
      projectKey: decision.projectKey,
      requestGroupId: decision.requestGroupId,
      projectRef: decision.projectRef && isId(decision.projectRef) ? decision.projectRef : null,
      conversationRef: decision.conversationRef && isId(decision.conversationRef)
        ? decision.conversationRef : null,
      action: decision.action,
      reasons: decision.reasons,
      category: decision.category,
      role: decision.role,
      complexity: decision.complexity,
      risk: decision.risk,
      uncertainty: decision.uncertainty,
      level: decision.level,
      route: decision.route,
      setupVersion: decision.setupVersion,
      verification: decision.verification,
      coverage: decision.coverage,
      observedOpenAiTokens,
      referenceOpenAiTokens,
      externalTokens,
      deltaTokens: comparable ? referenceOpenAiTokens - observedOpenAiTokens : null,
      comparable,
      excludedReason: comparable ? null : 'no_comparison',
      costsByCurrency: decision.costsByCurrency || {},
    })
  })
}
