import fs from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { findProjectRoot, loadConfig, resolveCodexHome } from '../config.mjs'

export function runHook(codexHome, projectRoot) {
  let input
  try {
    const raw = fs.readFileSync(0, 'utf8')
    if (!raw || !raw.trim()) return {}
    input = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!input || input.hook_event_name !== 'UserPromptSubmit' || !input.session_id || input.agent_id) {
    return {}
  }
  let config
  try {
    config = loadConfig(codexHome, projectRoot)
  } catch {
    return {}
  }
  if (config.enabled !== true) return {}
  const chatFlags = [
    ['chat-model', input.model],
    ['chat-effort', input.reasoning_effort],
  ].flatMap(([flag, value]) =>
    typeof value === 'string' && /^[\w./:@+-]+$/.test(value) ? [`--${flag}=${value}`] : [],
  )
  const routeArgs = ['<ruolo>', '<low|medium|high>', '--compact', ...chatFlags].join(' ')
  const cliPath = fileURLToPath(new URL('../cli.mjs', import.meta.url))
  return {
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: [
        'Quando CXO è attivo, a ogni turno valuta in silenzio esecuzione diretta, delega parziale e delega completa.',
        'Quando CXO è attivo, se una parte del lavoro ha un risultato verificabile, può procedere in parallelo o beneficia di una verifica indipendente, e la sua rotta prevede la delega, avvia un agente prima di svolgere quella parte. Gestisci direttamente i chiarimenti rapidi, le attività inseparabili e le parti con rotta `direct`. Mantieni in carico l’integrazione e la verifica finale.',
        `Per ogni parte candidata scegli ruolo e complessità e usa cxo route ${routeArgs} dalla cartella del progetto. Aggiungi --chat-model e --chat-effort se noti e non già indicati. Se manca il launcher, usa node "${cliPath}" al posto di cxo.`,
        'Con una rotta delegate usa spawn_agent con i valori model, effort e fork_turns ricavato da forkTurns. Dai al worker contesto sufficiente e rispetta maxDepth anche nelle istruzioni ai coordinatori.',
        'Se il modello o l’effort è indisponibile, ripeti la rotta con --available e segui l’esito. Con una rotta direct o senza una rotta valida svolgi tu la parte.',
        'Mantieni il coordinamento e le decisioni trasversali. Evita annunci di routing e chiamate duplicate.',
      ].join('\n'),
    },
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = runHook(resolveCodexHome(process.env), findProjectRoot(process.cwd()))
  process.stdout.write(JSON.stringify(result) + '\n')
}
