import {spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {delimiter,isAbsolute,join} from 'node:path'

// Mai passare testo del task, ID o percorsi a un interprete di comandi.
export function codexCommand(args,platform=process.platform,path=process.env.PATH) {
  if(platform!=='win32') return ['codex',args]
  for(const entry of path.split(delimiter)) {
    const dir=entry.replace(/^"|"$/g,'')
    if(!isAbsolute(dir)) continue
    const exe=join(dir,'codex.exe')
    if(existsSync(exe)) return [exe,args]
    const js=join(dir,'node_modules','@openai','codex','bin','codex.js')
    if(existsSync(js)) return [process.execPath,[js,...args]]
  }
  throw Error('Codex non trovato nel PATH. Serve codex.exe oppure il pacchetto npm @openai/codex.')
}

export function runCodex(args,options={}) {
  const [cmd,argv]=codexCommand(args)
  const timeout=options.timeout ?? 30_000
  const result=spawnSync(cmd,argv,{
    encoding:'utf8',
    stdio:['ignore','pipe','pipe'],
    timeout,
    ...options,
    shell:false,
  })
  if(result.error) {
    if(result.error.code==='ETIMEDOUT') {
      throw Error(`Comando codex scaduto dopo ${timeout} ms: codex ${args.join(' ')}. Verificare rete o processi codex bloccati.`)
    }
    throw result.error
  }
  return result
}
