// Ponte fra l'identità operativa Smart (32 hex) e il root_hash analytics
// completo (64 hex). Le righe già importate vengono risolte anche in lettura.
export function smartProjectKeyForRoot(rootHash) {
  return typeof rootHash === 'string' && /^[0-9a-f]{64}$/.test(rootHash)
    ? `project_${rootHash.slice(0, 32)}` : null
}

export function resolveSmartProject(db, projectKey) {
  if (typeof projectKey !== 'string' || projectKey.length === 0) return null
  const prefix = /^project_[0-9a-f]{32}$/.test(projectKey)
    ? projectKey.slice('project_'.length) : null
  const rows = db.prepare(`
    SELECT id, pseudonym, root_hash FROM projects
    WHERE id = ? OR pseudonym = ? OR root_hash = ?
       OR (? IS NOT NULL AND length(root_hash) = 64
           AND substr(root_hash, 1, 32) = ?)
  `).all(projectKey, projectKey, projectKey, prefix, prefix)
  return rows.length === 1 ? rows[0] : null
}
