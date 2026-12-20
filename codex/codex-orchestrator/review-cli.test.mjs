import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { catalog } from './plugins/codex-orchestrator/engine.mjs'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs',import.meta.url))
const usage = { kind:'measured', tokens:100, currency:'EUR', cost:1 }
function sandbox(t) {
  const temp = mkdtempSync(join(tmpdir(),'review-cli-'))
  t.after(() => rmSync(temp,{ recursive:true, force:true }))
  const home = join(temp,'home'), cwd = join(temp,'A')
  mkdirSync(cwd)
  mkdirSync(join(temp,'B'))
  const env = { ...process.env, CODEX_HOME:home, CODEX_THREAD_ID:'test', CODEX_ORCHESTRATOR_SENSITIVE:'0',
    CODEX_ORCHESTRATOR_WORKER:'0', CODEX_AGENT_ID:'', CODEX_ORCHESTRATOR_AVAILABLE:JSON.stringify(catalog) }
  function call(args,body,fail,project=cwd) {
    const p = spawnSync(process.execPath,[cli,...args],{ cwd:project, env, input:JSON.stringify(body), encoding:'utf8' })
    if (fail) { assert.equal(p.status,1,p.stdout); assert.match(p.stderr,fail); return }
    assert.equal(p.status,0,args.join(' ')+' '+JSON.stringify(body)+' '+p.stderr)
    return JSON.parse(p.stdout)
  }
  const run = (...args) => call(['review-loop',...args])
  let s
  function start(...args) { s=run('start','demo','--criteria=AC',...args).snapshot; return s }
  function submit(body,fail,...args) {
    const result = call(['review-loop','submit','demo',...args],body,fail)
    if (result && !result.replayed) s = result.snapshot
    return result
  }
  const send = (type,extra={},fail,...args) => submit({ type, expectedRev:s.campaignRev, commandId:'c'+s.campaignRev,...extra },fail,...args)
  function review(ids=[]) {
    const reviewedVersion = send('snapshot_sealed').snapshot.version
    const round = 1
    send('tests_completed',{ version:reviewedVersion, round, proofRef:'tests' })
    const runId = randomUUID()
    const link = { runId, unitId:'U', phase:'review', round, fixPass:0, findingIds:[] }
    send('run_linked',link)
    assert.equal(run('next','demo').actions[0].type,'worker_reserved')
    const reservationId='res'
    const reserve = { ...link, type:'worker_reserved', reservationId, estimate:usage, expectedRev:s.campaignRev, commandId:'reserve' }
    assert.equal(submit(reserve).delegate,true)
    assert.equal(submit(reserve).delegate,false)
    submit({ ...reserve, reservationId:'other' },/COMMAND_CONFLICT/)
    send('worker_finished',{ runId,reservationId,usage,outcome:'delivered',workerThread:'reviewer' })
    send('review_submitted',{ reviewRunId:runId, round, reviewedVersion, findingIds:ids,
      coverage:[{ cellId:'AC',status:ids.length ? 'fail' : 'pass',proofRef:'proof' }] })
    send('run_closed',{ runId,outcome:'verified',findingIds:[] })
    assert.equal(call(['state',runId]).action,'verified')
    return reviewedVersion
  }
  return { cwd,home,temp,run,call,start,send,review,submit }
}

test('Flash First limita anche una campagna con override a otto round',t=>{
  const {call,run}=sandbox(t)
  call(['setup','apply','project','flash-first'])
  const plan=run('plan','demo','--criteria=AC','--override={"maxRounds":8,"maxFixPasses":7,"maxReviewRetries":2}')
  assert.equal(plan.settings.maxRounds,2)
  assert.equal(plan.settings.maxFixPasses,1)
  assert.equal(plan.settings.maxFixAttemptsPerFinding,1)
  assert.equal(plan.settings.maxReviewRetries,0)
  assert.deepEqual(plan.roles.review,[{provider:'deepseek',model:'deepseek-v4.1-flash',effort:'max',level:4}])
})

