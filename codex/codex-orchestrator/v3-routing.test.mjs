// V3-10 · A01, A07, A18 — Router d'intento, snellimento di `orchestrate`
// e batteria di 30 prompt naturali italiani.
//
// Il test è deterministico e offline: legge i file di skill reali, la fixture
// oracolo `fixtures/v3/routing-30-prompts.json` e un router a punteggio basato
// sulle `description` dei frontmatter e sui trigger naturali documentati nel
// router d'intento di `orchestrate/SKILL.md`. Nessuna chiamata a modelli.

import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const nativeDir = dirname(fileURLToPath(import.meta.url))
const skillsDir = join(nativeDir, 'plugins', 'codex-orchestrator', 'skills')
const orchestratePath = join(skillsDir, 'orchestrate', 'SKILL.md')
const fixturePath = join(nativeDir, 'fixtures', 'v3', 'routing-30-prompts.json')

const ORCHESTRATE_MAX_BYTES = 12288
const SKILLS = [
  'orchestrate',
  'orchestrator-setup',
  'orchestrator-config',
  'orchestrator-analytics',
  'orchestrator-preferences',
  'orchestrator-feedback',
  'analytics',
]

const read = absolute => readFileSync(absolute, 'utf8')
const readSkill = name => read(join(skillsDir, name, 'SKILL.md'))

function frontmatterDescription(text) {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  assert.ok(block, 'frontmatter del SKILL.md mancante')
  const line = block[1].split(/\r?\n/).find(entry => entry.startsWith('description:'))
  assert.ok(line, 'frontmatter `description` mancante')
  return line.slice('description:'.length).trim().replace(/^"(.*)"$/, '$1')
}

// Trigger naturali italiani del router d'intento. Le formulazioni ricalcano
// `orchestrate/SKILL.md` e le description delle skill; le voci tecniche
// (chiavi JSON, `swap`, revoca/trust) restano su `orchestrator-config`.
const ALIASES = Object.freeze({
  'orchestrator-setup': [
    'aiutami a configurare', 'imposta', 'configurare', 'configurazione', 'configura',
    'guidami', 'ripristina', 'ripristino', 'preset', 'cambia preset', 'passa da',
    'plugin', 'da zero', 'consenti', 'dati fino a', 'dati sensibili', 'blocca',
    'consenso', 'consensi', 'torna a', 'daily', 'flash-first', 'external-only',
    'modalita', 'solo openai',
  ],
  'orchestrator-config': [
    'stato trust', 'trust', 'attendibilit', 'revoca', 'permesso', 'swap',
    'sostituisci', 'mancante', 'profilo', 'chiavi json', 'diagnostica', 'policy',
    'provider',
  ],
  'orchestrator-analytics': [
    'risparmi', 'dashboard', 'analizza', 'consumi', 'confronta', 'stato live',
    'a che ticket', 'piano corrente', 'quanti subagenti', 'subagenti',
    'help h1', 'help h2', 'aperte', 'costi', 'statistiche',
  ],
  'orchestrator-preferences': ['ricorda che', 'preferisc', 'preferenze', 'risposte brevi', 'stile'],
  'orchestrator-feedback': ['valutazione', 'giudizio', 'ottimo', 'salvami questa valutazione', 'voto'],
  'orchestrate': [
    'esegui', 'implementa', 'in autonomia', 'worktree', 'paralleli', 'parallelo',
    'ticket indipendenti', 'review indipendente', 'senza modificare i file',
    'stop', 'ferma', 'worker attivi', 'conflitti', 'merge',
  ],
})

const STOPWORDS = new Set([
  'della', 'delle', 'degli', 'dello', 'dalla', 'dalle', 'nella', 'nelle', 'alla',
  'alle', 'agli', 'con', 'per', 'tra', 'fra', 'senza', 'come', 'non', 'una', 'uno',
  'gli', 'del', 'dal', 'dei', 'sul', 'sui', 'sulla', 'sulle', 'che', 'chi', 'cui',
  'sono', 'siamo', 'verso', 'altri', 'quanto', 'cosa', 'dove', 'questo', 'questa',
  'loro', 'anche', 'piu', 'modo', 'ma', 'ed', 'ad', 'il', 'lo', 'la', 'le', 'un',
])

function tokenize(text) {
  return text
    .toLowerCase()
    .split(/[^a-z0-9àèéìòù]+/)
    .filter(token => token.length >= 4 && !STOPWORDS.has(token))
}

function commonPrefixLength(left, right) {
  let index = 0
  while (index < left.length && index < right.length && left[index] === right[index]) index += 1
  return index
}

function tokenMatches(promptToken, signalToken) {
  return promptToken === signalToken || commonPrefixLength(promptToken, signalToken) >= 5
}

// Router deterministico: 3 punti per ogni trigger naturale presente nel
// prompt, 1 punto per ogni token del frontmatter `description` della skill.
// In caso di parita vince l'ordine di `SKILLS`, che rispecchia la priorita
// documentata nel router d'intento.
function buildModels() {
  const models = []
  for (const name of SKILLS) {
    const description = frontmatterDescription(readSkill(name))
    models.push({
      name,
      tokens: tokenize(description),
      aliases: ALIASES[name] ?? [],
    })
  }
  return models
}

function route(prompt, models) {
  const lower = prompt.toLowerCase()
  const promptTokens = tokenize(prompt)
  let best = null
  for (const model of models) {
    let score = 0
    for (const alias of model.aliases) if (lower.includes(alias)) score += 3
    for (const signal of model.tokens) {
      if (promptTokens.some(token => tokenMatches(token, signal))) score += 1
    }
    if (!best || score > best.score) best = { skill: model.name, score }
  }
  return best
}

const fixture = JSON.parse(read(fixturePath))

