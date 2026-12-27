import { createHash, randomUUID } from 'node:crypto'
import { relative, isAbsolute, sep } from 'node:path'
import { loadSettings, isProjectExcludedAt } from './settings.mjs'
import { projectRootHash, resolveAnalyticsPaths } from './paths.mjs'
import { openAnalyticsDb, isExcluded } from './storage/db.mjs'
import { denialReason } from './sources/smart.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')
const collecting = s => s.enabled && !s.syncPaused && s.sources.smart
const label = r => r && [r.provider, r.model, r.effort].join(' · ')

// Best effort. Analytics must never affect hook delivery or operational state.
export async function traceSmart({codexHome, root, chat, turn, kind, decision, threshold,
  event, route, at = new Date().toISOString()}) {
  let db
  try {
    if (!/^chat_[a-f0-9]{32}$/.test(chat)) return false
    const rel = relative(root, codexHome)
    if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) return false
    const settings = loadSettings(codexHome)
    if (!collecting(settings)) return false
    const hash = projectRootHash(root)
    const key = 'project_' + hash.slice(0,32)
    db = await openAnalyticsDb(resolveAnalyticsPaths(codexHome).analyticsDir)
    if (denialReason(settings,key,hash,at,db) || isExcluded(db,'smart_project',key)
        || isExcluded(db,'project',hash)
        || db.prepare('SELECT 1 FROM projects WHERE root_hash=? AND included=0').get(hash)
        || (event && isExcluded(db,'smart_decision',key+':'+event.decisionId))) return false
    const worker = event?.runRef ? digest(key + ':' + event.runRef).slice(0,12) : null
    const token = /^[a-f0-9]{16}$/.test(turn) ? turn : null
    const id = digest(JSON.stringify([key,kind,event?.eventId ?? randomUUID()]))
    const models = decision?.units?.map(u => label(u.route)).filter(Boolean)
    db.prepare(`INSERT OR IGNORE INTO smart_history
      (id,at,project_key,chat,turn,kind,action,reasons,model,net,threshold,outcome,worker)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,at,key,chat,token,kind,
      decision?.action ?? null,decision?.reasons.join(', ') ?? null,
      label(route ?? decision?.route) || models?.join(' / ') || null,
      decision?.estimatedNetContextTokens ?? decision?.diagnostics?.net ?? null,decision ? threshold : null,
      event?.outcome ?? null,worker)
    return true
  } catch { return false } finally { db?.close() }
}

export function smartHistory(db, settings, {project,fromIso}, chat, offset = 0) {
  const cutoff = settings.retentionDays > 0
    ? new Date(Date.now()-settings.retentionDays*86400000).toISOString() : ''
  const where = ` FROM smart_history h LEFT JOIN projects p
    ON h.project_key='project_'||substr(p.root_hash,1,32)
    WHERE h.at>=? AND coalesce(p.included,1)=1
    AND (?='' OR p.id=? OR p.pseudonym=? OR h.project_key=? OR p.root_hash=?
      OR (?='__unattributed__' AND p.id IS NULL))`
  const args = [fromIso > cutoff ? fromIso : cutoff,...Array(6).fill(project || '')]
  const chats = db.prepare(`SELECT h.chat,h.project_key,p.root_hash,p.pseudonym,
    max(h.at) AS latest,count(*) AS total`+where+
    ' GROUP BY h.project_key,h.chat ORDER BY latest DESC').all(...args)
    .filter(r => !settings.excludedProjects.includes(r.project_key)
      && !isProjectExcludedAt(r.root_hash,null,settings)
      && !isExcluded(db,'smart_project',r.project_key) && !isExcluded(db,'project',r.root_hash || ''))
    .map(r => ({id:r.project_key+':'+r.chat,project:r.pseudonym || r.project_key.slice(0,16),
      chat:r.chat,total:r.total,latest:r.latest}))
  const selected = chat ? chats.find(c=>c.id===chat) : chats[0]
  const rows = selected ? db.prepare(`SELECT h.at,h.kind,h.turn,h.action,h.reasons,h.model,
    h.net,h.threshold,h.outcome,h.worker`+where+
    ' AND h.project_key=? AND h.chat=? ORDER BY h.at DESC,h.rowid DESC LIMIT 50 OFFSET ?')
    .all(...args,...selected.id.split(':'),offset) : []
  return {collecting: collecting(settings),chats,selected:selected?.id ?? null,rows,offset}
}
