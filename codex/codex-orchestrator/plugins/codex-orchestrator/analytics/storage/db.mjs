import fs from 'node:fs'
import { join, dirname } from 'node:path'
import { ensureDir0700, rejectLink } from '../paths.mjs'

export const SCHEMA_VERSION = 5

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
    migrateDb(db, dbPath)
  } else {
    db.exec('PRAGMA busy_timeout = 5000;')
  }
  return db
}

export function migrateDb(db, dbPath = null) {
  const current = getSchemaVersion(db)
  if (current >= SCHEMA_VERSION) return { from: current, to: current, migrated: false }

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

  return { from: current, to: SCHEMA_VERSION, migrated: true }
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

function deleteProjectDataInTx(db, projectId) {
  const proj = db.prepare('SELECT id, root_hash FROM projects WHERE id = ?').get(projectId)
  if (!proj) return { deleted: false, runsRemoved: 0 }
  const runs = db.prepare('SELECT run_id FROM runs WHERE project_id = ?').all(projectId)
  for (const r of runs) {
    db.prepare('DELETE FROM events WHERE run_id = ?').run(r.run_id)
    db.prepare('DELETE FROM attempts WHERE run_id = ?').run(r.run_id)
    addExclusion(db, 'run', r.run_id, 'project_deleted')
  }
  db.prepare('DELETE FROM feedback_summary WHERE project_id = ?').run(projectId)
  db.prepare('DELETE FROM usage WHERE project_id = ?').run(projectId)
  db.prepare('DELETE FROM runs WHERE project_id = ?').run(projectId)
  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
  addExclusion(db, 'project', proj.root_hash, 'project_deleted')
  return { deleted: true, runsRemoved: runs.length }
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
      for (const src of ['orchestrator', 'codex-native', 'codex-router', 'codex-router-cache']) {
        setSourceCutoff(db, src, nowIso)
      }
      db.exec('DELETE FROM charges; DELETE FROM links; DELETE FROM events; DELETE FROM attempts; DELETE FROM feedback_summary; DELETE FROM usage; DELETE FROM runs; DELETE FROM threads; DELETE FROM projects; DELETE FROM imports;')
    } else if (projectId) {
      const res = deleteProjectDataInTx(db, projectId)
      db.exec('COMMIT;')
      return res
    } else {
      if (source) {
        if (source === 'orchestrator' || source === 'review-loop') purgeReviews(db, beforeIso)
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
