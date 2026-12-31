import { chatRoutes } from '../routing.mjs'
import fs from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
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
  return {
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: [
        `CXO ${config.preset}, profondità ≤${config.maxDepth}. A ogni turno valuta in silenzio esecuzione diretta, delega parziale e delega completa.`,
        'Quando CXO è attivo, se una parte del lavoro ha un risultato verificabile, può procedere in parallelo o beneficia di una verifica indipendente, e la sua rotta prevede la delega, avvia un agente prima di svolgere quella parte. Gestisci direttamente i chiarimenti rapidi, le attività inseparabili e le parti con rotta `direct`. Mantieni in carico l’integrazione e la verifica finale.',
        'Scegli per ciascuna parte fra le opzioni di cxo route già calcolate (ruolo → low/medium/high, fascia → modello/effort).',
        JSON.stringify(chatRoutes(config, input.model, input.reasoning_effort)),
        'Per le parti da delegare usa spawn_agent con modello/effort indicati, fork_turns="none" e contesto sufficiente. Se indisponibile usa cxo route --available o svolgi tu la parte.',
        'Mantieni il coordinamento e le decisioni trasversali. Evita annunci di routing e chiamate duplicate.',
      ].join('\n'),
    },
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = runHook(resolveCodexHome(process.env), findProjectRoot(process.cwd()))
  process.stdout.write(JSON.stringify(result) + '\n')
}
