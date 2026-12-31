import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

const CLI_PATH = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))

function makeEnv(t) {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v4-cli-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const codexHome = join(base, 'codex-home')
  const projectRoot = join(base, 'project')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(join(projectRoot, '.git'), { recursive: true })
  return { base, codexHome, projectRoot }
}

function runCli(args, { codexHome, cwd, input = '', env = {} }) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...process.env, CODEX_HOME: codexHome, ...env },
  })
}

test('status, --compact e CXO_COMPACT=1', (t) => {
  const { codexHome, projectRoot } = makeEnv(t)
  const full = runCli(['status'], { codexHome, cwd: projectRoot })
  assert.equal(full.status, 0, full.stderr)
  const parsed = JSON.parse(full.stdout)
  assert.equal(parsed.schemaVersion, 4)
  assert.equal(parsed.preset, 'openai')
  assert.equal(parsed.enabled, true)
  assert.equal(parsed.maxDepth, 2)
  assert.ok(parsed.paths)

  const compact = runCli(['status', '--compact'], { codexHome, cwd: projectRoot })
  assert.equal(compact.status, 0, compact.stderr)
  const cp = JSON.parse(compact.stdout)
  assert.equal(cp.preset, 'openai')
  assert.equal(cp.paths, undefined)
  assert.equal(cp.sources, undefined)
  assert.equal(compact.stdout.trim().split('\n').length, 1)

  const envCompact = runCli(['status'], { codexHome, cwd: projectRoot, env: { CXO_COMPACT: '1' } })
  assert.equal(envCompact.status, 0, envCompact.stderr)
  assert.equal(JSON.parse(envCompact.stdout).paths, undefined)
})

test('preset list/use/set e on/off', (t) => {
  const { codexHome, projectRoot } = makeEnv(t)

  const list = runCli(['preset', 'list'], { codexHome, cwd: projectRoot })
  assert.equal(list.status, 0, list.stderr)
  assert.deepEqual(JSON.parse(list.stdout).presets.map(p => p.name), ['openai', 'hybrid', 'external'])

  const useGlobal = runCli(['preset', 'use', 'hybrid'], { codexHome, cwd: projectRoot })
  assert.equal(useGlobal.status, 0, useGlobal.stderr)
  assert.equal(JSON.parse(useGlobal.stdout).preset, 'hybrid')

  const useProject = runCli(['preset', 'use', 'external', '--project'], { codexHome, cwd: projectRoot })
  assert.equal(useProject.status, 0, useProject.stderr)
  assert.equal(JSON.parse(runCli(['status'], { codexHome, cwd: projectRoot }).stdout).preset, 'external')

  const setTierRes = runCli(
    ['preset', 'set', 'fast', 'openrouter/deepseek-flash-latest', 'low', '--project'],
    { codexHome, cwd: projectRoot },
  )
  assert.equal(setTierRes.status, 0, setTierRes.stderr)
  const st = JSON.parse(runCli(['status'], { codexHome, cwd: projectRoot }).stdout)
  assert.equal(st.preset, 'custom')
  assert.equal(st.tiers.fast.model, 'openrouter/deepseek-flash-latest')

  assert.equal(runCli(['off'], { codexHome, cwd: projectRoot }).status, 0)
  assert.equal(JSON.parse(runCli(['status'], { codexHome, cwd: projectRoot }).stdout).enabled, false)
  assert.equal(runCli(['on'], { codexHome, cwd: projectRoot }).status, 0)
  assert.equal(JSON.parse(runCli(['status'], { codexHome, cwd: projectRoot }).stdout).enabled, true)
})