test('A18 · snellimento: orchestrate/SKILL.md resta entro i 12 KB richiesti', () => {
  const bytes = Buffer.byteLength(read(orchestratePath))
  assert.ok(bytes <= ORCHESTRATE_MAX_BYTES,
    `orchestrate/SKILL.md pesa ${bytes} byte (> ${ORCHESTRATE_MAX_BYTES})`)
  assert.ok(bytes > 0)
})

test('A18 · router d\'intento esplicito nelle prime 30 righe di orchestrate', () => {
  const lines = read(orchestratePath).split(/\r?\n/).slice(0, 30).join('\n')
  assert.match(lines, /Router d'intento/)
  for (const token of [
    'orchestrator-setup',
    'orchestrator-config',
    'orchestrator-analytics',
    'orchestrator-preferences',
    'orchestrator-feedback',
    'orchestrate',
  ]) {
    assert.ok(lines.includes(token), `router d'intento senza ${token} nelle prime 30 righe`)
  }
  assert.match(lines, /preset/)
  assert.match(lines, /stop/i)
})

test('A01 · nuovi riferimenti di fase e worktree presenti e coerenti', () => {
  const phasePath = join(skillsDir, 'orchestrate', 'references', 'phase-coordinators.md')
  const worktreesPath = join(skillsDir, 'orchestrate', 'references', 'worktrees.md')
  assert.ok(existsSync(phasePath), 'references/phase-coordinators.md mancante')
  assert.ok(existsSync(worktreesPath), 'references/worktrees.md mancante')

  const phase = read(phasePath)
  assert.match(phase, /fork_turns="none"/)
  assert.match(phase, /multi_agent_version: "v2"/)
  assert.match(phase, /subagents set <provider\/modello> on/)
  assert.match(phase, /flat-fallback/)
  assert.match(phase, /phase-report\.json/)
  assert.match(phase, /maxReportTokens/)
  assert.match(phase, /report_too_long/)
  assert.match(phase, /continuity handoff --phase closure/)

  const worktrees = read(worktreesPath)
  for (const command of ['preflight', 'create', 'list', 'inspect', 'merge-check', 'merge', 'cleanup', 'recover']) {
    assert.ok(worktrees.includes(command), `worktrees.md senza ${command}`)
  }
  assert.match(worktrees, /lock/)
  assert.match(worktrees, /merge_conflict/)
  assert.match(worktrees, /git push/)
  assert.match(worktrees, /logical-file-locks/)
  assert.match(worktrees, /working tree sporco/)
})

test('A07 · smart-delegation.md integra anti-polling, batch, compact e telemetria', () => {
  const smart = read(join(skillsDir, 'orchestrate', 'references', 'smart-delegation.md'))
  assert.match(smart, /Quattro regole anti-polling obbligatorie/)
  assert.match(smart, /review-loop submit-batch/)
  assert.match(smart, /event-batch/)
  assert.match(smart, /--compact/)
  assert.match(smart, /CXO_COMPACT=1/)
  for (const field of ['waitTurns', 'coordinatorTurns', 'rootTurns', 'workerTurns']) {
    assert.ok(smart.includes(field), `smart-delegation.md senza ${field}`)
  }
})

test('A18 · analytics espone i trigger naturali richiesti nel frontmatter', () => {
  const description = frontmatterDescription(readSkill('orchestrator-analytics'))
  for (const trigger of [
    'quanto ho risparmiato',
    'apri la dashboard',
    'analizza i consumi',
    'confronta modalità Solo OpenAI, Ibrida e Solo Esterni',
    'stato live',
    'a che ticket siamo arrivati',
    'quanti subagenti',
    'HELP H1/H2',
  ]) {
    assert.ok(description.includes(trigger), `description analytics senza «${trigger}»`)
  }
  const canonical = readSkill('orchestrator-analytics')
  assert.match(canonical, /cxo analytics savings/)
  assert.match(canonical, /cxo analytics live/)
  assert.match(canonical, /cxo live/)

  const legacy = readSkill('analytics')
  assert.match(frontmatterDescription(legacy), /alias legacy/i)
  assert.match(legacy, /orchestrator-analytics/)
})

test('A18 · batteria 30 prompt: ≥ 90% globale e 100% sui 10 critici', t => {
  const models = buildModels()
  const prompts = fixture.prompts
  assert.equal(prompts.length, 30, 'la fixture deve contenere 30 prompt')

  const results = prompts.map(entry => {
    const predicted = route(entry.prompt, models).skill
    return { id: entry.id, critical: entry.critical, expected: entry.expectedSkill, predicted }
  })

  const correct = results.filter(row => row.expected === row.predicted)
  const critical = results.filter(row => row.critical)
  const correctCritical = critical.filter(row => row.expected === row.predicted)
  const accuracy = correct.length / results.length

  for (const row of results.filter(entry => entry.expected !== entry.predicted)) {
    t.diagnostic(`routing errato ${row.id}: atteso ${row.expected}, ottenuto ${row.predicted}`)
  }
  t.diagnostic(`routing globale: ${correct.length}/${results.length} (${(accuracy * 100).toFixed(1)}%)`)
  t.diagnostic(`routing critici: ${correctCritical.length}/${critical.length}`)

  assert.equal(critical.length, 10, 'i prompt critici R01–R10 devono essere 10')
  assert.equal(correctCritical.length, critical.length,
    `instradamento critico ${correctCritical.length}/10, serve 100%`)
  assert.ok(accuracy >= 0.9,
    `instradamento globale ${(accuracy * 100).toFixed(1)}% < 90%`)

  const predictedSkills = new Set(results.map(row => row.predicted))
  for (const skill of predictedSkills) {
    assert.ok(SKILLS.includes(skill), `il router ha prodotto una skill inesistente: ${skill}`)
  }
})
