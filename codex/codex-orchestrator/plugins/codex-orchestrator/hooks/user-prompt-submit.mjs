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
        `CXO ${config.preset}, profondità ≤${config.maxDepth}. A ogni turno valuta in silenzio se delegare in base alla conversazione.`,
        'Scegli fra le opzioni di cxo route già calcolate (ruolo → low/medium/high, fascia → modello/effort).',
        JSON.stringify(chatRoutes(config, input.model, input.reasoning_effort)),
        'Gestisci tu richieste rapide, chiarimenti e direct. Per compiti isolabili delega se conviene per tempo, costo o verifica indipendente.',
        'Usa spawn_agent con modello/effort indicati, fork_turns="none" e contesto sufficiente. Se indisponibile usa cxo route --available o rispondi tu. Evita annunci e controlli duplicati.',
      ].join('\n'),
    },
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = runHook(resolveCodexHome(process.env), findProjectRoot(process.cwd()))
  process.stdout.write(JSON.stringify(result) + '\n')
}
