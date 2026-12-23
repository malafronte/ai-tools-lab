import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolveConfig,plan,advance,models,catalog,requirements,missing,applyPatch,swapModel} from './plugins/codex-orchestrator/engine.mjs'
import {observe,summarize,recommend} from './plugins/codex-orchestrator/learning.mjs'
import {weigh,ratings} from './plugins/codex-orchestrator/preferences.mjs'

const c = resolveConfig()
const solWorker=resolveConfig({profile:'Balanced',profiles:{Balanced:{roles:{develop:{model:'gpt-6.2-sol',effort:'medium',external:null}}}}})
const start = (config=c) => plan(config,'develop',0,0,0)
const flash = 'deepseek/deepseek-v4.1-flash'
const external = {openaiOnly:false,externalModels:[flash]}

test('Adaptive predefinito e otto livelli',()=>{
  assert.equal(c.profile,'Adaptive')
  assert.deepEqual(start().routes.map(r=>r.effort),['low','medium','high','xhigh'])
  assert.equal(plan(c,'review',0,2,0).score,4)
  assert.equal(plan(c,'review',3,2,2).score,7)
  assert.equal(plan(c,'debug',1,0,1).routes[0].effort,'medium')
})
test('Astra parte al massimo da 5 e sale a 6 e 7 dopo errori',()=>{
  const c=resolveConfig({loop:{maxAttempts:3}})
  let s=plan(c,'debug',3,2,0)
  for(const [i,effort] of ['medium','high','xhigh'].entries()){
    const direct=plan(c,'debug',3,2,i)
    assert.equal(direct.score,5+i)
    assert.equal(direct.initialLevel,5)
    assert.equal(direct.routes[0].effort,'medium')
    assert.deepEqual(s.routes[s.attempt-1],{model:'gpt-6.3-astra',effort})
    s=advance(c,s,'failed')
  }
  assert.equal(s.action,'takeover')
})
test('Adaptive aggiorna i vecchi override e blocca Astra oltre xhigh',()=>{
  const levels=Array.from({length:6},()=>({}))
  levels[1].effort='high'
  levels[5].effort='max'
  const legacy={profiles:{Adaptive:{levels}}}
  const adapted=resolveConfig({},legacy).profiles.Adaptive.levels
  assert.equal(adapted[1].effort,'high')
  assert.deepEqual(adapted.slice(5).map(r=>r.effort),['medium','high','xhigh'])
  assert.equal(levels.length,6)
  levels.push({},{})
  assert.throws(()=>resolveConfig(legacy),/xhigh/)
})
test('Tutti i ruoli statici e override parziale',()=>{
  for(const profile of ['Economy','Balanced','Performance']) {
    const config=resolveConfig({profile},{profiles:{[profile]:{roles:{test:{effort:'high'}}}}})
    for(const role of ['explore','develop','test','debug','review','docs']){
      const a=plan(config,role,0,0,0)
      assert.deepEqual(a.routes,plan(config,role,3,2,2).routes)
      if(role==='test') assert.equal(a.routes[0].effort,'high')
    }
  }
})
test('Il progetto prevale salvo blocco esplicito, rischio predefinito zero',()=>{
  assert.equal(start(resolveConfig({},external)).routes[0].model,flash)
  assert.equal(start(resolveConfig(external)).routes[0].model,flash)
  assert.ok(start(resolveConfig(external,{openaiOnly:true})).routes.every(r=>!r.model.includes('/')))
  assert.ok(plan(resolveConfig(external),'debug',1,1,1).routes.every(r=>!r.model.includes('/')))
  assert.deepEqual(resolveConfig(external,{externalModels:['zai-coding/glm-5.3']}).externalModels,['zai-coding/glm-5.3'])
})
test('Configurazioni e richieste invalide respinte',()=>{
  for(const o of [{profile:'foo'},{unknown:true},{loop:{maxCorrections:3}},
    {profiles:{Economy:{supervisor:{model:'gpt-fake'}}}},
    {profiles:{Balanced:{roles:{test:{model:flash}}}}},
    {profiles:{Adaptive:{levels:[{}]}}},JSON.parse('{"__proto__":{}}')])
    assert.throws(()=>resolveConfig(o))
  assert.throws(()=>plan(c,'develop',4,0,0))
  assert.throws(()=>start(resolveConfig({enabled:false})))
})
test('H1 riprende, H2 cambia effort, limite condiviso e terminale',()=>{
  let s=start()
  const send=(ev,id)=>s=advance(c,s,ev,id)
  assert.throws(()=>send('help','H2'))
  assert.equal(send('help','H1').action,'guide')
  assert.throws(()=>send('reply','H2'))
  assert.throws(()=>send('help','H2'))
  assert.equal(send('reply','H1').action,'resume')
  assert.throws(()=>send('reply','H1'))
  send('progress')
  send('help','H2')
  assert.equal(send('reply','H2').action,'replace')
  assert.equal(s.routes[s.attempt-1].effort,'medium')
  assert.equal(send('failed').action,'takeover')
  assert.throws(()=>send('help','H3'))
})
test('Stallo, modello assente e budget',()=>{
  const c=resolveConfig({loop:{maxAttempts:4}})
  let s=advance(c,start(c),'stalled')
  assert.equal(s.attempt,2)
  s=advance(c,s,'unavailable')
  assert.equal(s.corrections,1)
  s=advance(c,s,'failed')
  assert.equal(s.attempt,4)
  assert.equal(advance(c,s,'unavailable').action,'takeover')
  for(const loop of [{enabled:false},{maxEvents:1},{maxCorrections:0}]){
    const conf=resolveConfig({loop})
    assert.equal(advance(conf,start(conf),'failed').action,'takeover')
  }
  assert.equal(advance(c,start(),'stop').action,'blocked')
  assert.equal(advance(c,start(),'verified').action,'verified')
})
function step(s,event,id) {
  return observe(s,advance(c,s,event,id),event)
}
test('Un esito per assegnazione e subentri separati',()=>{
  const failure=step(start(),'failed')
  const rescued=step(failure,'verified')
  const guided=step(step(step(start(),'help','H1'),'reply','H1'),'verified')
  const stopped=step(start(),'stop')
  const unavailable=step(start(),'unavailable')
  const rows=summarize([rescued,guided,stopped,unavailable,step(start(),'verified')],90)
  assert.equal(rows.length,2)
  const [first,second]=rows
  assert.equal(first.samples,3)
  assert.equal(first.failed,1)
  assert.equal(first.assisted,1)
  assert.equal(first.verifiedRate,2/3)
  assert.equal(first.autonomousRate,1/3)
  assert.equal(second.stage,'replacement')
  assert.equal(second.effort,'medium')
  assert.equal(second.autonomous,1)
  assert.deepEqual(summarize([rescued],90,Date.now()+91*86400000),[])
})
test('La raccomandazione richiede task confrontabili e rispetta profilo e rischio',()=>{
  const fail=step(start(),'failed')
  const rows=summarize(Array(5).fill(fail),90)
  assert.equal(recommend(c,start(),rows).feedback.level,1)
  assert.equal(recommend(c,start(),summarize(Array(4).fill(fail),90)).feedback.level,0)
  assert.equal(recommend(c,plan(c,'docs',0,0,0),rows).feedback.level,0)
  assert.equal(recommend(c,start(),[{...rows[0],stage:'replacement'}]).feedback.level,0)
  const fixed=resolveConfig({profile:'Balanced'})
  assert.deepEqual(recommend(fixed,start(fixed),rows),start(fixed))
  const disabled=resolveConfig({learning:{enabled:false}})
  assert.deepEqual(recommend(disabled,start(),rows),start())
  const lower=plan(resolveConfig({profile:'Economy'}),'develop',1,0,0)
  const good=summarize(Array(5).fill(step(lower,'verified')),90)
  assert.equal(recommend(c,plan(c,'develop',1,0,0),good).feedback.level,0)
  assert.equal(recommend(c,plan(c,'develop',0,1,0),[{...good[0],risk:1}]).feedback.level,1)
  assert.equal(recommend(c,plan(c,'develop',1,0,0),rows).feedback.level,1)
})
test('Sol medium su task complessi e ritorno diretto ad Astra medium',()=>{
  const task=plan(c,'develop',3,0,2)
  const balanced=plan(solWorker,'develop',3,0,2)
  const success=step(balanced,'verified')
  const failure=step(step(step(balanced,'failed'),'failed'),'failed')
  assert.equal(failure.action,'takeover')
  const global=summarize([...Array(19).fill(success),failure],90)
  const decision=recommend(c,task,[],()=>global)
  assert.equal(decision.score,5)
  assert.equal(decision.feedback.level,2)
  assert.equal(decision.feedback.evidence.find(r=>r.level===2).estimate,20/22)
  assert.deepEqual(decision.routes[0],{model:'gpt-6.2-sol',effort:'medium'})
  const fallback=step(decision,'failed')
  assert.deepEqual(fallback.routes[fallback.attempt-1],{model:'gpt-6.3-astra',effort:'medium'})
  assert.equal(recommend(c,task,[],()=>[{...global[0],score:4}]).feedback.level,5)
  assert.equal(recommend(c,task,summarize(Array(9).fill(success),90)).feedback.level,5)
  const best=summarize(Array(20).fill(step(task,'verified')),90)
  assert.equal(recommend(c,task,best,()=>global).feedback.level,5)
  const poor=summarize(Array(10).fill(failure),90)
  assert.equal(recommend(c,task,poor,()=>global).feedback.level,5)
})
test('La specializzazione può invertire la scelta a parità di ruolo e difficoltà',()=>{
  const task=(category,config=c)=>plan(config,'develop',3,0,2,category)
  const balanced=solWorker
  const records=[]
  for(const category of ['refactor','feature']){
    for (const config of [c,balanced]){
      const state=task(category,config)
      const wins=(category==='refactor')===(config===balanced) ? 20 : 15
      for(let i=0;i<20;i++) records.push(i<wins ? step(state,'verified') :
        observe(state,{...state,action:'takeover'},'failed'))
    }
  }
  const rows=summarize(records,90)
  assert.equal(rows.length,4)
  assert.equal(recommend(c,task('refactor'),rows).feedback.level,2)
  assert.equal(recommend(c,task('feature'),rows).feedback.level,5)
  assert.equal(recommend(c,task('animation'),[],()=>rows).feedback.reason,'insufficient_data')
  assert.throws(()=>task('nome-progetto-personale'),/Categoria/)
  const legacy=step(task('feature'),'verified')
  delete legacy.category
  assert.equal(summarize([legacy],90)[0].category,'general')
})
test('Priorità al successo, poi costo atteso e costo di recupero',()=>{
  const task=plan(c,'develop',3,0,2)
  const lower=plan(solWorker,'develop',3,0,2)
  const samples=(s,n,cost)=>Array.from({length:100},(_,i)=>
    observe(s,{...s,action:i<n?'verified':'takeover'},i<n?'verified':'failed',Date.now(),cost))
  const choose=(wins,cost,config=c)=>recommend(config,task,
    summarize([...samples(task,96,6),...samples(lower,wins,cost)],90)).feedback
  assert.equal(choose(92,0.01).level,5)
  assert.equal(choose(95,2).level,2)
  assert.equal(choose(95,2).reason,'lower_expected_cost')
  assert.equal(choose(95,2,resolveConfig({learning:{maxSuccessGapPct:0}})).level,5)
  assert.equal(choose(94,5.99).level,5)
  assert.equal(choose(99,10).level,2)
})
test('Lo storico globale richiede il doppio dei campioni per punteggi vicini',()=>{
  const task=plan(c,'develop',1,0,0)
  const row={role:'develop',risk:0,stage:'initial',score:2,model:'gpt-6-luna',
    effort:'medium',samples:10,autonomous:1}
  const level=changes=>recommend(c,task,[],()=>[{...row,...changes}]).feedback.level
  assert.equal(level({}),2)
  for(const delta of [{samples:9},{risk:1},{score:3},{role:'debug'},{stage:'replacement'}])
    assert.equal(level(delta),1)
  assert.equal(resolveConfig({learning:{global:false}},{learning:{global:true}}).learning.global,false)
})
function fixture(t,home) {
  const dir=mkdtempSync(join(tmpdir(),'orchestrator-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  mkdirSync(join(dir,'.git'))
  const cwd=join(dir,'sub')
  mkdirSync(join(cwd,'.orchestrator'),{recursive:true})
  writeFileSync(join(cwd,'.orchestrator','config.json'),'{"profile":"Economy"}')
  const cli=fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs',import.meta.url))
  const run=(...args)=>{
    const input=args[0]==='hook' ? JSON.stringify({hook_event_name:'UserPromptSubmit',session_id:args[1],prompt:'testo riservato'}) : undefined
    const r=spawnSync(process.execPath,[cli,...args],{input,cwd,encoding:'utf8',env:{...process.env,CODEX_THREAD_ID:'demo',CODEX_HOME:home ?? join(dir,'home')}})
    if(r.status!==0) throw Error(r.stderr)
    return JSON.parse(r.stdout)
  }
  return run
}
test('Feedback implicito, consenso, voto diretto, modifica e cancellazione',t=>{
  const run=fixture(t)
  const task=['docs',1,0,0,'presentations']
  assert.deepEqual(run('hook','demo'),{})
  const id=run('start',...task).run
  assert.deepEqual(run('hook','altra'),{})
  const reminder=run('hook','demo').hookSpecificOutput.additionalContext
  assert.match(reminder,/orchestrator-feedback/)
  assert.doesNotMatch(reminder,/riservato/)
  const implicit=['feedback','project','implicit','presentations','overall',4,'Slide concise',id]
  assert.throws(()=>run(...implicit),/verificato/)
  run('event',id,0,'verified')
  const pref=run(...implicit)
  assert.equal(run(...implicit).unchanged,pref.id)
  assert.equal(run('plan',...task).preferences[0].summary,'Slide concise')
  assert.equal(run('plan','docs',1,0,0,'writing').preferences.length,0)
  run('set','global','feedback.implicit',false)
  run('set','project','feedback.implicit',true)
  assert.deepEqual(run('hook','demo'),{})
  assert.throws(()=>run(...implicit),/disattivato/)
  assert.deepEqual(run('plan',...task).preferences,[])
  const direct=run('feedback','project','direct','presentations','overall',5,'Slide essenziali',id)
  assert.equal(direct.id,pref.id)
  run('set','global','feedback.implicit',true)
  assert.equal(run(...implicit).unchanged,pref.id)
  const list=()=>run('preferences','project','list')
  assert.equal(list().ratings[0].rating,5)
  run('preferences','project','edit',pref.id,3,'Più grafici')
  assert.equal(list().ratings[0].rating,3)
  assert.equal(run('plan',...task).preferences[0].summary,'Più grafici')
  run('preferences','project','delete',pref.id)
  assert.equal(list().items.length,0)
  assert.deepEqual(run('plan',...task).preferences,[])
  run('feedback','global','direct','presentations','style','-','Titoli brevi')
  assert.equal(run('plan',...task).preferences[0].summary,'Titoli brevi')
})
test('La soddisfazione decade e interviene solo tra candidati affidabili',()=>{
  const task=plan(c,'develop',3,0,2,'feature')
  const lower=plan(solWorker,'develop',3,0,2,'feature')
  const records=[...Array(20).fill(step(task,'verified')),...Array(20).fill(step(lower,'verified'))]
  const rows=summarize(records,90)
  const votes=[task,lower].flatMap((t,i)=>Array.from({length:3},(_,n)=>({
    category:'feature',role:'develop',...t.routes[0],source:'direct',run:i+'-'+n,
    dimension:'overall',rating:i===0?5:3,summary:'',at:0
  })))
  const choose=now=>recommend(c,task,rows,()=>[],ratings(weigh(votes,c,now))).feedback
  assert.equal(choose(0).reason,'user_preference')
  assert.equal(choose(0).level,5)
  assert.equal(choose(180*86400000).level,2)
})
test('Catalogo esterno personalizzato, effort distinto, filtri e storico',t=>{
  const run=fixture(t)
  const model='personale/modello-42'
  run('model','add',model,'fast,deep','0.75')
  run('set','global','externalModels',model)
  const key='profiles.Adaptive.levels.1.'
  run('set','project',key+'externalEffort','fast')
  run('set','project',key+'external',model)
  const args=['develop',1,0,0,'refactor']
  assert.equal(run('plan',...args).routes[0].model,'gpt-6-luna')
  run('set','global','openaiOnly',false)
  const s=run('start',...args)
  assert.deepEqual(s.current,{model,effort:'fast'})
  assert.equal(s.feedback.evidence[0].cost,0.75)
  run('event',s.run,0,'verified')
  assert.equal(run('stats','global').rows[0].model,model)
  assert.throws(()=>run('set','project',key+'externalEffort','bad'),/esterno/)
  assert.throws(()=>run('set','project','externalCatalog.0.cost','2'),/globale/)
  assert.equal(run('plan','develop',0,1,0).routes[0].model,'gpt-6-luna')
  run('set','project','openaiOnly',true)
  assert.equal(run('plan',...args).routes[0].model,'gpt-6-luna')
  run('unset','project',key+'external')
  run('model','remove',model)
  assert.deepEqual(run('model','list').catalog,[])
})
test('Due repository condividono esiti senza duplicati e i campioni locali prevalgono',t=>{
  const home=mkdtempSync(join(tmpdir(),'orch-global-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const first=fixture(t,home), second=fixture(t,home)
  first('set','global','learning.minSamples',3)
  const args=['docs',0,0,0,'presentations']
  const tasks=Array.from({length:3},()=>second('start',...args))
  for(let i=0;i<3;i++){
    const task=first('start',...args)
    first('event',task.run,0,'failed','--cost=1.5')
  }
  first('sync')
  const shared=second('stats','global','docs','presentations').rows
  assert.equal(shared[0].samples,3)
  assert.equal(shared[0].meanCost,1.5)
  assert.deepEqual(first('stats','docs','documents').rows,[])
  assert.equal(second('stats').rows.length,0)
  const feedback=()=>second('plan',...args).feedback
  assert.equal(feedback().level,1)
  assert.equal(feedback().evidence[0].source,'global')
  assert.equal(second('plan','docs',0,0,0,'creative-writing').feedback.level,0)
  assert.equal(second('plan','review',0,0,0,'presentations').feedback.level,5)
  second('event',tasks[0].run,0,'verified')
  assert.equal(feedback().evidence[0].samples,4)
  for(const task of tasks.slice(1)) second('event',task.run,0,'verified')
  const result=feedback()
  assert.equal(result.level,0)
  assert.equal(result.evidence[0].source,'project')
  assert.equal(result.evidence[0].samples,3)
  second('set','project','learning.global',false)
  assert.throws(()=>second('stats','global'),/disattivato/)
  const privateRun=second('start',...args)
  second('event',privateRun.run,0,'verified')
  assert.equal(first('stats','global').rows[0].samples,6)
})
test('CLI conserva lo storico, congela il piano e non duplica gli esiti',t=>{
  const run=fixture(t)
  run('set','project','learning.minSamples',3)
  const args=['develop',0,0,0]
  const pending=run('start',...args)
  for (let i=0;i<3;i++) {
    const task=run('start',...args)
    run('event',task.run,0,'failed')
    run('event',task.run,1,'verified')
  }
  const next=run('start',...args)
  assert.equal(next.feedback.reason,'low_success')
  assert.equal(next.current.effort,'medium')
  assert.equal(run('event',pending.run,0,'verified').current.effort,'low')
  assert.throws(()=>run('event',pending.run,0,'verified'),/Revisione/)
  const rows=run('stats','develop').rows
  assert.equal(rows.find(r=>r.stage==='initial').samples,4)
  assert.equal(rows.find(r=>r.stage==='replacement').samples,3)
  assert.deepEqual(run('stats','test').rows,[])
  run('set','project','learning.enabled',false)
  const plain=run('start',...args)
  assert.equal(plain.current.effort,'low')
  run('event',plain.run,0,'verified')
  assert.deepEqual(run('stats').rows,rows)
})
test('CLI da sottocartella, backup, policy e revisione',t=>{
  const run=fixture(t)
  run('init','global')
  run('set','global','profile','Balanced')
  run('set','project','profile','Adaptive')
  run('set','project','profiles.Adaptive.levels.1.effort','high')
  assert.equal(run('plan','develop',1,0,0).routes[0].effort,'high')
  assert.equal(JSON.parse(readFileSync(run('status').paths.project+'.bak')).profile,'Adaptive')
  run('set','project','profiles.Adaptive.levels.7.effort','high')
  assert.equal(run('plan','debug',3,2,2,'--level=7').routes[0].effort,'high')
  run('unset','project','profiles.Adaptive.levels.7.effort')
  assert.equal(run('plan','debug',3,2,2,'--level=7').routes[0].effort,'xhigh')
  const {run:id}=run('start','test',1,0,0)
  run('event',id,0,'help','H1')
  assert.throws(()=>run('event',id,0,'help','H1'),/Revisione/)
  run('event',id,1,'reply','H1')
  assert.equal(run('event',id,2,'verified').action,'verified')
  run('unset','project','profile')
  assert.equal(run('status').profile,'Balanced')
  assert.throws(()=>run('state',id),/Configurazione cambiata/)
  assert.throws(()=>run('set','global','profile','errato'),/Profilo/)
  assert.equal(run('status').profile,'Balanced')
})

test('Il catalogo personale accetta anche ID OpenAI e i profili li usano',()=>{
  const personal={externalCatalog:[{id:'gpt-6.4-luna',efforts:['low','high'],cost:1.5}],
    profiles:{Balanced:{roles:{develop:{model:'gpt-6.4-luna',effort:'high'}}}}}
  const next=resolveConfig(personal)
  assert.equal(next.profiles.Balanced.roles.develop.model,'gpt-6.4-luna')
  assert.deepEqual(models(next)['gpt-6.4-luna'],['low','high'])
  assert.deepEqual(next.profiles.Adaptive.levels[0],resolveConfig().profiles.Adaptive.levels[0])
  assert.throws(()=>resolveConfig({...personal,profiles:{Balanced:{roles:{develop:{model:'gpt-6.4-luna',effort:'xhigh'}}}}}),/non valido/)
  assert.throws(()=>resolveConfig({externalCatalog:[{id:'modello con spazio',efforts:['low']}]}),/non valido/)
  assert.throws(()=>resolveConfig({externalCatalog:[{id:'gpt-6.4-luna',efforts:[]}]}),/Effort/)
  assert.throws(()=>resolveConfig({externalModels:['gpt-6.4-luna'],openaiOnly:false,externalCatalog:personal.externalCatalog}),/Provider/)
})

test('check elenca i requisiti e segnala i modelli non disponibili per profilo',()=>{
  // 3 supervisori dei profili fissi, 8 livelli di Adaptive, 6 ruoli per ciascuno
  // dei tre profili fissi: Adaptive usa `follow-chat` e il suo
  // `recommendedSupervisor` non è un requisito attivo.
  assert.equal(requirements(c).length,29)
  assert.deepEqual(missing(c,catalog),[])
  const absent=missing(c,{...catalog,'gpt-6-luna':['low','medium']})
  assert.deepEqual([...new Set(absent.map(r=>r.profile))],['Economy','Balanced'])
  assert.ok(absent.every(r=>r.model==='gpt-6-luna'&&r.effort==='high'))
  // Le alternative esterne contano solo se autorizzate, con il loro effort.
  const open=resolveConfig({openaiOnly:false,externalModels:['zai-coding/glm-5.3']})
  assert.equal(requirements(open).filter(r=>r.external).length,4)
  assert.deepEqual(missing(open,{...catalog,'zai-coding/glm-5.3':['low','max']}).map(r=>r.where),['levels.2','debug','develop'])
})

test('swap sostituisce un modello in tutti i profili, mappa gli effort e gestisce le alternative',()=>{
  const luna={externalCatalog:[{id:'gpt-6.4-luna',efforts:['low','medium','high']}]}
  const next=resolveConfig(applyPatch(structuredClone(luna),swapModel(resolveConfig(luna),'gpt-6-luna','gpt-6.4-luna')))
  assert.deepEqual(next.profiles.Adaptive.levels.slice(0,3).map(r=>r.model),['gpt-6.4-luna','gpt-6.4-luna','gpt-6.2-sol'])
  assert.equal(next.profiles.Economy.roles.develop.model,'gpt-6.4-luna')
  assert.equal(next.profiles.Economy.roles.develop.external,'zai-coding/glm-5.3')
  assert.equal(next.profiles.Performance.roles.develop.model,'gpt-6.2-sol')
  assert.equal(next.profiles.Adaptive.levels[3].model,'gpt-6.2-sol')
  assert.deepEqual(missing(next,{'gpt-6.4-luna':['low','medium','high'],...catalog}).length,0)
  // Effort con nomi diversi: serve la mappatura.
  const custom={externalCatalog:[{id:'gpt-test',efforts:['fast','deep']}]}
  assert.throws(()=>swapModel(resolveConfig(custom),'gpt-6-luna','gpt-test'),/Mappare con low=/)
  const mapped=resolveConfig(applyPatch(structuredClone(custom),
    swapModel(resolveConfig(custom),'gpt-6-luna','gpt-test',{low:'fast',medium:'deep',high:'deep'})))
  assert.deepEqual(mapped.profiles.Adaptive.levels.slice(0,3).map(r=>r.effort),['fast','deep','medium'])
  assert.throws(()=>swapModel(c,'gpt-6-luna','zai-coding/glm-5.3'),/altro ID OpenAI/)
  assert.throws(()=>swapModel(c,'gpt-6-luna','gpt-6.9-inesistente'),/model add/)
  assert.throws(()=>swapModel(c,'gpt-6-astra','gpt-6.2-sol'),/non usato/)
  // Un provider sostituisce le alternative esterne; un ID OpenAI le rimuove.
  const allowed={openaiOnly:false,externalModels:['zai-coding/glm-5.3','deepseek/deepseek-v4.1-flash']}
  const open=resolveConfig(allowed)
  const flash='deepseek/deepseek-v4.1-flash'
  const swapped=resolveConfig(applyPatch(structuredClone(allowed),swapModel(open,'zai-coding/glm-5.3',flash)))
  assert.deepEqual(swapped.profiles.Adaptive.levels[2].external,flash)
  assert.equal(swapped.profiles.Economy.roles.develop.externalEffort,'low')
  const removed=resolveConfig(applyPatch(structuredClone(allowed),swapModel(open,flash,'gpt-6.2-sol')))
  assert.equal(removed.profiles.Adaptive.levels[0].external,null)
  assert.equal(removed.profiles.Economy.roles.explore.external,null)
  const routes=plan(removed,'explore',0,0,0).routes
  assert.ok(!routes.some(r=>r.model===flash))
  assert.deepEqual(routes.slice(0,3).map(r=>r.model),['gpt-6-luna','gpt-6-luna','zai-coding/glm-5.3'])
  assert.equal(removed.profiles.Economy.roles.develop.external,'zai-coding/glm-5.3')
  assert.equal(removed.profiles.Economy.roles.test.external,null)
  assert.deepEqual(applyPatch({externalModels:['a','b']},{externalModels:['c']}).externalModels,['c'])
  assert.throws(()=>applyPatch({profiles:{Adaptive:{levels:[{},{}]}}},
    {profiles:{Adaptive:{levels:swapModel(c,'gpt-6-luna','gpt-6.2-sol').profiles.Adaptive.levels}}}),/allineabile/)
})

test('CLI registra modelli OpenAI nuovi, segnala i mancanti e li sostituisce',t=>{
  const run=fixture(t)
  const all=Object.entries(catalog).map(([id,e])=>id+'='+e.join(','))
  const listed=run('check',...all)
  assert.equal(listed.ok,true)
  assert.equal(run('check').required.length,29)
  assert.equal(run('doctor').required.length,29)
  const without=all.filter(a=>!a.startsWith('gpt-6-luna='))
  assert.equal(run('check',...without).ok,false)
  run('model','add','gpt-6.4-luna','low,high','1.5')
  assert.deepEqual(run('model','list').catalog,[{id:'gpt-6.4-luna',efforts:['low','high'],cost:1.5}])
  assert.throws(()=>run('swap','global','gpt-6-luna','gpt-6.4-luna'),/Mappare con medium=/)
  const {patch}=run('swap','global','gpt-6-luna','gpt-6.4-luna','medium=high')
  assert.deepEqual(Object.keys(patch.profiles),['Adaptive','Economy','Balanced'])
  assert.equal(run('check',...without,'gpt-6.4-luna=low,high').ok,true)
  assert.equal(run('plan','docs',1,0,0).routes[0].model,'gpt-6.4-luna')
  assert.throws(()=>run('swap','project','zai-coding/glm-5.3',flash),/non autorizzato/)
  run('set','global','openaiOnly','false')
  run('set','global','externalModels',flash+','+'zai-coding/glm-5.3')
  const external=run('swap','global','zai-coding/glm-5.3',flash)
  assert.deepEqual(external.patch.externalModels,[flash])
  assert.equal(JSON.parse(readFileSync(run('status').paths.global+'.bak')).externalModels.length,2)
  run('set','global','externalModels',flash+','+'zai-coding/glm-5.3')
  const projectSwap=run('swap','project',flash,'zai-coding/glm-5.3')
  assert.ok(projectSwap.patch.profiles.Economy.roles.explore.external==='zai-coding/glm-5.3')
  assert.equal(run('plan','explore',0,0,0).routes[0].model,'zai-coding/glm-5.3')
  assert.equal(run('check',...without,'gpt-6.4-luna=low,high').ok,true)
  assert.throws(()=>run('model','add','x y','low'),/model add/)
  assert.throws(()=>run('check','=low'),/check/)
  assert.equal(run('check','gpt-6.4-luna').missing.filter(r=>r.model==='gpt-6.4-luna').length,0)
})

import {install,migration,transaction} from './install.mjs'
import {codexCommand} from './codex-process.mjs'
import {selectedRoutes} from './plugins/codex-orchestrator/learning.mjs'
import {existsSync} from 'node:fs'

const glm='zai-coding/glm-5.3'
const both={openaiOnly:false,externalModels:[glm,flash]}
const temp=t=>{
  const dir=mkdtempSync(join(tmpdir(),'orchestrator 2-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('swap globale ignora costi e modelli locali',t=>{
  const run=fixture(t)
  run('set','project','profiles.Adaptive.levels.0.cost',723)
  run('assign','project','profiles.Adaptive.levels.1','gpt-6.2-sol','medium')
  const rows=run('swap','global','gpt-6-luna','gpt-6.2-sol').patch.profiles.Adaptive.levels
  assert.deepEqual(rows[0],{model:'gpt-6.2-sol',effort:'low'})
  assert.equal(rows[1].model,'gpt-6.2-sol')
  assert.equal(run('show').profiles.Adaptive.levels[0].cost,723)
})
test('swap globale funziona anche con un progetto incompatibile',t=>{
  const run=fixture(t)
  run('init','project')
  writeFileSync(run('status').paths.project,'{"profile":"Future"}')
  assert.ok(run('swap','global','gpt-6-luna','gpt-6.2-sol').patch)
})
test('swap locale conserva il costo ereditato dinamicamente',t=>{
  const run=fixture(t)
  run('swap','project','gpt-6-luna','gpt-6.2-sol')
  run('set','global','profiles.Adaptive.levels.0.cost',9)
  assert.equal(run('show').profiles.Adaptive.levels[0].cost,9)
})
test('i livelli restano posizionali',()=>{
  assert.throws(()=>resolveConfig({}, {profiles:{Adaptive:{levels:[{}]}}}),/8 livelli/)
})
test('il progetto restringe la lista a uno o zero provider',()=>{
  for(const externalModels of [[glm],[]])
    assert.deepEqual(resolveConfig(both,{externalModels}).externalModels,externalModels)
})
test('il progetto letto da disco senza consenso non amplia le autorizzazioni',()=>{
  assert.deepEqual(resolveConfig(external,both,{}).externalModels,[flash])
})
test('swap non abilita provider con lista vuota',t=>{
  const run=fixture(t)
  run('set','global','openaiOnly',false)
  run('swap','global',glm,flash)
  assert.deepEqual(run('status').externalModels,[])
  assert.equal(run('plan','develop',2,0,0).routes[0].model,'gpt-6.2-sol')
})
test('swap di un provider autorizzato richiede permesso separato per il nuovo',t=>{
  const run=fixture(t)
  run('set','global','openaiOnly',false)
  run('set','global','externalModels',glm)
  run('swap','global',glm,flash)
  assert.deepEqual(run('status').externalModels,[])
})
test('assign imposta insieme ID ed effort personalizzato',t=>{
  const run=fixture(t)
  run('model','add','provider/modello-42','fast,deep')
  run('assign','project','profiles.Adaptive.levels.1','provider/modello-42','fast')
  assert.equal(run('show').profiles.Adaptive.levels[1].externalEffort,'fast')
})
test('assign rifiuta effort incompatibile senza scritture parziali',t=>{
  const run=fixture(t)
  run('init','global')
  const file=run('status').paths.global
  assert.throws(()=>run('assign','global','profiles.Balanced.roles.docs',glm,'medium'))
  assert.deepEqual(JSON.parse(readFileSync(file)),{})
  assert.equal(existsSync(file+'.bak'),false)
})
test('assign supervisore OpenAI con effort valido',t=>{
  const run=fixture(t)
  const path='profiles.Adaptive.supervisor'
  assert.throws(()=>run('assign','project',path,glm,'high'),/OpenAI/)
  run('assign','project',path,'gpt-6-luna','medium')
  assert.equal(run('status').supervisor.model,'gpt-6-luna')
})
test('doctor distingue avvio e richiamo hook',t=>{
  const run=fixture(t)
  run('start','docs',1,0,0)
  assert.equal(run('doctor').hook.lastHookAt,null)
  run('hook','demo')
  assert.ok(run('doctor').hook.lastHookAt>0)
})
test('archivia e ripristina una preferenza',t=>{
  const run=fixture(t)
  const {id}=run('feedback','project','direct','writing','style','-','Frasi brevi')
  run('preferences','project','archive',id)
  const plan=()=>run('plan','docs',1,0,0,'writing').preferences
  assert.deepEqual(plan(),[])
  run('preferences','project','restore',id)
  assert.equal(plan()[0].summary,'Frasi brevi')
})
test('una voce archiviata non influenza i voti',()=>{
  const entry={category:'writing',dimension:'overall',summary:'',rating:5,source:'direct',run:'a',at:Date.now(),archived:true}
  assert.deepEqual(ratings(weigh([entry],c)),[])
})
test('la simulazione legge solo inventario e versione',t=>{
  const calls=[]
  install(['--dry-run'],(cmd,args)=>{
    calls.push(args.join(' '))
    return JSON.stringify({installed:[],marketplaces:[]})
  },temp(t))
  assert.deepEqual(calls,['--version','plugin marketplace list --json'])
})
test('install interroga solo marketplace locali e recupera un lock stantio',t=>{
  const calls=[]
  const dir=temp(t)
  writeFileSync(join(dir,'config.toml'),'[marketplaces.orchestrator-local]\n')
  install(['--dry-run'],(cmd,args)=>{
    calls.push(args.join(' '))
    if(args[0]==='plugin' && args[1]==='marketplace')
      return JSON.stringify({marketplaces:[{name:'orchestrator-local',root:join(dir,'m')}]})
    return JSON.stringify({installed:[]})
  },dir)
  assert.ok(calls.includes('plugin list --marketplace orchestrator-local --json'))
  assert.ok(!calls.includes('plugin list --json'))

  const lock=join(dir,'.orchestrator-install.lock')
  writeFileSync(lock,JSON.stringify({pid:99999999,startedAt:'2020-01-01T00:00:00.000Z'}))
  const ran=transaction(dir,[],()=>'ok')
  assert.equal(ran,'ok')
  assert.equal(existsSync(lock),false)

  writeFileSync(lock,JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()}))
  assert.throws(()=>transaction(dir,[],()=>'never'),/lock residuo|già in corso/i)
  rmSync(lock,{force:true})
})
test('migrazione riconosce le voci legacy residue',()=>{
  const actions=migration([],[],'[plugins."codex-orchestrator@codex-orchestrator-marketplace"]\n[marketplaces.codex-orchestrator-marketplace]')
  assert.equal(actions.filter(a=>a.includes('remove')).length,2)
})
test('un marketplace condiviso è protetto',t=>{
  const root=temp(t)
  mkdirSync(join(root,'.agents','plugins'),{recursive:true})
  writeFileSync(join(root,'.agents','plugins','marketplace.json'),'{"plugins":[{"name":"altro"}]}')
  assert.throws(()=>migration([],[{name:'orchestrator-local',root}]),/condiviso/)
})
test('ripristino di configurazione e cache dopo una migrazione fallita',t=>{
  const home=temp(t),cfg=join(home,'config.toml')
  const cache=join(home,'plugins','cache','orchestrator-local','codex-orchestrator')
  mkdirSync(cache,{recursive:true})
  writeFileSync(join(cache,'previous'),'1')
  writeFileSync(cfg,'originale')
  assert.throws(()=>transaction(home,[],()=>{
    writeFileSync(cfg,'cambiata')
    rmSync(cache,{recursive:true})
    throw Error('errore simulato')
  }),/ripristinate/)
  assert.equal(readFileSync(cfg,'utf8'),'originale')
  assert.equal(readFileSync(join(cache,'previous'),'utf8'),'1')
})
const prompt='Controlla "A & B" | 50% (test) > résumé'
test('launcher nativo senza shell',()=>{
  assert.deepEqual(codexCommand([prompt],'linux'),['codex',[prompt]])
})
test('Windows risolve codex.exe mantenendo un solo argomento',t=>{
  const dir=temp(t),exe=join(dir,'codex.exe')
  writeFileSync(exe,'')
  assert.deepEqual(codexCommand([prompt],'win32',dir),[exe,[prompt]])
})
test('Windows risolve npm senza cmd.exe',t=>{
  const dir=temp(t),bin=join(dir,'node_modules','@openai','codex','bin')
  mkdirSync(bin,{recursive:true})
  const js=join(bin,'codex.js')
  writeFileSync(js,'')
  assert.deepEqual(codexCommand([prompt],'win32',dir),[process.execPath,[js,prompt]])
})
const trials={explorationPct:100,explorationBudget:1}
test('il budget ammette una sola prova e plan non consuma',t=>{
  const run=fixture(t)
  for(const [k,v] of Object.entries(trials)) run('set','global','learning.'+k,v)
  const args=['develop',3,0,0]
  assert.equal(run('plan',...args).feedback.level,3)
  const trial=run('start',...args)
  assert.equal(trial.feedback.reason,'exploration')
  assert.equal(run('event',trial.run,0,'failed').current.effort,'medium')
  assert.equal(run('start',...args).feedback.level,3)
})
test('esplorazione esclusa a rischio positivo e senza permesso globale',()=>{
  const cfg=resolveConfig({learning:trials})
  assert.equal(recommend(cfg,plan(cfg,'develop',1,1,0),[],()=>[],[],true).feedback.level,2)
  assert.equal(resolveConfig({},{learning:trials}).learning.explorationBudget,0)
})
test('i subentri riordinano solo il recupero',()=>{
  const c=resolveConfig({profiles:{Adaptive:{reviewAndEscalation:false}}})
  const task=start(c)
  const rows=[1,2].map(i=>({...task.routes[i],role:'develop',category:'general',risk:0,stage:'replacement',
    score:0,samples:10,assisted:0,successEstimate:i===2?0.9:0.2}))
  const result=recommend(c,task,rows)
  assert.equal(result.feedback.level,0)
  assert.deepEqual(result.routes[1],task.routes[2])
  assert.throws(()=>selectedRoutes(c,task,0,[1,0]),/Ordine/)
})
test('il costo atteso considera la catena entro il budget e il supervisore',()=>{
  const cfg=resolveConfig({learning:{takeoverCost:8},loop:{maxAttempts:4},profiles:{Adaptive:{reviewAndEscalation:false}}})
  const rows=summarize(Array(5).fill(step(start(),'verified')),90)
  const item=recommend(cfg,start(cfg),rows).feedback.evidence[0]
  assert.equal(item.recovery.length,2)
  assert.ok(Math.abs(item.expectedCost-(1+(2+0.5*(3+0.5*8))/7))<1e-10)
})
test('report espone intervallo di confidenza e copertura costi',t=>{
  const run=fixture(t)
  const s=run('start','docs',1,0,0,'writing')
  run('event',s.run,0,'verified','--cost=2')
  const [row]=run('report','docs','writing').performance
  assert.equal(row.costCoverage,1)
  assert.ok(row.confidence95[0]<0.3 && row.confidence95[1]>0.99)
  assert.equal(row.sufficient,false)
})


test('esempio provider eseguito dal README in ambiente isolato',t=>{
  const run=fixture(t,temp(t))
  const doc=readFileSync(new URL('./examples/README.md',import.meta.url),'utf8')
  const section=doc.split('## Esempio con un provider aziendale')[1]?.split(/\r?\n## /)[0]
  assert.ok(section,'sezione «Esempio con un provider aziendale» mancante')
  const blocks=[...section.matchAll(/```sh\r?\n([\s\S]*?)```/g)].map(match=>match[1])
  assert.equal(blocks.length,2)
  const commands=block=>block.split(/\r?\n/).filter(line=>line.startsWith('cxo '))
  let result
  for(const line of commands(blocks[0])) result=run(...line.split(' ').slice(1))
  // Con la fiducia di fabbrica il primo piano resta solo OpenAI.
  assert.ok(result.routes.every(route=>!route.model.includes('/')))
  for(const line of commands(blocks[1])) result=run(...line.split(' ').slice(1))
  // Dopo l'autorizzazione al progetto guida il piano il provider aziendale.
  assert.deepEqual(result.routes[0],{model:'azienda/worker',effort:'high'})
})

import {resolveCli} from './resolve-cli.mjs'
test('Adaptive mantiene il punteggio senza promozioni automatiche oltre 5',()=>{
  for(const score of [5,6,7]) {
    const s=plan(c,'debug',3,2,score-5)
    const rows=[{role:'debug',risk:2,category:'general',score,stage:'initial',model:'gpt-6.3-astra',
      effort:'medium',samples:10,assisted:0,autonomous:0,successEstimate:0.1,estimate:0.1}]
    const choice=recommend(c,s,rows)
    assert.equal(choice.feedback.level,5)
    assert.equal(choice.score,score)
    assert.equal(choice.routes[0].effort,'medium')
    assert.equal(advance(c,choice,'unavailable').action,'takeover')
  }
})
test('un livello esplicito vale per un solo ciclo, con rischio invariato',t=>{
  const run=fixture(t)
  for(const level of [6,7]) {
    const s=run('start','review',0,1,0,'security','--level='+level)
    assert.equal(s.feedback.reason,'explicit')
    assert.equal(s.current.effort,level===6?'high':'xhigh')
    assert.equal(run('event',s.run,0,'verified').score,1)
  }
  assert.equal(run('plan','review',3,2,2).feedback.level,5)
  assert.throws(()=>run('plan','review',3,2,2,'--level=8'))
  assert.throws(()=>run('start','review',3,2,2,'--level=6','--level=7'))
  run('set','project','profile','Balanced')
  assert.throws(()=>run('start','review',1,0,0,'--level=6'))
})
test('limite e recupero funzionano anche senza apprendimento',t=>{
  const run=fixture(t)
  run('set','global','learning.enabled',false)
  run('set','project','loop.maxAttempts',3)
  const s=run('start','review',3,2,2)
  assert.equal(s.current.effort,'medium')
  assert.equal(run('event',s.run,0,'stalled').current.effort,'high')
  assert.equal(run('event',s.run,1,'failed').current.effort,'xhigh')
})
test('la CLI usa CODEX_HOME e la versione attiva anche con spazi',t=>{
  const home=temp(t)
  const dir=join(home,'plugins','cache','orchestrator-local','codex-orchestrator','2.1.0')
  mkdirSync(dir,{recursive:true})
  const file=join(dir,'cli.mjs')
  writeFileSync(file,'')
  const listing={installed:[{pluginId:'codex-orchestrator@orchestrator-local',installed:true,enabled:true,version:'2.1.0'}]}
  assert.equal(resolveCli({env:{CODEX_HOME:home},listing}),file)
  listing.installed[0].enabled=false
  assert.throws(()=>resolveCli({env:{CODEX_HOME:home},listing}),/attivo/)
})
test('la modalità sorgenti restituisce un percorso assoluto indipendente dalla cartella corrente',()=>{
  assert.equal(resolveCli({source:true}),fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs',import.meta.url)))
})
test('il supervisore Adaptive parte su Astra medium con entrambi i provider',()=>{
  for(const file of ['flash-first','astra-first','flash-first-openrouter','astra-first-openrouter']) {
    const example=JSON.parse(readFileSync(new URL('./examples/'+file+'.json',import.meta.url)))
    const [id]=example.providerPolicy.allowedModels
    const cfg=resolveConfig({},example)
    // v3: `follow-chat` con consiglio Astra medium; i file storici restano a oggetto.
    const adaptive=cfg.profiles.Adaptive
    const supervisorTarget=adaptive.supervisor==='follow-chat'
      ? adaptive.recommendedSupervisor : adaptive.supervisor
    assert.deepEqual(supervisorTarget,{model:'gpt-6.3-astra',effort:'medium'})
    assert.equal(plan(cfg,'develop',1,0,0).routes[0].model,id)
    if(file==='flash-first') assert.throws(()=>plan(cfg,'review',3,2,2),/Review sospesa/)
    else assert.equal(plan(cfg,'review',3,2,2).routes[0].effort,'medium')
  }
})

test('Flash First API limita le review indipendenti e impedisce il subentro di Astra',t=>{
  const run=fixture(t)
  run('setup','apply','project','flash-first')
  assert.equal(run('status').flashReviewLimit,2)
  const args=['review','complex','private','high','coding']
  assert.deepEqual(run('plan',...args).routes,[{model:flash,effort:'max'}])
  assert.throws(()=>run('plan',...args,'--level=6'),/riservata/)
  assert.throws(()=>run('plan',...args,'-s'),/Review sospesa/)
  for(const [i,event] of ['verified','unavailable'].entries()){
    const s=run('start',...args)
    assert.equal(s.reviewRound,i+1)
    assert.deepEqual(s.current,{model:flash,effort:'max'})
    assert.equal(run('event',s.run,0,event).action,i?'blocked':'verified')
  }
  assert.throws(()=>run('start',...args),/Limite review/)
  assert.equal(run('start','develop',1,1,0,'coding').current.model,flash)
})

test('Flash First API usa solo Flash anche a L5-L7, senza subentro o deroghe di rischio',t=>{
  const run=fixture(t)
  run('setup','apply','project','flash-first')
  assert.equal(run('status').flashWorkersOnly,true)
  const args=['develop','complex','private','medium','coding']
  for(const level of [5,6,7]){
    const s=run('plan',...args,...(level===5?[]:['--level='+level]))
    assert.equal(s.initialLevel,level)
    assert.deepEqual(s.routes,[{model:flash,effort:'max'}])
  }
  const task=run('start',...args,'--level=7')
  assert.equal(run('event',task.run,0,'unavailable').action,'blocked')
  assert.throws(()=>run('plan',...args,'-s'),/Delega sospesa/)
  run('set','project','openaiOnly','true')
  assert.throws(()=>run('plan',...args),/Delega sospesa/)
  assert.throws(()=>run('plan','review',0,0,0),/Review sospesa/)
  const cfg=resolveConfig({},JSON.parse(readFileSync(setupPath('flash-first'))))
  assert.ok(requirements(cfg).every(r=>r.where==='supervisor'||r.model===flash))
  let s=plan(cfg,'develop',3,1,1)
  for(let n=0;n<5 && s.action!=='blocked';n++) s=advance(cfg,s,'failed')
  assert.equal(s.action,'blocked')
})

const setupPath=name=>fileURLToPath(new URL('./examples/'+name+'.json',import.meta.url))
test('i quattro setup importati autorizzano il solo modello indicato anche a rischio 1',t=>{
  const run=fixture(t)
  for(const name of ['flash-first','astra-first','flash-first-openrouter','astra-first-openrouter']) {
    run('import','project',setupPath(name))
    const id=name.endsWith('openrouter')?'openrouter/deepseek-v4.1-flash-1214':flash
    const status=run('status')
    assert.deepEqual(status.providerPolicy,{mode:'hybrid',openaiOnly:false,allowedModels:[id],maxExternalRisk:1})
    assert.equal(status.providerApprovalRequired,false)
    assert.equal(existsSync(status.paths.global),false)
    const s=run('start','develop',1,1,0,'coding')
    assert.equal(s.current.model,id)
    assert.deepEqual(run('event',s.run,0,'failed').current,name==='flash-first'
      ? {model:flash,effort:'max'} : {model:'gpt-6.3-astra',effort:'medium'})
  }
})
test('un progetto non autorizza altri progetti e il blocco globale è reversibile',t=>{
  const home=temp(t),a=fixture(t,home),b=fixture(t,home)
  a('import','project',setupPath('flash-first'))
  assert.deepEqual(b('status').externalModels,[])
  b('set','global','providerPolicy.openaiOnly',true)
  assert.equal(a('status').globalOpenaiOnly,true)
  assert.deepEqual(a('status').externalModels,[])
  b('unset','global','providerPolicy.openaiOnly')
  assert.deepEqual(a('status').externalModels,[flash])
  a('set','project','openaiOnly',true)
  assert.deepEqual(a('status').externalModels,[])
})
test('un file clonato o modificato senza consenso non può aggiungere provider',t=>{
  const run=fixture(t)
  const {file}=run('init','project')
  writeFileSync(file,readFileSync(setupPath('flash-first')))
  assert.equal(run('status').providerApprovalRequired,true)
  assert.deepEqual(run('status').externalModels,[])
  run('set','project','profile','Adaptive')
  assert.deepEqual(run('status').externalModels,[])
  run('import','project',file)
  writeFileSync(file,readFileSync(setupPath('flash-first-openrouter')))
  assert.deepEqual(run('status').externalModels,[])
})
test('le modifiche locali possono restringere o ampliare il rischio solo con consenso',t=>{
  const run=fixture(t)
  const {file}=run('import','project',setupPath('flash-first'))
  run('set','project','providerPolicy.maxExternalRisk',0)
  const cfg=JSON.parse(readFileSync(file))
  cfg.providerPolicy.maxExternalRisk=1
  writeFileSync(file,JSON.stringify(cfg))
  assert.equal(run('status').maxExternalRisk,0)
  run('set','project','providerPolicy.maxExternalRisk',1)
  assert.equal(run('status').maxExternalRisk,1)
  assert.throws(()=>run('set','project','providerPolicy.maxExternalRisk',2))
  assert.equal(run('status').maxExternalRisk,1)
})
test('il flag sensibile esclude i provider anche nelle rotte di recupero',t=>{
  const run=fixture(t)
  run('import','project',setupPath('flash-first-openrouter'))
  const task=run('plan','develop',0,0,0,'coding','--sensitive')
  assert.equal(task.risk,2)
  assert.ok(task.routes.every(r=>!r.model.includes('/')))
  const s=run('start','develop',0,1,0,'--sensitive')
  assert.equal(s.risk,2)
  assert.equal(run('event',s.run,0,'verified').action,'verified')
})
test('i limiti dei provider valgono anche nei profili fissi e non ammettono chiavi ambigue',()=>{
  const config=resolveConfig({profile:'Economy',providerPolicy:{allowedModels:[flash],maxExternalRisk:1}})
  assert.equal(plan(config,'docs',0,1,0).routes[0].model,flash)
  assert.ok(plan(config,'docs',0,2,0).routes.every(r=>!r.model.includes('/')))
  assert.throws(()=>resolveConfig({openaiOnly:false,providerPolicy:{openaiOnly:true}}),/duplicata/)
  assert.throws(()=>resolveConfig({providerPolicy:{maxExternalRisk:2}}))
  assert.deepEqual(resolveConfig({externalModels:[flash]}).externalModels,[])
  assert.deepEqual(resolveConfig({openaiOnly:true},{providerPolicy:{allowedModels:[flash],openaiOnly:false}}).externalModels,[])
})

const goPro='opencode-go/deepseek-v4-pro'
const goFlash='opencode-go/deepseek-v4.1-flash'
function approve(run,id=goPro){return run('supervisor','approve',id,'--allow-context')}
function launcher(t,home,run,...args) {
  const cwd=dirname(dirname(run('status').paths.project))
  const script=fileURLToPath(new URL('./start.mjs',import.meta.url))
  const r=spawnSync(process.execPath,[script,'--preview',...args],{cwd,encoding:'utf8',env:{...process.env,CODEX_HOME:home}})
  if(r.status!==0) throw Error(r.stderr)
  return JSON.parse(r.stdout)
}
test('modalità esplicite, compatibilità e veto globale',()=>{
  assert.equal(resolveConfig().mode,'openai-only')
  assert.equal(resolveConfig(external).mode,'hybrid')
  assert.throws(()=>resolveConfig({providerPolicy:{mode:'sconosciuta'}}))
  const blocked=resolveConfig({providerPolicy:{mode:'openai-only'}},external)
  assert.deepEqual(blocked.externalModels,[])
  assert.equal(blocked.mode,'openai-only')
  assert.ok(start(blocked).routes.every(r=>!r.model.includes('/')))
  assert.throws(()=>start(resolveConfig({providerPolicy:{mode:'external-only'}})),/supervisore esterno/)
})
test('un import, un clone e la lista dei worker non autorizzano la chat',t=>{
  const home=temp(t),a=fixture(t,home),b=fixture(t,home)
  for(const run of [a,b]) run('import','project',setupPath('external-only-go'))
  assert.equal(a('status').supervisorApprovalRequired,true)
  assert.throws(()=>a('supervisor','approve',goPro),/allow-context/)
  assert.throws(()=>approve(a,goPro),/ID diverso/)
  assert.throws(()=>a('start','develop',0,0,0),/Consenso/)
  assert.throws(()=>launcher(t,home,a,'prova'),/Consenso/)
  approve(a,goFlash)
  assert.equal(a('status').blockedReason,null)
  assert.throws(()=>b('plan','develop',0,0,0),/Consenso/)
  const preview=launcher(t,home,a,'prova')
  assert.equal(preview.options[1],goFlash)
  assert.doesNotMatch(preview.toml,/model_provider = "openai"/)
  const s=a('start','develop',0,0,0)
  a('supervisor','revoke')
  assert.throws(()=>a('event',s.run,0,'verified'),/Configurazione cambiata/)
  assert.throws(()=>a('plan','develop',0,0,0),/Consenso/)
})
test('External Only esclude OpenAI da requisiti attivi, apprendimento e recuperi',t=>{
  const run=fixture(t,temp(t))
  run('import','project',setupPath('external-only-go'))
  approve(run,goFlash)
  const check=run('check',goPro+'=high,max',goFlash+'=low,high,max')
  assert.equal(check.ok,true)
  const cfg=run('show')
  assert.ok(requirements(cfg).filter(r=>r.profile===cfg.profile).every(r=>r.model.includes('/')))
  for(const [x,y] of [[0,0],[1,1],[2,1],[3,2]]){
    const s=recommend(cfg,plan(cfg,'develop',x,0,y),[])
    assert.ok(s.routes.length && s.routes.every(r=>r.model.includes('/')))
  }
  const task=run('start','develop',0,0,0)
  assert.equal(task.current.model,goFlash)
  const next=run('event',task.run,0,'failed')
  assert.equal(next.current.effort,'high')
  assert.equal(next.current.model,goFlash)
  assert.throws(()=>run('start','develop',0,1,0),/Rischio/)
  assert.throws(()=>run('plan','develop',0,2,0),/sensibile/)
  // v3: i livelli usano Flash: per riprodurre il blocco si autorizza solo Pro.
  run('set','project','providerPolicy.allowedModels',goPro)
  assert.throws(()=>run('plan','develop',0,0,0),/worker autorizzato/)
  run('set','global','openaiOnly',true)
  assert.throws(()=>run('start','develop',0,0,0),/blocco/)
})
test('Hybrid distingue il consenso del supervisore dal permesso dei worker',t=>{
  const home=temp(t),run=fixture(t,home)
  run('import','project',setupPath('hybrid-go'))
  approve(run,goFlash)
  const s=run('plan','develop',0,0,0)
  assert.equal(s.routes[0].model,goFlash)
  assert.equal(s.routes[1].model,'gpt-6.3-astra')
  assert.ok(!s.routes.some(r=>r.model===goPro))
  assert.throws(()=>launcher(t,home,run,'--sensitive','prova'),/sensibile/)
  run('set','project','providerPolicy.maxExternalRisk',1)
  assert.throws(()=>run('plan','develop',0,1,0),/Consenso/)
  approve(run,goFlash)
  assert.equal(run('plan','develop',0,1,0).routes[0].model,goFlash)
  run('assign','project','profiles.Adaptive.supervisor',goPro,'high')
  assert.equal(run('status').supervisorApprovalRequired,true)
  assert.throws(()=>run('start','develop',0,0,0),/Consenso/)
})
test('protezione sensibile per task, launcher e progetto, indipendente dal setup',t=>{
  const home=temp(t),run=fixture(t,home),other=fixture(t,home)
  run('import','project',setupPath('go-deepseek'))
  for(const flag of ['--sensitive','-s']){
    const s=run('start','develop',0,0,0,flag)
    assert.equal(s.risk,2)
    assert.ok(!run('event',s.run,0,'failed').current.model.includes('/'))
    const preview=launcher(t,home,run,flag,'prova')
    assert.match(preview.toml,/model_provider = "openai"/)
    assert.match(preview.options.at(-1),/--sensitive/)
  }
  run('sensitive','on')
  assert.equal(other('sensitive','status').sensitive,false)
  run('import','project',setupPath('flash-first'))
  assert.equal(run('status').sensitive,true)
  assert.throws(()=>run('plan','develop',0,0,0),/Delega sospesa/)
  assert.ok(run('check').required.every(r=>!r.model.includes('/')))
  run('sensitive','off')
  assert.equal(run('plan','develop',0,0,0).routes[0].model,flash)
})

test('profili fissi External Only, consenso separato per profilo e recupero senza OpenAI',()=>{
  const profile='Economy'
  const roles=Object.fromEntries(Object.keys(c.profiles.Economy.roles)
    .map(key=>[key,{external:goFlash,externalEffort:'high'}]))
  const input={profile,providerPolicy:{mode:'external-only',allowedModels:[goFlash],maxExternalRisk:1},
    profiles:{Economy:{supervisor:{model:goPro,effort:'high'},roles}}}
  const consent={supervisor:goPro,profile,maxExternalRisk:1}
  const cfg=resolveConfig({},input,undefined,consent)
  const unit=plan(cfg,'develop',1,1,1)
  assert.deepEqual(unit.routes,[{model:goFlash,effort:'high'}])
  assert.equal(advance(cfg,unit,'unavailable').action,'takeover')
  assert.throws(()=>start(resolveConfig({},input,undefined,{...consent,profile:'Adaptive'})),/Consenso/)
  assert.throws(()=>plan(cfg,'review',2,2,1),/sensibile/)
  assert.throws(()=>resolveConfig({}, {...input,supervisorApproved:true}),/sconosciuta/)
})
test('un progetto non può falsificare il consenso e la revoca funziona con JSON non valido',t=>{
  const run=fixture(t,temp(t))
  run('import','project',setupPath('external-only-go'))
  const status=run('status')
  const cfg=JSON.parse(readFileSync(status.paths.project))
  cfg.providerPolicy.supervisorApproved=true
  writeFileSync(status.paths.project,JSON.stringify(cfg))
  assert.throws(()=>run('plan','develop',0,0,0),/sconosciuta/)
  delete cfg.providerPolicy.supervisorApproved
  writeFileSync(status.paths.project,JSON.stringify(cfg))
  approve(run,goFlash)
  writeFileSync(status.paths.project,'{')
  assert.equal(run('supervisor','revoke').revoked,true)
  writeFileSync(status.paths.project,JSON.stringify(cfg))
  assert.equal(run('status').supervisorApprovalRequired,true)
})
test('una sessione protetta forza OpenAI e non può essere sbloccata dal progetto',t=>{
  const home=temp(t),run=fixture(t,home)
  run('import','project',setupPath('go-deepseek'))
  const cwd=dirname(dirname(run('status').paths.project))
  const cli=fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs',import.meta.url))
  const child=(...args)=>{
    const r=spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',
      env:{...process.env,CODEX_HOME:home,CODEX_ORCHESTRATOR_SENSITIVE:'1'}})
    assert.equal(r.status,0,r.stderr)
    return JSON.parse(r.stdout)
  }
  assert.equal(child('sensitive','off').sensitive,true)
  assert.equal(child('start','develop',0,0,0).risk,2)
  assert.equal(run('sensitive').sensitive,false)
})

test('fiducia globale, sostituzione locale, ripristino e isolamento tra progetti',t=>{
  const inside=fixture(t)
  assert.throws(()=>inside('trust','project','set','azienda'),/fuori dal progetto/)
  assert.deepEqual(inside('status').sensitiveProviders,['openai'])
  const home=temp(t),a=fixture(t,home),b=fixture(t,home)
  const trust0=a('trust','status')
  assert.deepEqual({global:trust0.global,project:trust0.project,source:trust0.source,effective:trust0.effective},
    {global:null,project:null,source:'default',effective:['openai']})
  assert.equal(trust0.schemaVersion,1)
  assert.ok(trust0.rows.some(row=>row.target==='openai'),'badge openai legacy')
  assert.match(trust0.text,/Fiducia/)
  a('trust','global','set','openai,azienda,azienda')
  assert.deepEqual(b('status').sensitiveProviders,['openai','azienda'])
  a('trust','project','set','ollama')
  assert.deepEqual(a('trust').effective,['ollama'])
  assert.match(a('status','-s').blockedReason,/non attendibile/)
  assert.equal(b('trust').source,'global')
  a('trust','project','reset')
  assert.deepEqual(a('trust').effective,['openai','azienda'])
  b('trust','global','reset')
  assert.equal(a('trust').source,'default')
  assert.throws(()=>a('trust','project','set','azienda/*'),/Provider/)
  assert.throws(()=>a('trust','global','set','*'),/Provider/)
  assert.throws(()=>a('trust','project','set','openai,,azienda'),/Provider/)
  assert.throws(()=>a('set','project','providerPolicy.sensitiveProviders','azienda'),/sconosciuta/)
})
test('un provider fidato non sostituisce il consenso al supervisore o ai worker',t=>{
  const home=temp(t),run=fixture(t,home)
  run('trust','project','set','opencode-go')
  run('import','project',setupPath('external-only-go'))
  assert.throws(()=>run('plan','develop',0,0,0,'-s'),/Consenso/)
  run('sensitive','on')
  approve(run,goFlash)
  assert.equal(run('status').sensitive,true)
  run('sensitive','off')
  const task=run('start','develop',0,1,0,'-s')
  assert.equal(task.risk,2)
  assert.equal(task.current.model,goFlash)
  assert.equal(run('event',task.run,0,'failed').current.model,goFlash)
  assert.throws(()=>run('plan','develop',0,1,0),/Rischio/)
  assert.deepEqual(run('plan','develop',0,2,0).routes,run('plan','develop',0,0,0,'--sensitive').routes)
  assert.doesNotMatch(launcher(t,home,run,'-s','prova').toml,/model_provider = "openai"/)
  run('trust','project','set','opencode-go-alt')
  assert.throws(()=>launcher(t,home,run,'-s','prova'),/non attendibile/)
  assert.throws(()=>run('state',task.run),/Configurazione cambiata/)
  run('trust','project','set','opencode-go')
  // v3: i livelli usano Flash: per riprodurre il blocco si autorizza solo Pro.
  run('set','project','providerPolicy.allowedModels',goPro)
  assert.throws(()=>run('plan','develop',0,2,0),/worker autorizzato/)
})
test('rischio 2 in Hybrid filtra per provider esatto anche durante i recuperi',t=>{
  const home=temp(t),run=fixture(t,home)
  run('model','add','azienda/worker','high')
  run('import','project',setupPath('hybrid-azienda'))
  assert.ok(run('plan','develop',1,0,0,'-s').routes.every(r=>!r.model.includes('/')))
  run('trust','global','set','openai,azienda')
  run('sensitive','on')
  const s=run('plan','develop',1,0,0)
  assert.equal(s.routes[0].model,'azienda/worker')
  assert.ok(s.routes.every(r=>!r.model.includes('/') || r.model==='azienda/worker'))
  assert.deepEqual(run('status').sensitiveExternalModels,['azienda/worker'])
  assert.doesNotMatch(launcher(t,home,run,'prova').toml,/model_provider = "openai"/)
  run('trust','project','set','openai')
  assert.ok(run('plan','develop',1,0,0).routes.every(r=>!r.model.includes('/')))
  assert.match(launcher(t,home,run,'prova').toml,/model_provider = "openai"/)
  run('trust','project','reset')
  run('set','global','providerPolicy.mode','openai-only')
  assert.ok(run('plan','develop',1,0,0).routes.every(r=>!r.model.includes('/')))
  run('trust','project','set','none')
  assert.throws(()=>run('plan','develop',0,0,0),/non attendibile/)
})
test('Hybrid con fiducia solo esterna non ripiega su OpenAI o su livelli superiori',()=>{
  const levels=Array.from({length:8},(_,i)=>({external:i===4?goFlash:flash,externalEffort:'high'}))
  const cfg=resolveConfig({providerPolicy:{mode:'hybrid',allowedModels:[flash,goFlash]},
    profiles:{Adaptive:{pairExternalFallback:true,supervisor:{model:goPro,effort:'high'},levels}}},{},undefined,
    {profile:'Adaptive',supervisor:goPro,maxExternalRisk:0,sensitiveProviders:['opencode-go']})
  const s=recommend(cfg,plan(cfg,'develop',1,2,0),[])
  assert.deepEqual(s.routes,[{model:goFlash,effort:'high'}])
  assert.equal(advance(cfg,s,'unavailable').action,'takeover')
  assert.throws(()=>plan(cfg,'develop',3,2,0),/nessun worker attendibile/)
})

import {readdirSync} from 'node:fs'
import {shellCommands} from './shell-commands.mjs'
test('setup inclusi identici agli esempi e validazione degli ambiti',t=>{
  const run=fixture(t)
  const names=readdirSync(new URL('./examples/',import.meta.url)).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).sort()
  assert.deepEqual(run('setup','list').map(x=>x.name),names)
  for(const name of names) assert.deepEqual(run('setup','show',name),JSON.parse(readFileSync(setupPath(name))))
  assert.throws(()=>run('setup','show','../defaults'))
  assert.throws(()=>run('setup','apply','workspace','astra-first'))
  assert.throws(()=>run('setup','apply','project','astra-first','--dryrun'))
})
test('default Flash First condiviso, Solo OpenAI locale e ripristino senza perdere preferenze',t=>{
  const home=temp(t),a=fixture(t,home),b=fixture(t,home)
  assert.equal(a('setup','current').source,'factory')
  a('set','global','feedback.implicit','false')
  a('model','add','azienda/worker','fast','1')
  const preview=a('setup','apply','global','flash-first','--dry-run')
  assert.equal(b('setup','current').source,'factory')
  const applied=a('setup','apply','global','flash-first')
  assert.deepEqual(applied.updated,preview.updated)
  assert.equal(applied.updated.externalCatalog[0].id,'azienda/worker')
  assert.equal(applied.updated.feedback.implicit,false)
  assert.equal(b('setup','current').globalSetup,'flash-first')
  assert.equal(b('plan','develop',3,1,1,'--level=7').routes[0].model,flash)
  assert.equal(b('start','develop',1,1,0).setupName,'flash-first')
  assert.throws(()=>b('plan','develop',1,0,0,'-s'),/sospesa/)
  a('setup','apply','project','openai-only')
  assert.equal(a('setup','current').source,'project')
  assert.equal(a('plan','develop',1,1,0).routes[0].model,'gpt-6.2-sol')
  assert.equal(a('plan','review',1,1,0).routes[0].model,'gpt-6.3-astra')
  assert.equal(b('setup','current').mode,'hybrid')
  a('set','project','learning.minSamples','9')
  assert.equal(a('setup','reset','project','--dry-run').dryRun,true)
  assert.equal(a('setup','current').setup,'openai-only')
  a('setup','reset','project')
  assert.equal(a('setup','current').source,'global')
  assert.equal(a('status').learning.minSamples,9)
  assert.equal(a('setup','reset','project').changed,false)
  a('setup','apply','project','astra-first')
  assert.equal(a('status').flashWorkersOnly,false)
  assert.equal(a('plan','review',0,0,0).routes[0].model,'gpt-6.3-astra')
  a('set','project','profiles.Adaptive.supervisor.effort','low')
  assert.throws(()=>a('setup','reset','project'),/personalizzato/)
  a('set','global','providerPolicy.openaiOnly','true')
  assert.throws(()=>a('setup','apply','global','flash-first'),/Blocco globale/)
})
test('DeepSeek Only richiede il consenso al contesto per progetto e reset lo revoca',t=>{
  const run=fixture(t,temp(t))
  run('setup','apply','global','flash-first')
  run('setup','apply','project','deepseek-only')
  const current=run('setup','current')
  assert.equal(current.mode,'external-only')
  assert.equal(current.supervisorApprovalRequired,true)
  assert.deepEqual(current.supervisor,{model:flash,effort:'max'})
  assert.throws(()=>run('plan','develop',1,1,0),/Consenso/)
  run('supervisor','approve',flash,'--allow-context')
  assert.deepEqual(run('plan','review',1,1,0).routes,[{model:flash,effort:'max'}])
  assert.throws(()=>run('plan','develop',1,1,0,'-s'),/sensibile/)
  run('setup','reset','project')
  assert.equal(run('setup','current').setup,'flash-first')
  run('setup','apply','project','deepseek-only')
  assert.equal(run('status').supervisorApprovalRequired,true)
})
test('setup dry-run senza scritture, backup e consenso separato',t=>{
  const run=fixture(t)
  const apply=(name,...flags)=>run('setup','apply','project',name,...flags)
  const preview=apply('astra-first','--dry-run')
  assert.equal(preview.dryRun,true)
  assert.equal(existsSync(preview.file),false)
  assert.deepEqual(apply('astra-first').projectGrant,preview.projectGrant)
  const original=readFileSync(preview.file,'utf8')
  apply('external-only-go','--dry-run')
  assert.equal(existsSync(preview.file+'.bak'),false)
  apply('external-only-go')
  assert.equal(readFileSync(preview.file+'.bak','utf8'),original)
  assert.equal(run('status').supervisorApprovalRequired,true)
})
test('shell preserva nomi occupati, cartella, argomenti e codice di uscita',t=>{
  const dir=temp(t),bin=join(dir,'bin'),target=join(dir,"test d'uso.mjs")
  const win=process.platform==='win32',ext=win?'.ps1':''
  const alias=join(bin,'cxo'+ext),full=join(bin,'codex-orchestrator'+ext)
  const install=opts=>shellCommands({bin,target,path:bin,...opts})
  install({dry:true})
  assert.equal(existsSync(bin),false)
  mkdirSync(bin)
  writeFileSync(alias,'privato')
  writeFileSync(target,"console.log(JSON.stringify([process.cwd(),...process.argv.slice(2)]));process.exitCode=7")
  install()
  install()
  const args=['setup','con spazi','--dry-run']
  const ps=win && !spawnSync('pwsh.exe',['-Version']).error?'pwsh.exe':'powershell.exe'
  const result=spawnSync(win?ps:full,win?['-NoProfile','-File',full,...args]:args,{cwd:dir,encoding:'utf8'})
  assert.equal(result.status,7,result.stderr)
  const [cwd,...received]=JSON.parse(result.stdout)
  assert.equal(win?cwd.toLowerCase():cwd,win?dir.toLowerCase():dir)
  assert.deepEqual(received,['--run',...args])
  install({remove:true})
  assert.equal(existsSync(full),false)
  assert.equal(readFileSync(alias,'utf8'),'privato')
})

test('plan e start accettano le etichette inglesi e le combinazioni numeriche',t=>{
  const run=fixture(t)
  for(const [a,b,d,x,y,z] of [
    ['trivial','public','low',0,0,0],
    ['simple','private','medium',1,1,1],
    ['moderate','sensitive','high',2,2,2],
    ['complex','public','high',3,0,2]
  ]) assert.deepEqual(run('plan','develop',a,b,d,'coding'),run('plan','develop',x,y,z,'coding'))
  const task=run('start','develop','SIMPLE',1,'low','coding')
  assert.deepEqual([task.complexity,task.risk,task.uncertainty,task.score],[1,1,0,2])
  assert.equal(run('plan','develop','simple','public','low','-s').score,4)
  assert.equal(run('plan','review','complex','sensitive','high','--level=7').initialLevel,7)
  assert.throws(()=>run('plan','develop','low',1,0),/Complessità/)
  assert.throws(()=>run('start','develop',1,'privtae',0,'-s'),/Rischio/)
  assert.throws(()=>run('plan','develop',1,1,'private'),/Incertezza/)
  assert.match(run('plan','--help').join(' '),/1=private/)
})

test('Astra First riserva Luna alle basi, Sol al lavoro ordinario e Astra alle revisioni e ai recuperi',t=>{
  for(const name of ['astra-first','astra-first-openrouter']){
    const run=fixture(t)
    run('setup','apply','project',name)
    const review=run('start','review','trivial','public','low','coding')
    assert.equal(review.initialLevel,5)
    assert.equal(review.current.model,'gpt-6.3-astra')
    assert.equal(run('event',review.run,0,'verified').action,'verified')
    assert.equal(run('plan','review',0,0,0,'--level=7').routes[0].effort,'xhigh')
    run('set','project','openaiOnly','true')
    for(const [i,[model,effort]] of [
      ['gpt-6-luna','low'],['gpt-6-luna','medium'],['gpt-6.2-sol','medium'],
      ['gpt-6.2-sol','high'],['gpt-6.2-sol','xhigh'],['gpt-6.3-astra','medium']
    ].entries()){
      const s=run('start','develop',Math.min(3,i),0,Math.max(0,i-3),'coding')
      assert.deepEqual(s.current,{model,effort})
      if(i<5) assert.deepEqual(run('event',s.run,0,'failed').current,{model:'gpt-6.3-astra',effort:'medium'})
    }
  }
})
test('Astra First protegge i livelli base anche con storico ed esplorazione',()=>{
  const cfg=resolveConfig({openaiOnly:true},JSON.parse(readFileSync(setupPath('astra-first'))))
  const s=plan(cfg,'develop',3,0,0,'coding')
  const history=[{role:'develop',category:'coding',risk:0,score:3,stage:'initial',model:'gpt-6-luna',
    effort:'medium',samples:50,autonomous:50,assisted:0,estimate:0.98,successEstimate:0.98}]
  const chosen=recommend(cfg,s,history,()=>[],[],true)
  assert.ok(chosen.feedback.level>=2)
  assert.equal(chosen.routes[0].model,'gpt-6.2-sol')
  assert.deepEqual(chosen.routes[1],{model:'gpt-6.3-astra',effort:'medium'})
})

test('i livelli documentati di Astra First corrispondono ai piani e alla scala della skill',()=>{
  const readDoc=f=>readFileSync(new URL(f,import.meta.url),'utf8')
  const rows=readDoc('./examples/README.md').split(/\r?\n/).filter(l=>/^\| L\d \|/.test(l))
  const guide=readDoc('./plugins/codex-orchestrator/skills/orchestrate/SKILL.md')
  const axes=[['trivial','simple','moderate','complex'],['public','private','sensitive'],['low','medium','high']]
  assert.equal(rows.length,16)
  for(const [i,row] of rows.slice(8).entries()){
    const [role,a,b,d,category,flag]=row.split('`')[1].split(' ')
    const values=[a,b,d].map((x,j)=>axes[j].indexOf(x))
    const skill=guide.split('\n').find(l=>l.startsWith('| L'+i+' |'))
    assert.ok(skill && (i>5 || skill.includes([a,b,d].join(' '))))
    const cols=rows[i].split('|').map(v=>v.trim().toLowerCase())
    for(const [j,name] of ['openai-only','astra-first','flash-first','astra-only'].entries()){
      const cfg=resolveConfig({},JSON.parse(readFileSync(setupPath(name))))
      const s=plan(cfg,role,...values,category,flag?Number(flag.split('=')[1]):undefined)
      assert.equal(s.initialLevel,i)
      const first=s.routes[0]
      assert.equal(first.model.split('-').at(-1)+' '+first.effort,cols[j+2])
    }
  }
})

test('Astra Only e Flash First bloccato usano Astra low solo a L0 e L1, con recupero medium',t=>{
  for(const name of ['astra-only','flash-first-openrouter']){
    const run=fixture(t)
    run('setup','apply','project',name)
    if(name!=='astra-only'){
      const active=run('plan','develop',0,0,0)
      assert.ok(active.routes[0].model.includes('/'))
      assert.deepEqual(active.routes[1],{model:'gpt-6.3-astra',effort:'medium'})
      run('set','project','openaiOnly','true')
    }
    const status=run('status')
    assert.equal(status.mode,'openai-only')
    assert.deepEqual(status.externalModels,[])
    assert.deepEqual(status.supervisor,{model:'gpt-6.3-astra',effort:'medium'})
    for(const i of [0,1]){
      const task=run('start','develop',i,0,0)
      assert.deepEqual(task.current,{model:'gpt-6.3-astra',effort:'low'})
      assert.deepEqual(run('event',task.run,0,'failed').current,{model:'gpt-6.3-astra',effort:'medium'})
    }
    assert.equal(run('plan','review',0,0,0).routes[0].effort,'medium')
    assert.equal(run('plan','develop',2,0,0).routes[0].effort,'medium')
    assert.equal(run('plan','develop',0,0,0,'--sensitive').routes[0].effort,'medium')
  }
})

test('Solo OpenAI di fabbrica equivale ad Astra First bloccato e mantiene gli override',()=>{
  const solo=resolveConfig({},JSON.parse(readFileSync(setupPath('openai-only'))))
  const blocked=resolveConfig({openaiOnly:true},JSON.parse(readFileSync(setupPath('astra-first'))))
  for(const cfg of [resolveConfig(),solo]){
    assert.equal(cfg.mode,'openai-only')
    assert.deepEqual(cfg.loop,blocked.loop)
    assert.equal(cfg.profiles.Adaptive.reviewAndEscalation,true)
    // v3: `follow-chat` con consiglio Astra medium equivale al supervisore
    // oggetto di Astra First bloccato.
    const supervisorTarget=config=>config.profiles.Adaptive.supervisor==='follow-chat'
      ? config.profiles.Adaptive.recommendedSupervisor : config.profiles.Adaptive.supervisor
    assert.deepEqual(supervisorTarget(cfg),supervisorTarget(blocked))
    for(const role of ['develop','review','docs','debug','explore','test'])
      for(let a=0;a<4;a++) for(let b=0;b<3;b++) for(let d=0;d<3;d++){
        const run=x=>plan(x,role,a,b,d)
        assert.deepEqual(run(cfg),run(blocked))
        assert.deepEqual(advance(cfg,run(cfg),'failed'),advance(blocked,run(blocked),'failed'))
      }
  }
  const custom=resolveConfig({loop:{maxAttempts:3},profiles:{Adaptive:{reviewAndEscalation:false}}})
  assert.equal(custom.loop.maxAttempts,3)
  assert.equal(plan(custom,'review',0,0,0).initialLevel,0)
  assert.equal(resolveConfig({profile:'Balanced'}).loop.maxAttempts,4)
  assert.equal(resolveConfig(external).profiles.Adaptive.reviewAndEscalation,false)
})
