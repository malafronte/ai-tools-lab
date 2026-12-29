import plugin from '../plugin.json' with {type:'json'}
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {delimiter,isAbsolute,join,resolve} from 'node:path'

const pluginId='codex-orchestrator@orchestrator-local'
const labels={
  trusted:'Hook autorizzato', managed:'Hook gestito da Codex', disabled:'Hook disabilitato',
  untrusted:'Hook da autorizzare', modified:'Hook modificato, autorizzazione da rinnovare',
  missing:'Hook assente', unknown:'Trust dell’hook non verificato',
}

function report(status) {
  const trusted=status==='trusted'||status==='managed'
  const advice=trusted ? '' : status==='missing'
    ? 'Verifica che Codex Orchestrator sia installato e attivo, poi controlla Settings → Hooks.'
    : 'Apri Settings → Hooks → codex-orchestrator → UserPromptSubmit oppure /hooks nella CLI. Verifica il comando, abilita l’hook e scegli Trust se richiesto.'
  return {status,trusted:status==='unknown'?null:trusted,label:labels[status],advice}
}

// Nessun hash, comando, percorso o dato di altri plugin esce da questo confine.
export function classifyHooks(result) {
  const row=result?.data?.[0]
  if(result?.data?.length!==1 || !Array.isArray(row?.hooks) || row.errors?.length) return report('unknown')
  const hooks=row.hooks.filter(h=>h?.source==='plugin' && h.pluginId===pluginId && h.eventName==='userPromptSubmit')
  if(!hooks.length) return report('missing')
  const [hook]=hooks
  if(hooks.length!==1 || typeof hook.enabled!=='boolean') return report('unknown')
  if(!hook.enabled) return report('disabled')
  return report(['trusted','managed','untrusted','modified'].includes(hook.trustStatus)?hook.trustStatus:'unknown')
}

// La disponibilità manuale resta distinta dal recapito automatico del promemoria.
export function withHookTrust(diagnostic,trust,observedThisTurn) {
  const hookTrust={...trust,observedThisTurn}
  const blocked=trust.trusted===false || (trust.trusted===null && !observedThisTurn)
  return {...diagnostic,hookTrust,
    automaticReady:diagnostic.automaticReady && !blocked,
    issues:blocked ? [...diagnostic.issues,'hook_'+trust.status] : diagnostic.issues,
    advice:trust.trusted===true ? diagnostic.advice : [...diagnostic.advice,trust.label+'. '+trust.advice]}
}

// Risolvi il binario senza shell e senza cercare nella directory corrente su Windows.
function executable() {
  for(const entry of (process.env.PATH??'').split(delimiter)) {
    const dir=entry.replace(/^"|"$/g,'')
    if(!isAbsolute(dir)) continue
    const bin=join(dir,process.platform==='win32'?'codex.exe':'codex')
    if(existsSync(bin)) return bin
    if(process.platform==='win32') {
      const arch=process.arch==='arm64'?'aarch64':'x86_64'
      const pkg=join(dir,'node_modules','@openai','codex','node_modules','@openai','codex-win32-'+process.arch)
      const native=join(pkg,'vendor',arch+'-pc-windows-msvc','bin','codex.exe')
      if(existsSync(native)) return native
    }
  }
}

export function inspectHookTrust(home,root,launch=spawn) {
  return new Promise(resolveResult=>{
    const unknown=report('unknown')
    let child,timer,done=false
    function finish(result=unknown) {
      if(done) return
      done=true
      clearTimeout(timer)
      resolveResult(result)
      child?.stdin.end()
      if(child) {
        const stop=setTimeout(()=>child.kill(),500)
        stop.unref()
        child.unref?.()
        child.once('close',()=>clearTimeout(stop))
      }
    }
    try {
      if(!home || !existsSync(join(home,'plugins','cache','orchestrator-local','codex-orchestrator'))) return finish()
      const bin=executable()
      if(!bin && launch===spawn) return finish()
      child=launch(bin,['app-server'],{cwd:home,env:{...process.env,CODEX_HOME:home},
        stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true})
      timer=setTimeout(()=>finish(),2500)
      for(const stream of [child,child.stdin,child.stdout]) stream.on('error',()=>finish())
      child.once('close',()=>finish())
      const send=data=>child.stdin.write(JSON.stringify(data)+'\n')
      let buffer='',initialized=false
      child.stdout.setEncoding('utf8').on('data',chunk=>{
        buffer+=chunk
        if(buffer.length>2_000_000) return finish()
        const lines=buffer.split('\n')
        buffer=lines.pop()
        for(const line of lines) {
          if(done) break
          try {
            const msg=JSON.parse(line)
            if(msg.error) return finish()
            if(msg.id===1 && !initialized) {
              initialized=true
              send({method:'initialized'})
              send({id:2,method:'hooks/list',params:{cwds:[resolve(root||process.cwd())]}})
            } else if(msg.id===2 && initialized) return finish(classifyHooks(msg.result))
          } catch { return finish() }
        }
      })
      send({id:1,method:'initialize',params:{clientInfo:{name:'cxo',version:plugin.version},capabilities:{experimentalApi:true}}})
    } catch { finish() }
  })
}