test('alias di compatibilità setup verify/apply/dry-run', (t) => {
  const { codexHome, projectRoot } = makeEnv(t)

  const verify = runCli(['setup', 'verify'], { codexHome, cwd: projectRoot })
  assert.equal(verify.status, 1, verify.stderr)
  assert.equal(JSON.parse(verify.stdout).ok, false)
  assert.equal(JSON.parse(verify.stdout).hookStatus, 'unknown')
  assert.match(verify.stderr, /Impossibile verificare/)

  const dry = runCli(['setup', 'apply', 'global', 'openai-only', '--dry-run'], { codexHome, cwd: projectRoot })
  assert.equal(dry.status, 0, dry.stderr)
  const dryJson = JSON.parse(dry.stdout)
  assert.equal(dryJson.dryRun, true)
  assert.equal(dryJson.preset, 'openai')
  assert.equal(fs.existsSync(join(codexHome, 'orchestrator', 'config.json')), false)

  const applyDaily = runCli(['setup', 'apply', 'project', 'daily'], { codexHome, cwd: projectRoot })
  assert.equal(applyDaily.status, 0, applyDaily.stderr)
  assert.equal(JSON.parse(runCli(['status'], { codexHome, cwd: projectRoot }).stdout).preset, 'hybrid')
})

test('route in chat diretta: down-routing, direct, fresh, escalate, available, --compact', (t) => {
  const { codexHome, projectRoot } = makeEnv(t)
  runCli(['preset', 'use', 'hybrid'], { codexHome, cwd: projectRoot })

  const down = runCli(
    ['route', 'explore', 'low', '--chat-model=gpt-6.3-astra', '--chat-effort=medium'],
    { codexHome, cwd: projectRoot },
  )
  assert.equal(down.status, 0, down.stderr)
  const d = JSON.parse(down.stdout)
  assert.equal(d.action, 'delegate')
  assert.equal(d.model, 'deepseek/deepseek-v4.1-flash')
  assert.equal(d.forkTurns, 'none')
  assert.equal(d.maxDepth, 2)

  const direct = runCli(
    ['route', 'develop', 'medium', '--chat-model=deepseek/deepseek-v4.1-flash', '--chat-effort=high'],
    { codexHome, cwd: projectRoot },
  )
  assert.equal(JSON.parse(direct.stdout).action, 'direct')

  const fresh = runCli(
    ['route', 'develop', 'medium', '--chat-model=deepseek/deepseek-v4.1-flash', '--chat-effort=high', '--fresh'],
    { codexHome, cwd: projectRoot },
  )
  assert.equal(JSON.parse(fresh.stdout).action, 'delegate')
  assert.equal(JSON.parse(fresh.stdout).forkTurns, 'none')

  for (const available of ['--available=', '--available=[]', '--available=other']) {
    const result = runCli(['route', 'review', available, '--compact'], { codexHome, cwd: projectRoot })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(JSON.parse(result.stdout).action, 'direct')
  }

  const esc = runCli(
    ['route', 'debug', 'high', '--escalate', '--available=gpt-6.3-astra,gpt-6.2-sol', '--compact'],
    { codexHome, cwd: projectRoot },
  )
  const ej = JSON.parse(esc.stdout)
  assert.equal(ej.tier, 'escalation')
  assert.equal(ej.model, 'gpt-6.3-astra')
  assert.equal(ej.fallbackUsed, undefined)
})

test('hook UserPromptSubmit è strettamente read-only, rapido e rispetta enabled/agent_id', (t) => {
  const { codexHome, projectRoot } = makeEnv(t)
  const t0 = performance.now()
  const active = runCli(['hook'], {
    codexHome,
    cwd: projectRoot,
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'sess-123' }),
  })
  const elapsedMs = performance.now() - t0
  assert.equal(active.status, 0, active.stderr)
  const out = JSON.parse(active.stdout)
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit')
  assert.match(out.hookSpecificOutput.additionalContext, /cxo route/)
  assert.ok(elapsedMs < 1500, `hook troppo lento: ${elapsedMs.toFixed(1)} ms`)

  // Zero file creati in CODEX_HOME o nel progetto
  assert.deepEqual(fs.readdirSync(codexHome), [])
  assert.equal(fs.existsSync(join(projectRoot, '.orchestrator')), false)

  // Subagente: nessun promemoria
  const sub = runCli(['hook'], {
    codexHome,
    cwd: projectRoot,
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'sess-123', agent_id: 'worker-1' }),
  })
  assert.deepEqual(JSON.parse(sub.stdout), {})

  // Stdin invalido: {}
  const bad = runCli(['hook'], { codexHome, cwd: projectRoot, input: '{invalid' })
  assert.equal(bad.status, 0)
  assert.deepEqual(JSON.parse(bad.stdout), {})

  // Orchestrazione disattivata: {}
  runCli(['off'], { codexHome, cwd: projectRoot })
  const disabled = runCli(['hook'], {
    codexHome,
    cwd: projectRoot,
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'sess-123' }),
  })
  assert.deepEqual(JSON.parse(disabled.stdout), {})
})

