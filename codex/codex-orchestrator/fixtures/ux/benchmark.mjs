import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { resolveAnalyticsPaths } from '../../plugins/codex-orchestrator/analytics/paths.mjs'
import { openAnalyticsDb } from '../../plugins/codex-orchestrator/analytics/storage/db.mjs'
import { importOrchestrator } from '../../plugins/codex-orchestrator/analytics/sources/orchestrator.mjs'
import { buildCostContext } from '../../plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import { parseFilters, getOrchestration } from '../../plugins/codex-orchestrator/analytics/metrics/queries.mjs'

// Misura il calcolo della vista, senza includere la rete o il rendering del browser.
const results = []
for (let sample = 0; sample < 3; sample++) {
  const root = fs.mkdtempSync(join(tmpdir(), 'cxo-a31-'))
  const codexHome = join(root, 'home')
  const runs = join(root, 'project', '.orchestrator', 'runs')
  fs.mkdirSync(runs, {recursive:true})
  fs.mkdirSync(codexHome)
  const db = await openAnalyticsDb(resolveAnalyticsPaths(codexHome).analyticsDir)
  try {
    for (let i=0; i<1000; i++) {
      const run = randomUUID()
      const startedAt = Date.now()-60000-i*10
      const state = {run, startedAt, updatedAt:startedAt+5000, attempt:1, help:1, action:'verified',
        role:i%2 ? 'test' : 'develop', category:'feature', routes:[{model:'gpt-6-sol',effort:'medium'}]}
      fs.writeFileSync(join(runs, run+'.json'), JSON.stringify(state))
      const lines = ['help','reply'].map((type,rev)=>JSON.stringify({run,type,rev:rev+1,at:startedAt+rev*500,attempt:1,helpId:'H1'}))
      fs.writeFileSync(join(runs, run+'.events.jsonl'),lines.join('\n')+'\n')
    }
    const start = performance.now()
    const stats = importOrchestrator({db,codexHome,settings:{enabled:true},extraProjectRoots:[join(root,'project')]})
    const imported = performance.now()
    assert.equal(stats.runsImported,1000)
    const ctx = buildCostContext(db,codexHome)
    const ready = performance.now()
    const all = getOrchestration(db,parseFilters({}),ctx)
    const opened = performance.now()
    const filtered = getOrchestration(db,parseFilters({role:'test'}),ctx)
    const end = performance.now()
    assert.equal(all.helpH1,1000)
    assert.equal(filtered.helpH1,500)
    results.push([imported-start, opened-ready, end-opened].map(n=>Number(n.toFixed(1))))
  } finally {
    db.close()
    fs.rmSync(root,{recursive:true,force:true})
  }
}
console.log(JSON.stringify({ms:['import','view','filter'],results,median:results[0].map((_,i)=>results.map(r=>r[i]).sort((a,b)=>a-b)[1])}))