test('help example, read-only plan, independent audit, stale file and acceptance',t => {
  const { run,start,cwd,home,call,temp,send,review } = sandbox(t)
  assert.ok(run('--help').includes('cxo review-loop start demo --audit --criteria=AC'))
  assert.equal(run('plan','demo','--criteria=AC','--audit').settings.autoFix,false)
  assert.equal(existsSync(home),false)
  assert.equal(start('--audit','-s').sensitive,true)
  assert.deepEqual(run('list'),['demo'])
  assert.deepEqual(call(['review-loop','list'],undefined,null,join(temp,'B')),[])
  assert.equal(run('next','demo').actions[0].type,'snapshot_sealed')
  const reviewedVersion = review()
  send('triaged',{ reviewedVersion,findingIds:[] })
  send('final_checked',{ reviewedVersion,passed:true,proofRef:'final' })
  writeFileSync(join(cwd,'new.js'),'changed')
  const close = { reviewedVersion,outcome:'accepted',reason:'complete' }
  send('closed',close,/VERSION_MISMATCH/)
  rmSync(join(cwd,'new.js'))
  send('closed',close)
  assert.equal(run('report','demo').snapshot.state,'accepted')
  assert.deepEqual(run('next','demo').actions,[])
})

test('native rejection is terminal and replay does not duplicate telemetry',t => {
  const { start,send,review,submit,call,cwd } = sandbox(t)
  start()
  const runId=randomUUID(), reservationId='dev'
  const link={ runId,phase:'development',round:0,fixPass:0,unitId:'U',findingIds:[] }
  send('run_linked',link)
  send('worker_reserved',{ ...link,reservationId,estimate:usage })
  assert.equal(call(['event',runId,'0','help','H1']).action,'guide')
  assert.equal(call(['event',runId,'1','reply','H1']).action,'resume')
  call(['event',runId,'2','reply','H1'],undefined,/duplicata/)
  send('worker_finished',{ runId,reservationId,usage,outcome:'delivered',workerThread:'developer' })
  const reviewedVersion=review(['F'])
  send('finding_registered',{ reviewedVersion,round:1,findingId:'F',unitId:'U',criterionId:'AC',
    severity:'P1',classification:'first_seen',proofRef:'p' })
  const { event }=send('run_closed',{ runId,outcome:'review_rejected',findingIds:['F'] })
  const { eventId,campaignRev,at,...body }=event
  assert.ok(submit({ ...body,expectedRev:campaignRev-1 }).replayed)
  assert.equal(call(['state',runId]).action,'review_rejected')
  const lines=readFileSync(join(cwd,'.orchestrator','runs',runId+'.events.jsonl'),'utf8').trim().split('\n')
  assert.equal(lines.length,4)
})

test('revocations and budget tighten before delegation, operational stop remains available',t => {
  const { start,call,run,send }=sandbox(t)
  call(['set','global','reviewLoop.budget.maxCost','null'])
  call(['set','project','reviewLoop.maxRounds','8'])
  assert.equal(start().settings.maxRounds,8)
  const link={ runId:randomUUID(),phase:'development',round:0,fixPass:0,unitId:'U',findingIds:[] }
  send('run_linked',link)
  const reserve={ ...link,reservationId:'dev',estimate:usage }
  send('worker_reserved',reserve,/MODEL_UNAVAILABLE/,'--available={}')
  call(['set','project','reviewLoop.budget.maxTokens','150'])
  send('worker_reserved',reserve,/insufficient_budget/)
  run('pause','demo','2','p')
  call(['set','project','enabled','false'])
  call(['review-loop','resume','demo','3','r'],undefined,/disattivata/)
  send('run_closed',{ runId:link.runId,outcome:'cancelled',findingIds:[],expectedRev:3 })
  assert.equal(run('stop','demo','4','z').snapshot.state,'cancelled')
})