test('status, route e hook funzionano con percorso CODEX_HOME non scrivibile senza creare file', (t) => {
  const { base, projectRoot } = makeEnv(t)
  // Usa un file regolare al posto della directory CODEX_HOME così qualsiasi scrittura fallirebbe.
  const fakeHome = join(base, 'codex-home-file')
  fs.writeFileSync(fakeHome, 'readonly', 'utf8')

  const st = runCli(['status'], { codexHome: fakeHome, cwd: projectRoot })
  assert.equal(st.status, 0, st.stderr)
  assert.equal(JSON.parse(st.stdout).preset, 'openai')

  const rt = runCli(['route', 'explore', 'low'], { codexHome: fakeHome, cwd: projectRoot })
  assert.equal(rt.status, 0, rt.stderr)
  assert.equal(JSON.parse(rt.stdout).action, 'delegate')

  const hk = runCli(['hook'], {
    codexHome: fakeHome,
    cwd: projectRoot,
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'sess-ro' }),
  })
  assert.equal(hk.status, 0, hk.stderr)
  assert.equal(JSON.parse(hk.stdout).hookSpecificOutput.hookEventName, 'UserPromptSubmit')
  assert.equal(fs.existsSync(join(projectRoot, '.orchestrator')), false)
})

test('il comando registrato esegue il modulo autonomo e conserva il contratto di cxo hook', t => {
  const { codexHome, projectRoot } = makeEnv(t)
  const manifest = new URL('./plugins/codex-orchestrator/hooks/hooks.json', import.meta.url)
  const { command } = JSON.parse(fs.readFileSync(manifest, 'utf8')).hooks.UserPromptSubmit[0].hooks[0]
  assert.equal(command, 'node "${PLUGIN_ROOT}/hooks/user-prompt-submit.mjs"')
  const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'test' })
  const hook = spawnSync(process.execPath, [fileURLToPath(new URL('user-prompt-submit.mjs', manifest))], {
    cwd: projectRoot, input, encoding: 'utf8', env: { ...process.env, CODEX_HOME: codexHome },
  })
  assert.equal(hook.status, 0, hook.stderr)
  const alias = runCli(['hook'], { codexHome, cwd: projectRoot, input })
  assert.deepEqual(JSON.parse(hook.stdout), JSON.parse(alias.stdout))
})

test('avviso di trust per il solo hook CXO, anche se abilitato ma modificato', async () => {
  const { hookStatus } = await import('./plugins/codex-orchestrator/hook-status.mjs')
  const hook = {
    pluginId: 'codex-orchestrator@orchestrator-local',
    eventName: 'userPromptSubmit',
    enabled: true,
    command: 'node "${PLUGIN_ROOT}/hooks/user-prompt-submit.mjs"',
  }
  const other = { ...hook, pluginId: 'other', trustStatus: 'trusted' }
  for (const trustStatus of ['modified', 'untrusted', 'trusted', 'managed']) {
    const result = hookStatus({ hooks: [other, { ...hook, trustStatus }] })
    assert.equal(result.status, trustStatus)
    if (['trusted', 'managed'].includes(trustStatus)) assert.equal(result.warning, null)
    else assert.match(result.warning, /Settings → Hooks.*Trust/)
  }
  const check = command => hookStatus({ hooks: [{ ...hook, trustStatus: 'trusted', command }] })
  assert.equal(check('node "${PLUGIN_ROOT}/cli.mjs" hook').status, 'outdated')
  assert.equal(check('node "C:\\My Plugins\\hooks\\user-prompt-submit.mjs"').status, 'trusted')
  assert.equal(check(undefined).status, 'unknown')
  assert.equal(hookStatus({ hooks: [other] }).status, 'missing')
  assert.equal(hookStatus({ hooks: [{ ...hook, enabled: false }] }).status, 'disabled')
  assert.equal(hookStatus({ hooks: [], errors: [{}] }).status, 'unknown')
})

