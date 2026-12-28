import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {classifyHooks,inspectHookTrust,withHookTrust} from './plugins/codex-orchestrator/smart/hook-trust.mjs'

const hook={source:'plugin',pluginId:'codex-orchestrator@orchestrator-local',
  eventName:'userPromptSubmit',enabled:true,trustStatus:'trusted',command:'private-command',currentHash:'secret'}
const payload=(...hooks)=>({data:[{hooks,errors:[]}]})
test('3.2.9 · trust Codex, stati distinti e nessun dato riservato',()=>{
  for(const status of ['managed','trusted','modified','untrusted','unknown']) {
    const report=classifyHooks(payload({...hook,trustStatus:status}))
    assert.equal(report.status,status)
    assert.equal(report.trusted,status==='unknown'?null:['managed','trusted'].includes(status))
    assert.doesNotMatch(JSON.stringify(report),/private-command|secret/)
  }
  assert.equal(classifyHooks(payload({...hook,enabled:false})).status,'disabled')
  assert.equal(classifyHooks(payload({...hook,source:'project'},{...hook,pluginId:'other'},
    {...hook,eventName:'stop'})).status,'missing')
  for(const result of [null,{},payload(hook,hook),{data:[{hooks:[hook],errors:['error']}]}])
    assert.equal(classifyHooks(result).status,'unknown')
})

test('3.2.9 · protocollo locale in sola lettura e risposte parziali',async t=>{
  const home=mkdtempSync(join(tmpdir(),'cxo-trust-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  mkdirSync(join(home,'plugins/cache/orchestrator-local/codex-orchestrator'),{recursive:true})
  for(const response of [{id:2,result:payload(hook)},{id:2,error:{code:-32601}}]) {
    const calls=[]
    const report=await inspectHookTrust(home,home,(_file,args,options)=>{
      assert.deepEqual(args,['app-server'])
      assert.equal(options.shell,false)
      const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill(){}})
      child.stdin.on('data',data=>{
        const msg=JSON.parse(data)
        calls.push(msg.method)
        if(msg.id===1) queueMicrotask(()=>child.stdout.write('{"id":1,"result":{}}\n'))
        if(msg.id===2) queueMicrotask(()=>{
          const text=JSON.stringify(response)
          child.stdout.write(text.slice(0,6))
          child.stdout.write(text.slice(6)+'\n')
        })
      })
      return child
    })
    assert.deepEqual(calls,['initialize','initialized','hooks/list'])
    assert.equal(report.status,response.error?'unknown':'trusted')
  }
})

test('3.2.9 · lo stato esplicito prevale sul trace e il trust non concede permessi',()=>{
  const ready={ready:true,automaticReady:true,issues:[],advice:[]}
  for(const status of ['modified','untrusted','disabled','missing','unknown','trusted','managed']) {
    for(const observed of [false,true]) {
      const trust=classifyHooks(status==='missing'?payload():payload({...hook,enabled:status!=='disabled',trustStatus:status}))
      const result=withHookTrust(ready,trust,observed)
      assert.equal(result.ready,true)
      assert.equal(result.automaticReady,['trusted','managed'].includes(status) || (status==='unknown' && observed))
      assert.equal(withHookTrust({...ready,automaticReady:false},trust,observed).automaticReady,false)
      if(!result.automaticReady) assert.ok(result.issues.includes('hook_'+status))
    }
  }
})
