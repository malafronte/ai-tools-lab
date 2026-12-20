import fs from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { isId } from './contracts.mjs'

const hash = data => createHash('sha256').update(data).digest('hex')
const excluded = /^(?:\.git|\.hg|\.svn|\.codex|\.orchestrator|\.venv|node_modules|__pycache__|\.cache|coverage|\.nyc_output|test-results|playwright-report|\.pytest_cache|dist|build|\.next|\.ssh|\.aws|\.npmrc|\.netrc|id_rsa|id_ed25519|\.env(?:\..*)?|.*\.(?:pem|pfx|p12|key|log|jks|pyc))$/i
const secretName = /^(.*?(?:tokens?|credentials?|secrets?))(\..*)?$/i
const secretFormat = /^(?:json|jsonl|ndjson|ya?ml|toml|ini|cfg|conf|config|env|txt|text|xml|properties|csv|tsv|lock|db|sqlite3?|dat|bin|bak|old|tmp|enc|gpg|asc|secret|secrets|token|tokens|credentials?)$/i
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0
function isSecretFile(name) {
  const match = secretName.exec(name)
  if (!match) return false
  if (!match[2]) return true
  return secretFormat.test(match[2].slice(1).split('.').at(-1))
}
function check(value) {
  if (!value) throw Object.assign(new Error('INVALID_MANIFEST'), { code: 'INVALID_MANIFEST' })
}
function inside(parent, file) {
  const part = relative(parent, file)
  return !isAbsolute(part) && !/^\.\.(?:[\\/]|$)/.test(part)
}

// Hash the authorized working tree directly, even without Git. Missing entries
// change the version on deletion. Neither relative paths nor content escape.
export function buildManifest({ roots, home, exclude = [] }) {
  check(Array.isArray(roots) && roots.length && new Set(roots.map(r => r.id)).size === roots.length)
  check(Array.isArray(exclude) && exclude.every(p => typeof p === 'string' && p && !isAbsolute(p)))
  check(!home || isAbsolute(home))
  const versions = roots.map(({ id, path }) => {
    check(isId(id) && isAbsolute(path) && fs.lstatSync(path).isDirectory())
    const root = fs.realpathSync(path)
    const ignored = exclude.map(p => resolve(root, p))
    check(ignored.every(p => p !== root && inside(root, p)))
    if (home) {
      const privateDir = fs.existsSync(home) ? fs.realpathSync(home) : resolve(home)
      check(!inside(privateDir, root))
      ignored.push(privateDir)
    }
    const files = []
    function visit(dir) {
      for (const name of fs.readdirSync(dir).sort()) {
        const file = join(dir, name)
        if (excluded.test(name) || ignored.some(p => inside(p, file))) continue
        const stat = fs.lstatSync(file)
        if (stat.isDirectory()) visit(file)
        else if (stat.isFile() && stat.nlink === 1 && !isSecretFile(name)) {
          const fileId = hash(JSON.stringify([id, relative(root, file).split(sep).join('/')]))
          const digest = hash(fs.readFileSync(file, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW }))
          const after = fs.lstatSync(file)
          check(stat.ino === after.ino && stat.ctimeMs === after.ctimeMs && stat.size === after.size)
          files.push({ fileId, digest, executable: Boolean(stat.mode & 0o111) })
        }
      }
    }
    visit(root)
    return { id, version: hash(JSON.stringify(files)), files }
  }).sort((a, b) => order(a.id, b.id))
  return { version: hash(JSON.stringify(versions.map(r => [r.id, r.version]))), roots: versions }
}
