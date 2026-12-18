#!/usr/bin/env node
// Launcher CLI di codex-orchestrator: apre `codex` con il modello e l'effort
// del supervisore, il numero massimo di worker del profilo attivo e la skill
// $orchestrate già richiamata. Equivalente cross-platform di start.ps1.
//
// Le chiavi senza flag dedicato (model_reasoning_effort, [agents], model_provider)
// vanno in un profilo $CODEX_HOME/codex-orchestrator.config.toml selezionato con
// -p, il meccanismo documentato al posto degli override -c key=value.
import {spawnSync} from 'node:child_process'
import {mkdirSync, renameSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'

const ROOT = dirname(fileURLToPath(import.meta.url))
const CLI = join(ROOT, 'plugins', 'codex-orchestrator', 'cli.mjs')
const PROFILE = 'codex-orchestrator'
const argv = process.argv.slice(2)
const preview = argv.includes('--preview')
const task = argv.filter(a => a !== '--preview').join(' ').trim()

if (!task) {
  console.error('Uso: node start.mjs "Testo del task" [--preview]')
  process.exit(2)
}

function toml(config) {
  const lines = [`model_reasoning_effort = "${config.supervisor.effort}"`, '', '[agents]', 'enabled = true',
    `max_concurrent_threads_per_session = ${config.parallel}`]
  if (config.openaiOnly || !config.externalModels.length) lines.unshift('model_provider = "openai"', '')
  return lines.join('\n') + '\n'
}

// Si usa lo stesso meccanismo della shell per richiamare `codex` su Windows.
function run(cmd, args) {
  if (process.platform !== 'win32') return spawnSync(cmd, args, {stdio: 'inherit'})
  const line = [cmd, ...args].map(a => /\s/.test(a) ? `"${a}"` : a).join(' ')
  return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`],
    {stdio: 'inherit', windowsVerbatimArguments: true})
}

const checked = spawnSync(process.execPath, [CLI, 'status'], {encoding: 'utf8'})
if (checked.status !== 0) {
  console.error('Configurazione non valida:', checked.stderr.trim())
  process.exit(1)
}
const config = JSON.parse(checked.stdout)
if (!config.enabled) {
  console.error('Orchestrazione disattivata (enabled=false)')
  process.exit(1)
}

const codexHome = process.env.CODEX_HOME || join(homedir(), '.codex')
const profilePath = join(codexHome, `${PROFILE}.config.toml`)
const options = ['-m', config.supervisor.model, '-p', PROFILE]
options.push('$orchestrate Delega ai subagenti secondo il profilo attivo e verifica il risultato. ' + task)

if (preview) {
  console.log(JSON.stringify({profile: config.profile, profilePath, toml: toml(config), options}, null, 2))
  process.exit(0)
}
// Scrittura atomica: il profilo riflette sempre la configurazione corrente.
mkdirSync(codexHome, {recursive: true})
const temporary = `${profilePath}.${randomUUID()}.tmp`
writeFileSync(temporary, toml(config), {flag: 'wx'})
renameSync(temporary, profilePath)
process.exit(run('codex', options).status ?? 1)