test('four fixed-profile corrections, fresh manifests and final acceptance',t => {
  const { start,send,call,cwd }=sandbox(t)
  call(['set','project','profile','Balanced'])
  const config={ maxStalledRounds:4, independentReviewer:false }
  const initial=start('--override='+JSON.stringify(config))
  assert.equal(initial.settings.mode,'fixed')
  const level=initial.routes[0].level
  const finding={ findingId:'F',unitId:'U',criterionId:'AC',severity:'P1',proofRef:'proof' }
  let version=send('snapshot_sealed').snapshot.version
  let beforeVersion, sourceRunId
  for (let round=1; round<=5; round++) {
    const fixed=round===5, fixPass=round-1, reviewRunId='manual'+round
    const current={ round, reviewedVersion:version }
    send('tests_completed',{ version, round, proofRef:'tests' })
    send('review_submitted',{ ...current,reviewRunId,findingIds:fixed ? [] : ['F'],
      coverage:[{ cellId:'AC',status:fixed ? 'pass' : 'fail',proofRef:'proof' }] })
    if (!fixPass) send('finding_registered',{ ...current,...finding,classification:'first_seen' })
    else {
      send('finding_evaluated',{ ...current,...finding,classification:fixed ? 'verified_fixed' : 'unresolved',
        reviewRunId,fixPass,fixAttemptId:'attempt'+fixPass,sourceRunId,beforeVersion,
        decision:{ reason:'tested',fromLevel:level,toLevel:level } })
      send('run_closed',{ runId:sourceRunId,outcome:fixed ? 'verified' : 'review_rejected',findingIds:fixed ? [] : ['F'] })
    }
    send('triaged',{ reviewedVersion:version,findingIds:fixed ? [] : ['F'] })
    if (fixed) break
    beforeVersion=version
    sourceRunId=randomUUID()
    const link={ runId:sourceRunId,phase:'fix',round,fixPass:round,unitId:'U',findingIds:['F'] }
    const reservationId='fix'+round
    send('run_linked',link)
    send('fix_assigned',{ runId:sourceRunId,fixPass:round,fixAttemptId:'attempt'+round,findingId:'F',beforeVersion })
    assert.ok(send('worker_reserved',{ ...link,reservationId,estimate:usage }).delegate)
    writeFileSync(join(cwd,'app.js'),'// revision '+round)
    send('worker_finished',{ runId:sourceRunId,reservationId,usage,outcome:'delivered',workerThread:'developer' })
    version=send('fixes_completed',{ beforeVersion,proofRef:'fix',regressionProofRef:'reg' }).snapshot.version
    assert.notEqual(beforeVersion,version)
  }
  send('final_checked',{ reviewedVersion:version,passed:true,proofRef:'final' })
  const { snapshot }=send('closed',{ reviewedVersion:version,outcome:'accepted',reason:'complete' })
  assert.equal(snapshot.findings[0].attempts,4)
  assert.equal(snapshot.state,'accepted')
})

test('T21 sensitive policy is frozen and a revocation during pause blocks resume',t => {
  const { call,run,start }=sandbox(t)
  call(['trust','project','set','openai,deepseek'])
  const s=start('-s')
  assert.ok(s.sensitive)
  run('pause','demo','1','p')
  call(['trust','project','set','openai'])
  call(['review-loop','resume','demo','2','r'],undefined,/POLICY_CHANGED/)
  assert.equal(run('status','demo').snapshot.state,'paused')
  assert.equal(run('stop','demo','2','end').snapshot.state,'cancelled')
})

