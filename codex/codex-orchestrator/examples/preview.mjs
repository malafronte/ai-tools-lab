import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveConfig,plan,advance,missing} from '../plugins/codex-orchestrator/engine.mjs'
import {recommend,selectedRoutes} from '../plugins/codex-orchestrator/learning.mjs'

const astra='gpt-6.3-astra'
for(const [suffix,flash] of [['','deepseek/deepseek-v4.1-flash'],['-openrouter','openrouter/deepseek-v4.1-flash-1214']]) {
  const efforts=['low','high','max']
  const session={[astra]:['low','medium','high','xhigh'],[flash]:efforts}
  const label=r=>(r.model===flash?'Flash':'Astra')+' '+r.effort
  const table=[]
  for(const [name,limit] of [['flash-first',4],['astra-first',2]]) {
    const example=JSON.parse(readFileSync(new URL('./'+name+suffix+'.json',import.meta.url),'utf8'))
    const config=resolveConfig({},example)
    const blocked=resolveConfig({providerPolicy:{openaiOnly:true}},example)
    assert.deepEqual(example.providerPolicy.allowedModels,[flash])
    assert.equal(missing(config,{[astra]:session[astra]}).some(r=>r.profile===config.profile && r.model===flash),true)
    assert.deepEqual(config.profiles.Adaptive.supervisor,{model:astra,effort:'medium'})
    assert.deepEqual(missing(config,session).filter(r=>r.profile===config.profile),[])
    const medium={model:astra,effort:'medium'}
    const hard=plan(config,'develop',3,0,2,'coding')
    // Punteggio 5 con storico favorevole a una discesa su Flash.
    const history=[{role:'develop',category:'coding',risk:0,score:5,stage:'initial',
      model:flash,effort:'high',samples:20,autonomous:20,assisted:0,estimate:21/22,successEstimate:21/22}]
    const learned=recommend(config,hard,history)
    assert.equal(learned.routes[0].model,flash)
    assert.deepEqual(learned.routes[1],medium)
    const altered=[...learned.feedback.order]
    ;[altered[1],altered[2]]=[altered[2],altered[1]]
    assert.throws(()=>selectedRoutes(config,hard,learned.feedback.level,altered),/Ordine/)
    const replacements=['medium','high'].map((effort,i)=>({...history[0],model:astra,effort,
      score:1,stage:'replacement',successEstimate:i?0.98:0.1}))
    const reordered=recommend(config,plan(config,'develop',1,0,0,'coding'),replacements)
    assert.deepEqual(reordered.routes[1],medium)
    for(let complexity=0;complexity<=3; ++complexity)
      for(let risk=0;risk<=2; ++risk)
        for(let uncertainty=0;uncertainty<=2; ++uncertainty) {
          const task=c=>recommend(c,plan(c,'develop',complexity,risk,uncertainty,'coding'),[])
          const s=task(config)
          assert.ok(s.feedback.level<=5)
          if(s.score>=5) assert.deepEqual(s.routes[0],medium)
          assert.ok(task(blocked).routes.every(r=>r.model===astra))
          assert.ok(s.routes.every(r=>session[r.model].includes(r.effort)))
          if(risk===2) assert.ok(s.routes.every(r=>r.model===astra))
          const external=risk<=1 && s.score<=limit
          assert.equal(s.routes[0].model,external?flash:astra)
          if(name==='astra-first' && risk===0)
            assert.equal(s.routes[0].effort,['low','high','max','medium','medium','medium'][s.score])
          if(external) {
            const next=advance(config,s,'failed')
            assert.equal(next.action,'replace')
            assert.deepEqual(next.routes[next.attempt-1],medium)
            assert.deepEqual(advance(config,s,'unavailable').routes[1],medium)
          }
          if(uncertainty===0 && complexity<=2 || complexity===3) {
            table.push({setup:name,risk,score:s.score,worker:label(s.routes[0]),
              recovery:s.routes[1]?label(s.routes[1]):'supervisore'})
          }
        }
  }
  console.log(flash)
  console.table(table.filter(r=>r.risk<=1))
  console.log('Verificate 72 combinazioni per ciascuna politica globale, con storico vuoto, più i recuperi con storico simulato.')
}
