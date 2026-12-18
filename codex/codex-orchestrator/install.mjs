#!/usr/bin/env node
// Installer cross-platform di codex-orchestrator per Codex.
// Esegue i test, registra questo marketplace locale, installa il plugin,
// crea gli override globali mancanti e verifica che risulti attivo.
// Non richiede dipendenze npm: solo Node.js 22.12+ e la CLI `codex`.
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const ROOT = dirname(fileURLToPath(import.meta.url))
const PLUGIN = 'codex-orchestrator'
const LEGACY_MARKETPLACE = 'codex-orchestrator-marketplace'
const CLI = join(ROOT, 'plugins', PLUGIN, 'cli.mjs')
const TEST = join(ROOT, 'orchestrator.test.mjs')
const MARKETPLACE = JSON.parse(
  readFileSync(join(ROOT, '.agents', 'plugins', 'marketplace.json'), 'utf8').replace(/^\uFEFF/, '')
).name

function options() {
  const {values} = parseArgs({
    options: {
      'dry-run': {type: 'boolean', short: 'n'},
      'skip-tests': {type: 'boolean'},
      'skip-init': {type: 'boolean'},
      help: {type: 'boolean', short: 'h'}
    }
  })
  return values
}

function usage() {
  console.log(`Uso: node install.mjs [opzioni]

  -n, --dry-run      Mostra i comandi senza eseguirli
      --skip-tests   Non esegue la suite node --test
      --skip-init    Non crea il file di override globale
  -h, --help         Mostra questa guida

Marketplace: ${MARKETPLACE}
Plugin:       ${PLUGIN}@${MARKETPLACE}`)
}

const say = (level, text) => console.log(`[${level}] ${text}`)

