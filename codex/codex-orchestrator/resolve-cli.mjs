import {spawnSync} from 'node:child_process'
import {existsSync,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {runCodex} from './plugins/codex-orchestrator/codex-process.mjs'

const root=dirname(fileURLToPath(import.meta.url))
const name='codex-orchestrator'
const market='orchestrator-local'

export function resolveCli({env=process.env,source=false,listing}={}) {
  let cli
  if(source) cli=join(root,'plugins',name,'cli.mjs')
  else {
    const home=resolve(env.CODEX_HOME || join(homedir(),'.codex'))
    if(!listing) {
      const result=runCodex(['plugin','list','--marketplace',market,'--json'])
      if(result.status!==0) throw Error(result.stderr || 'Inventario Codex non disponibile')
      listing=JSON.parse(result.stdout)
    }
    const active=listing.installed.filter(x=>x.pluginId===name+'@'+market && x.installed && x.enabled)
    if(active.length!==1 || !/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(active[0].version))
      throw Error('Plugin attivo non identificato. Verifica codex plugin list o usa --source per i sorgenti.')
    cli=join(home,'plugins','cache',market,name,active[0].version,'cli.mjs')
  }
  if(!existsSync(cli) || !statSync(cli).isFile()) throw Error('CLI assente. Controlla CODEX_HOME e la cache del plugin.')
  return cli
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {
    if(process.argv[2]==='--run') {
      const result=spawnSync(process.execPath,[resolveCli(),...process.argv.slice(3)],{stdio:'inherit'})
      if(result.error) throw result.error
      process.exitCode=result.status??1
    } else {
      if(process.argv.slice(2).some(a=>a!=='--source')) throw Error('Uso: node resolve-cli.mjs [--source]')
      console.log(resolveCli({source:process.argv.includes('--source')}))
    }
  } catch(e) {console.error(e.message);process.exitCode=1}
}