test('T03 nullable budget and list values round-trip through CLI without partial writes',t => {
  const { call }=sandbox(t)
  call(['set','global','reviewLoop.budget.currency','EUR'])
  call(['set','global','reviewLoop.budget.maxCost','10.5'])
  call(['set','project','reviewLoop.budget.maxCost','null'])
  call(['set','project','reviewLoop.blockingSeverities','P0,P1'])
  call(['set','project','reviewLoop.blockingSeverities','P0,P0'],undefined,/INVALID_FIELD/)
  const current=call(['status']).reviewLoop
  assert.deepEqual(current.blockingSeverities,['P0','P1'])
  assert.equal(current.budget.maxCost,null)
  call(['unset','project','reviewLoop.budget.maxCost'])
  assert.equal(call(['status']).reviewLoop.budget.maxCost,10.5)
})

test('manifest multi-root esplicito persiste radici relative e rileva modifiche fuori dalla radice principale',t => {
  const { run,start,send,call,temp,home }=sandbox(t)
  const roots=[{id:'app',path:'.'},{id:'lib',path:'../B'}]
  const option='--roots='+JSON.stringify(roots)
  const plan=run('plan','demo','--criteria=AC','--audit',option)
  assert.deepEqual(plan.roots,roots)
  assert.equal(existsSync(home),false)
  assert.equal(JSON.stringify(plan).includes(temp),false)
  const initial=start('--audit',option)
  assert.deepEqual(initial.roots,roots)
  const {snapshot}=send('snapshot_sealed')
  assert.deepEqual(snapshot.rootVersions.map(row=>row.id),['app','lib'])
  assert.ok(snapshot.rootVersions.every(row=>/^[0-9a-f]{64}$/.test(row.version)))
  const foreignFile=join(temp,'B','foreign.js')
  writeFileSync(foreignFile,'changed')
  assert.equal(run('next','demo').blockedReason,'VERSION_MISMATCH')
  call(['review-loop','next','demo','--roots='+JSON.stringify([{id:'app',path:'.'}])],undefined,
    /ROOT_CONFIGURATION_MISMATCH/)
  rmSync(foreignFile)
  assert.equal(run('next','demo').blockedReason,undefined)
  const report=run('report','demo')
  assert.deepEqual(report.snapshot.rootVersions.map(row=>row.id),['app','lib'])
  const sealed=report.events.find(event=>event.type==='snapshot_sealed')
  assert.equal(sealed.rootVersions.length,2)
  assert.equal(JSON.stringify(report).includes(JSON.stringify(temp).slice(1,-1)),false)
})

test('review_rejected senza reviewLink viene rifiutato senza mutare il run nativo',t => {
  const {call}=sandbox(t)
  const created=call(['start','develop','simple','private','low','coding'])
  call(['event',created.run,'0','review_rejected'],undefined,/REVIEW_LINK_REQUIRED/)
  const state=call(['state',created.run])
  assert.equal(state.action,'spawn')
  assert.equal(state.rev,0)
})

test('hook usa isServiceMessage e il marker nasce solo con la consegna finale accettata',t => {
  const {start,send,review,call}=sandbox(t)
  start('--audit')
  assert.equal(call(['doctor']).hook.started,false)
  const prompt={hook_event_name:'UserPromptSubmit',session_id:'test',prompt:'ottimo lavoro'}
  assert.deepEqual(call(['hook'],prompt),{})
  const reviewedVersion=review()
  send('triaged',{reviewedVersion,findingIds:[]})
  send('final_checked',{reviewedVersion,passed:true,proofRef:'final'})
  assert.equal(call(['doctor']).hook.started,false)
  send('closed',{reviewedVersion,outcome:'accepted',reason:'complete'})
  assert.equal(call(['doctor']).hook.started,true)
  assert.match(call(['hook'],prompt).hookSpecificOutput.additionalContext,/orchestrator-feedback/)
  assert.deepEqual(call(['hook'],{...prompt,prompt:JSON.stringify({payload:{campaignId:'C1'}})}),{})
  assert.deepEqual(call(['hook'],{...prompt,source:'automatic_review',prompt:'ottimo'}),{})
})