test('ogni preset riceve la stessa regola e consulta il proprio routing su richiesta', t => {
  const { codexHome, projectRoot } = makeEnv(t)
  const env = { codexHome, cwd: projectRoot }
  const prompts = ['Rivedi la funzione di esempio', 'procedi']
  const contexts = []
  for (const [preset, complexity, model] of [
    ['openai', 'medium', 'gpt-6.2-sol'],
    ['hybrid', 'medium', 'deepseek/deepseek-v4.1-flash'],
    ['external', 'high', 'deepseek/deepseek-v4-pro'],
  ]) {
    const setup = runCli(['preset', 'use', preset, '--project'], env)
    assert.equal(setup.status, 0, setup.stderr)
    for (const prompt of prompts) {
      const event = { hook_event_name: 'UserPromptSubmit', session_id: 'sessione', prompt }
      const result = runCli(['hook'], { ...env, input: JSON.stringify(event) })
      assert.equal(result.status, 0, result.stderr)
      const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext
      assert.match(context, /^Quando CXO è attivo, a ogni turno valuta in silenzio/)
      assert.match(context, /cxo route <ruolo> <low\|medium\|high> --compact/)
      assert.match(context, /cli\.mjs/)
      assert.doesNotMatch(context, /"roles"|"targets"/)
      assert.equal(context.includes(prompt), false)
      contexts.push(context)
    }
    const result = runCli(['route', 'review', complexity, '--compact'], env)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(JSON.parse(result.stdout).model, model)
  }
  assert.equal(new Set(contexts).size, 1)
})

test('la delega parziale consente di tenere lo sviluppo in chat e affidare le guide a un worker', t => {
  const { codexHome, projectRoot } = makeEnv(t)
  const event = {
    hook_event_name: 'UserPromptSubmit',
    session_id: 'mixed',
    prompt: 'Implementa la modifica e aggiorna le guide',
    model: 'gpt-6.2-sol',
    reasoning_effort: 'medium',
  }
  const result = runCli(['hook'], { codexHome, cwd: projectRoot, input: JSON.stringify(event) })
  assert.equal(result.status, 0, result.stderr)
  const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext
  assert.match(context, /esecuzione diretta, delega parziale e delega completa/)
  assert.match(context, /ha un risultato verificabile, può procedere in parallelo o beneficia di una verifica indipendente/)
  assert.match(context, /la sua rotta prevede la delega, avvia un agente prima di svolgere quella parte/)
  assert.match(context, /chiarimenti rapidi, le attività inseparabili e le parti con rotta `direct`/)
  assert.match(context, /verifica finale/)
  const flags = ['--chat-model=gpt-6.2-sol', '--chat-effort=medium']
  assert.ok(context.includes(`--compact ${flags.join(' ')}`))
  assert.match(context, /forkTurns/)
  assert.match(context, /maxDepth/)
  const env = { codexHome, cwd: projectRoot }
  const dev = runCli(['route', 'develop', 'medium', '--compact', ...flags], env)
  assert.equal(dev.status, 0, dev.stderr)
  assert.equal(JSON.parse(dev.stdout).action, 'direct')
  const docs = runCli(['route', 'docs', 'medium', '--compact', ...flags], env)
  assert.equal(docs.status, 0, docs.stderr)
  const { action, model, effort, forkTurns, maxDepth } = JSON.parse(docs.stdout)
  assert.deepEqual({ action, model, effort, forkTurns, maxDepth }, {
    action: 'delegate', model: 'gpt-6-luna', effort: 'low', forkTurns: 'none', maxDepth: 2,
  })
})