// Su Windows `codex` è uno shim .cmd (fnm, npm): solo la shell lo risolve
// allo stesso binario del terminale. Gli argomenti sono percorsi e costanti
// controllati dall'installer, mai input dell'utente.
function run(cmd, args, {dry, quiet = false} = {}) {
  const line = [cmd, ...args].map(a => /\s/.test(a) ? `"${a}"` : a).join(' ')
  if (args.some(a => a.includes('"'))) throw new Error('Argomento non ammesso: ' + args.join(' '))
  if (!quiet) say('INFO', '$ ' + line)
  if (dry) return {status: 0, stdout: '', stderr: ''}
  const result = process.platform === 'win32'
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`],
      {encoding: 'utf8', windowsVerbatimArguments: true})
    : spawnSync(cmd, args, {encoding: 'utf8'})
  if (result.error) throw result.error
  return {status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? ''}
}

function codex(args, state, {quiet = false} = {}) {
  const result = run('codex', args, {dry: state.dry, quiet})
  if (result.status !== 0) {
    if (result.stderr.trim()) console.error(result.stderr.trim())
    throw new Error(`codex ${args.join(' ')} terminato con codice ${result.status}`)
  }
  return result.stdout
}

function json(text, what) {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`Output JSON non leggibile per ${what}`)
  }
}

function main() {
  const opts = options()
  if (opts.help) return usage()
  const state = {dry: opts['dry-run'] ?? false}
  if (state.dry) say('INFO', 'Modalità dry-run: nessuna modifica sarà apportata.')

  // 1. Prerequisiti.
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 12)) {
    throw new Error(`Serve Node.js 22.12 o successivo (trovato ${process.version})`)
  }
  say('INFO', `Node.js ${process.version}`)
  const version = codex(['--version'], state).trim()
  say('INFO', `${version || 'codex'} rilevato`)

  // 2. Test della suite prima di toccare la configurazione di Codex.
  if (!opts['skip-tests']) {
    const tests = run(process.execPath, ['--test', TEST], state)
    if (tests.status !== 0) throw new Error('Suite di test fallita: plugin non installato')
    say('OK', 'Suite di test superata (node --test)')
  } else {
    say('AVVISO', 'Suite di test saltata su richiesta (--skip-tests).')
  }

  // 2-bis. Migrazione dal vecchio nome del marketplace pubblico. Dopo la
  // rinomina del manifest, Codex non riconosce più l'entry del plugin legata
  // al vecchio nome: si rimuovono quindi esplicitamente le voci residue.
  if (!state.dry) {
    const legacyPlugin = run('codex', ['plugin', 'remove', `${PLUGIN}@${LEGACY_MARKETPLACE}`], {quiet: true})
    if (legacyPlugin.status !== 0) {
      throw new Error(`Rimozione del vecchio plugin ${PLUGIN}@${LEGACY_MARKETPLACE} fallita`)
    }
    const legacyMarket = run('codex', ['plugin', 'marketplace', 'remove', LEGACY_MARKETPLACE], {quiet: true})
    const detail = (legacyMarket.stderr ?? '') + (legacyMarket.stdout ?? '')
    if (legacyMarket.status !== 0 && !/not configured or installed/i.test(detail)) {
      throw new Error(`Rimozione del vecchio marketplace ${LEGACY_MARKETPLACE} fallita: ${detail.trim()}`)
    }
    if (legacyMarket.status === 0) say('INFO', `Rimosso il vecchio marketplace ${LEGACY_MARKETPLACE}.`)
  }

  // 3. Una sola copia per macchina. Rimuove il plugin da eventuali altri
  //    marketplace e deregistra il vecchio marketplace pubblico, che offriva
  //    lo stesso nome causando skill e hook duplicati.
  let installed = []
  if (!state.dry) {
    try {
      const listing = json(codex(['plugin', 'list', '--json'], state, {quiet: true}), 'codex plugin list')
      installed = listing.installed ?? []
    } catch (error) {
      say('AVVISO', `Controllo del plugin installato saltato: ${error.message}`)
    }
    const elsewhere = installed.filter(p =>
      p.name === PLUGIN && p.marketplaceName !== MARKETPLACE && p.installed)
    for (const p of elsewhere) {
      say('INFO', `Rimuovo ${p.pluginId} (v${p.version}): ${PLUGIN} viene installato da ${MARKETPLACE}.`)
      codex(['plugin', 'remove', p.pluginId], state)
    }

    let marketplaces = []
    try {
      marketplaces = json(
        codex(['plugin', 'marketplace', 'list', '--json'], state, {quiet: true}), 'codex plugin marketplace list'
      ).marketplaces ?? []
    } catch (error) {
      say('AVVISO', `Elenco dei marketplace non disponibile: ${error.message}`)
    }
    const cleanPath = value => resolve(String(value).replace(/^\\\\\?\\/, ''))
    const samePath = (a, b) => process.platform === 'win32'
      ? cleanPath(a).toLowerCase() === cleanPath(b).toLowerCase()
      : cleanPath(a) === cleanPath(b)
    const onlyOurs = root => {
      try {
        const manifest = JSON.parse(readFileSync(
          join(cleanPath(root), '.agents', 'plugins', 'marketplace.json'), 'utf8'
        ).replace(/^\uFEFF/, ''))
        const offered = manifest.plugins ?? []
        return offered.length === 1 && offered[0]?.name === PLUGIN
      } catch {
        return false
      }
    }
    const registered = marketplaces.find(m => m.name === MARKETPLACE)
    if (registered && !samePath(registered.root, ROOT)) {
      say('INFO', `Marketplace ${MARKETPLACE} registrato su ${registered.root}: lo ripunto a ${ROOT}.`)
      if (installed.some(p => p.pluginId === `${PLUGIN}@${MARKETPLACE}` && p.installed)) {
        codex(['plugin', 'remove', `${PLUGIN}@${MARKETPLACE}`], state)
      }
      codex(['plugin', 'marketplace', 'remove', MARKETPLACE], state)
    }
    for (const market of marketplaces) {
      if (market.name === MARKETPLACE || !onlyOurs(market.root)) continue
      say('INFO', `Rimuovo il marketplace duplicato ${market.name}.`)
      codex(['plugin', 'marketplace', 'remove', market.name], state)
    }
  }

  // 4. Registrazione del marketplace e installazione.
  codex(['plugin', 'marketplace', 'add', ROOT, '--json'], state)
  say('OK', `Marketplace ${MARKETPLACE} registrato su ${ROOT}`)
  codex(['plugin', 'add', `${PLUGIN}@${MARKETPLACE}`, '--json'], state)
  say('OK', `Plugin ${PLUGIN}@${MARKETPLACE} installato`)

  // 5. Override globale (solo se manca; init non sovrascrive mai).
  if (!opts['skip-init']) {
    const init = run(process.execPath, [CLI, 'init', 'global'], state, {quiet: true})
    if (init.status !== 0) throw new Error('Creazione degli override globali fallita')
    // La CLI risponde {created:false} solo quando il file esisteva già.
    const initResult = state.dry ? {} : json(init.stdout, 'cli init global')
    say('OK', `File di override globale: ${state.dry ? '(dry-run)' : initResult.created === false ? 'già presente' : 'creato'}`)
  }

  // 6. Verifica finale.
  if (!state.dry) {
    const listing = json(codex(['plugin', 'list', '--marketplace', MARKETPLACE, '--json'], state, {quiet: true}), 'codex plugin list')
    const active = (listing.installed ?? []).some(p => p.name === PLUGIN && p.enabled)
    if (!active) throw new Error('Plugin installato ma non attivo: controlla codex plugin list')
    say('OK', 'Plugin attivo nel marketplace ' + MARKETPLACE)
  }

  console.log(`
Passaggi successivi
  1. Autorizza l'hook UserPromptSubmit in Settings → Hooks (app) oppure con /hooks (CLI).
     Senza autorizzazione il plugin funziona, ma il feedback implicito resta spento.
  2. Apri una nuova chat Codex e richiama la skill, ad esempio:
     $orchestrate Delega l'analisi del modulo a un subagent e verifica il risultato.
  3. Dalla CLI, per applicare automaticamente il supervisore del profilo:
     node start.mjs "Analizza e risolvi i test falliti" [--preview]`)
}

try {
  main()
} catch (error) {
  say('ERRORE', error.message)
  process.exitCode = 1
}
