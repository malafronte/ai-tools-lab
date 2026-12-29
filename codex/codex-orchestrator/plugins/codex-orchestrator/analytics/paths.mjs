import fs from 'node:fs'
import { join, dirname, resolve, basename } from 'node:path'
import { homedir } from 'node:os'
import { randomBytes, randomUUID, createHash, createHmac } from 'node:crypto'

export function resolveCodexHome() {
  return resolve(process.env.CODEX_HOME || join(homedir(), '.codex'))
}

export function resolveAnalyticsPaths(codexHome = resolveCodexHome()) {
  const orchestratorDir = join(codexHome, 'orchestrator')
  const analyticsDir = join(orchestratorDir, 'analytics')
  return {
    codexHome,
    orchestratorDir,
    analyticsDir,
    historyDir: join(orchestratorDir, 'history'),
    routerDir: join(codexHome, 'codex-router'),
    sessionsDir: join(codexHome, 'sessions'),
    archivedSessionsDir: join(codexHome, 'archived_sessions'),
    stateDb: join(codexHome, 'state_5.sqlite'),
    db: join(analyticsDir, 'analytics.db'),
    pricing: join(analyticsDir, 'pricing.json'),
    subscriptions: join(analyticsDir, 'subscriptions.json'),
    settings: join(analyticsDir, 'settings.json'),
    projects: join(analyticsDir, 'projects.json'),
    server: join(analyticsDir, 'server.json'),
    hmacKey: join(analyticsDir, '.hmac-key'),
    importsSummary: join(analyticsDir, 'imports.json'),
  }
}

export function rejectLink(targetPath) {
  if (!targetPath) return
  const st = fs.lstatSync(targetPath, { throwIfNoEntry: false })
  if (st?.isSymbolicLink()) {
    throw new Error('Percorso collegato non consentito: ' + targetPath)
  }
}

export function ensureDir0700(dirPath) {
  rejectLink(dirPath)
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 })
  try {
    fs.chmodSync(dirPath, 0o700)
  } catch {
    // Su Windows chmod può essere no-op; ignoriamo senza errori.
  }
}

export function writeJsonAtomic0600(filePath, data) {
  rejectLink(dirname(filePath))
  rejectLink(filePath)
  ensureDir0700(dirname(filePath))
  const tmp = `${filePath}.${randomUUID()}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  try {
    fs.renameSync(tmp, filePath)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}

export function readJsonOptional(filePath, fallback = null) {
  if (!filePath) return fallback
  rejectLink(filePath)
  if (!fs.existsSync(filePath)) return fallback
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function hashRawId(rawId) {
  if (rawId === null || rawId === undefined || rawId === '') return null
  return createHash('sha256').update(String(rawId)).digest('hex')
}

export function sha256Hex(value) {
  const input = typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'
  return createHash('sha256').update(input).digest('hex')
}

export function realPathSafe(dirPath) {
  try {
    return fs.realpathSync(dirPath)
  } catch {
    return resolve(dirPath)
  }
}

export function normalizeFsPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return ''
  let p = rawPath.trim()
  if (p.startsWith('\\\\?\\UNC\\')) p = '\\\\' + p.slice(8)
  else if (p.startsWith('\\\\?\\')) p = p.slice(4)
  if (!p) return ''
  return realPathSafe(p)
}

export function projectRootHash(rootDir) {
  return sha256Hex(normalizeFsPath(rootDir))
}

const keyCache = new Map()

export function getOrCreateHmacKey(analyticsDir) {
  const keyFile = join(analyticsDir, '.hmac-key')
  if (keyCache.has(keyFile) && fs.existsSync(keyFile)) {
    return keyCache.get(keyFile)
  }
  ensureDir0700(analyticsDir)
  rejectLink(keyFile)
  if (fs.existsSync(keyFile)) {
    const existing = fs.readFileSync(keyFile, 'utf8').trim()
    if (/^[a-f0-9]{64}$/.test(existing)) {
      keyCache.set(keyFile, existing)
      return existing
    }
  }
  const generated = randomBytes(32).toString('hex')
  const tmp = `${keyFile}.${randomUUID()}.tmp`
  fs.writeFileSync(tmp, generated + '\n', { flag: 'wx', mode: 0o600 })
  try {
    fs.renameSync(tmp, keyFile)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  keyCache.set(keyFile, generated)
  return generated
}

const PREFIXES = {
  chat: 'chat',
  thread: 'chat',
  project: 'proj',
  worker: 'wk',
  run: 'run',
}

export function pseudonym(analyticsDir, namespace, rawId) {
  if (!rawId) return null
  const key = getOrCreateHmacKey(analyticsDir)
  const digest = createHmac('sha256', key)
    .update(`${namespace}:${String(rawId)}`)
    .digest('hex')
    .slice(0, 12)
  const prefix = PREFIXES[namespace] || 'id'
  return `${prefix}_${digest}`
}

export function registerProjectSafe(projectRoot, codexHome = resolveCodexHome()) {
  try {
    const p = resolveAnalyticsPaths(codexHome)
    const real = realPathSafe(projectRoot)
    const rootHash = sha256Hex(real)
    const isGit = fs.existsSync(join(real, '.git'))
    const name = basename(real) || 'progetto'
    ensureDir0700(p.analyticsDir)
    const current = readJsonOptional(p.projects, { projects: [] })
    const list = Array.isArray(current?.projects) ? current.projects : []
    const existing = list.find(item => item.rootHash === rootHash)
    const now = new Date().toISOString()
    if (existing) {
      if (existing.path === real && existing.kind === (isGit ? 'git' : 'folder')) return existing
      existing.path = real
      existing.displayName = existing.displayName || name
      existing.kind = isGit ? 'git' : 'folder'
      existing.updatedAt = now
    } else {
      list.push({
        rootHash,
        path: real,
        displayName: name,
        kind: isGit ? 'git' : 'folder',
        addedAt: now,
        updatedAt: now,
      })
    }
    writeJsonAtomic0600(p.projects, { projects: list })
    return list.find(item => item.rootHash === rootHash)
  } catch {
    // La registrazione del progetto non deve mai bloccare start/event.
    return null
  }
}

export function listRegisteredProjects(codexHome = resolveCodexHome()) {
  const p = resolveAnalyticsPaths(codexHome)
  const data = readJsonOptional(p.projects, { projects: [] })
  return Array.isArray(data?.projects) ? data.projects : []
}
