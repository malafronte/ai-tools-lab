import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveConfig, plan} from '../plugins/codex-orchestrator/engine.mjs'

const tickets = [
  ['explore',1,0,0,'analysis'],
  ['develop',1,1,0,'feature'],
  ['test',1,0,0,'unit-test'],
  ['docs',0,0,0,'documentation'],
  ['develop',2,1,1,'ui'],
  ['review',2,2,1,'security']
]
const flash='opencode-go/deepseek-v4.1-flash'
const api='deepseek/deepseek-v4.1-flash'
const openrouter='openrouter/deepseek-v4.1-flash-1214'
const glm='opencode-go/glm-5.3-flash'
const kimi='opencode-go/kimi-k3'
const free='opencode-free/deepseek-v4.1-flash-free'
const astra='gpt-6.3-astra medium'
const luna='gpt-6-luna'
const externalCatalog=[glm,kimi,free].map(id=>({id,efforts:['low','high','max']}))
const expected={
  'openai-only':[luna+' medium','gpt-6.2-sol medium',luna+' medium',luna+' low','gpt-6.2-sol xhigh',astra],
  'go-deepseek':[flash+' high',flash+' max',flash+' high',flash+' low',astra,astra],
  'go-glm-kimi':[glm+' high',kimi+' high',glm+' high',glm+' low',astra,astra],
  'deepseek-api-public':[api+' high',astra,api+' high',api+' low',astra,astra],
  'deepseek-openrouter-public':[openrouter+' high',astra,openrouter+' high',openrouter+' low',astra,astra],
  'free-public':[free+' high',astra,free+' high',free+' low',astra,astra]
}
const rows=tickets.map((_,i)=>({ticket:'CSV-0'+(i+1)}))
for(const [name,choices] of Object.entries(expected)){
  const project=JSON.parse(readFileSync(new URL('./'+name+'.json',import.meta.url),'utf8'))
  const config=resolveConfig({externalCatalog},project)
  const blocked=resolveConfig({externalCatalog,openaiOnly:true},project)
  if(name.startsWith('deepseek-')){
    const id=name==='deepseek-api-public'?api:openrouter
    assert.deepEqual(config.externalModels,[id])
    assert.equal(config.maxExternalRisk,0)
    assert.deepEqual(plan(config,'develop',2,0,0,'feature').routes[0],{model:id,effort:'max'})
    assert.ok(plan(config,'develop',3,0,0,'feature').routes.every(r=>!r.model.includes('/')))
  }
  tickets.forEach((args,i)=>{
    const routes=plan(config,...args).routes
    const first=routes[0].model+' '+routes[0].effort
    assert.equal(first,choices[i],name+' '+rows[i].ticket)
    if(args[2]===2 || name==='openai-only' || (name.endsWith('-public') && args[2]>0))
      assert.ok(routes.every(r=>!r.model.includes('/')))
    assert.ok(plan(blocked,...args).routes.every(r=>!r.model.includes('/')))
    rows[i][name]=first
  })
}
for(const group of [['openai-only','go-deepseek','go-glm-kimi'],['free-public','deepseek-api-public','deepseek-openrouter-public']])
  console.table(rows,['ticket',...group])
