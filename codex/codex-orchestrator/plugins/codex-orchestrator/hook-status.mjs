import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { codexCommand } from './codex-process.mjs'

const pluginId = 'codex-orchestrator@orchestrator-local'
const settings = 'Settings → Hooks → codex-orchestrator → UserPromptSubmit'
const review = 'Apri ' + settings + ' oppure /hooks e scegli Trust dopo aver verificato il comando.'
const warnings = {
  outdated: 'Il comando dell’hook CXO è obsoleto. Aggiorna il plugin e verifica ' + settings + '.',
  modified: 'L’hook CXO è cambiato e richiede una nuova autorizzazione. ' + review,
  untrusted: 'L’hook CXO richiede autorizzazione. ' + review,
  disabled: 'L’hook CXO è disattivato. Controlla ' + settings + '.',
  missing: 'Hook CXO assente. Controlla che il plugin sia installato e attivo.',
  unknown: 'Impossibile verificare il trust dell’hook CXO. Controlla ' + settings + '.',
}

export function hookStatus(entry) {
  const hook = entry?.hooks?.find(item =>
    item.pluginId === pluginId && item.eventName === 'userPromptSubmit')
  let status = 'unknown'
  if (!hook) {
    if (Array.isArray(entry?.hooks) && !entry.errors?.length) status = 'missing'
  } else if (hook.enabled === false) {
    status = 'disabled'
  } else if (['trusted', 'managed'].includes(hook.trustStatus)) {
    // Il percorso del plugin può variare tra installazioni e sistemi operativi.
    const command = hook.command?.replaceAll('\\', '/')
    if (command) {
      const current = /(?:^|[/"'\s])hooks\/user-prompt-submit\.mjs["']?(?:\s|$)/i.test(command)
      status = current ? hook.trustStatus : 'outdated'
    }
  } else if (['modified', 'untrusted'].includes(hook.trustStatus)) {
    status = hook.trustStatus
  }
  return { status, warning: warnings[status] ?? null }
}

export async function inspectHook(codexHome) {
  if (!existsSync(join(codexHome, 'config.toml'))) return hookStatus()
  try {
    const [command, args] = codexCommand(['app-server'])
    const child = spawn(command, args, {
      env: { ...process.env, CODEX_HOME: codexHome },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })
    return await new Promise(resolve => {
      const lines = createInterface({ input: child.stdout })
      const timer = setTimeout(() => finish(), 5000)
      let finished = false
      function finish(entry) {
        if (finished) return
        finished = true
        clearTimeout(timer)
        lines.close()
        child.stdin.end()
        if (child.exitCode === null && !child.killed) child.kill()
        resolve(hookStatus(entry))
      }
      function send(message) {
        child.stdin.write(JSON.stringify(message) + '\n')
      }
      child.once('error', () => finish())
      child.once('close', () => finish())
      child.stdin.once('error', () => finish())
      lines.on('line', line => {
        let response
        try { response = JSON.parse(line) } catch { return }
        if (response.id === 1) {
          if (response.error) return finish()
          send({ method: 'initialized' })
          send({ id: 2, method: 'hooks/list', params: { cwds: [process.cwd()] } })
        } else if (response.id === 2) {
          finish(response.result?.data?.[0])
        }
      })
      send({
        id: 1, method: 'initialize',
        params: { clientInfo: { name: 'cxo', version: '1' }, capabilities: { experimentalApi: true } },
      })
    })
  } catch {
    return hookStatus()
  }
}
