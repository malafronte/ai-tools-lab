// Pure conversational state machine for the guided setup skill.
//
// The machine holds only the minimal choices needed to resume a dialog. It
// never reads or writes files, never calls a provider and never grants consent.

export const SETUP_GUIDE_SCHEMA_VERSION = 1
export const SETUP_GUIDE_STEPS = Object.freeze([
  'entry', 'scope', 'routing', 'preset', 'modify', 'restore', 'confirm',
  'done', 'cancelled',
])
export const SETUP_GUIDE_BRIEF_SCREEN_LIMIT = 5

const STEP_FIELDS = new Set([
  'schemaVersion', 'step', 'answers', 'history', 'decisions', 'completed',
  'cancelled', 'previousStep', 'backtracked', 'simulationOnly',
])
const ANSWER_FIELDS = new Set(['action', 'scope', 'routing', 'preset', 'modify', 'target'])
const ACTIONS = new Set(['verify', 'configure', 'modify', 'export', 'restore'])
const SCOPES = new Set(['global', 'project'])
const ROUTINGS = new Set(['openai-only', 'hybrid', 'external-only'])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function copy(value) {
  return structuredClone(value)
}

function normalizeAnswers(value = {}) {
  if (!isPlainObject(value)) fail('GUIDE_INVALID_FIELD', 'Risposte della guida non valide')
  for (const key of Object.keys(value)) {
    if (!ANSWER_FIELDS.has(key)) fail('GUIDE_UNKNOWN_FIELD', `Campo guida sconosciuto: ${key}`)
  }
  const answers = {}
  if (value.action !== undefined) {
    if (!ACTIONS.has(value.action)) fail('GUIDE_INVALID_FIELD', 'Azione guida non valida')
    answers.action = value.action
    if (value.action === 'verify') answers.action = 'verify'
  }
  if (value.scope !== undefined) {
    if (!SCOPES.has(value.scope)) fail('GUIDE_INVALID_FIELD', 'Ambito guida non valido')
    answers.scope = value.scope
  }
  if (value.routing !== undefined) {
    if (!ROUTINGS.has(value.routing)) fail('GUIDE_INVALID_FIELD', 'Modalità guida non valida')
    answers.routing = value.routing
  }
  for (const key of ['preset', 'modify', 'target']) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== 'string' || value[key].length > 128) {
        fail('GUIDE_INVALID_FIELD', `Valore guida non valido: ${key}`)
      }
      answers[key] = value[key]
    }
  }
  return answers
}

function normalizeState(value) {
  if (!isPlainObject(value)) fail('GUIDE_INVALID_STATE', 'Stato guida non valido')
  for (const key of Object.keys(value)) {
    if (!STEP_FIELDS.has(key)) fail('GUIDE_UNKNOWN_FIELD', `Campo stato guida sconosciuto: ${key}`)
  }
  if (value.schemaVersion !== SETUP_GUIDE_SCHEMA_VERSION) {
    fail('GUIDE_UNSUPPORTED_SCHEMA', 'Versione dello stato guida non supportata')
  }
  if (!SETUP_GUIDE_STEPS.includes(value.step)) fail('GUIDE_INVALID_STATE', 'Passo guida non valido')
  if (!Array.isArray(value.history) || value.history.length > 32) {
    fail('GUIDE_INVALID_STATE', 'Cronologia guida non valida')
  }
  const history = value.history.map(item => {
    if (!isPlainObject(item) || !SETUP_GUIDE_STEPS.includes(item.step)) {
      fail('GUIDE_INVALID_STATE', 'Voce cronologia guida non valida')
    }
    return { step: item.step, answers: normalizeAnswers(item.answers ?? {}) }
  })
  if (!Number.isSafeInteger(value.decisions) || value.decisions < 0) {
    fail('GUIDE_INVALID_STATE', 'Contatore decisioni guida non valido')
  }
  if (typeof value.completed !== 'boolean' || typeof value.cancelled !== 'boolean') {
    fail('GUIDE_INVALID_STATE', 'Stato finale guida non valido')
  }
  if (value.previousStep !== null && value.previousStep !== undefined
      && !SETUP_GUIDE_STEPS.includes(value.previousStep)) {
    fail('GUIDE_INVALID_STATE', 'Passo precedente guida non valido')
  }
  return {
    schemaVersion: SETUP_GUIDE_SCHEMA_VERSION,
    step: value.step,
    answers: normalizeAnswers(value.answers ?? {}),
    history,
    decisions: value.decisions,
    completed: value.completed,
    cancelled: value.cancelled,
    previousStep: value.previousStep ?? null,
    backtracked: Number.isSafeInteger(value.backtracked) && value.backtracked >= 0
      ? value.backtracked : 0,
    simulationOnly: value.simulationOnly === true,
  }
}

export function createGuideState(options = {}) {
  if (!isPlainObject(options)) fail('GUIDE_INVALID_FIELD', 'Opzioni guida non valide')
  for (const key of Object.keys(options)) {
    if (!['resume', 'answers'].includes(key)) {
      fail('GUIDE_UNKNOWN_FIELD', `Opzione guida sconosciuta: ${key}`)
    }
  }
  if (options.resume !== undefined && options.resume !== null) {
    return normalizeState(options.resume)
  }
  const answers = normalizeAnswers(options.answers ?? {})
  let step = 'entry'
  if (answers.action === 'configure' || answers.action === 'modify' || answers.action === 'restore') {
    step = answers.scope
      ? (answers.action === 'configure'
        ? (answers.routing ? (answers.preset ? 'confirm' : 'preset') : 'routing')
        : answers.action === 'modify'
          ? (answers.modify ? 'confirm' : 'modify')
          : (answers.target ? 'confirm' : 'restore'))
      : 'scope'
  }
  return {
    schemaVersion: SETUP_GUIDE_SCHEMA_VERSION,
    step,
    answers,
    history: [],
    decisions: 0,
    completed: false,
    cancelled: false,
    previousStep: null,
    backtracked: 0,
    simulationOnly: false,
  }
}

function choice(value, label, description = '') {
  return { value, label, description }
}

function presetChoices(state, context) {
  const presets = Array.isArray(context.presets) ? context.presets : []
  const routing = state.answers.routing ?? null
  const filtered = presets.filter(preset => {
    if (!isPlainObject(preset) || typeof preset.name !== 'string') return false
    if (routing === 'openai-only') return preset.mode === 'openai-only'
    if (routing === 'hybrid' || routing === 'external-only') return preset.mode === routing
    return true
  })
  const compatible = filtered.filter(preset => preset.compatible !== false)
  const choices = compatible.map(preset => choice(
    preset.name,
    preset.name,
    preset.description || (preset.supervisor
      ? `Supervisore ${preset.supervisor.model} ${preset.supervisor.effort}.`
      : 'Preset compatibile.')
  ))
  if (!choices.length) {
    choices.push(choice('simulate',
      'Prova in simulazione',
      'Nessun preset utilizzabile con le capacità correnti: si può comunque vedere il piano senza applicare nulla.'))
  }
  return {
    choices,
    unavailable: filtered.filter(preset => preset.compatible === false)
      .map(preset => ({
        name: preset.name,
        reasons: Array.isArray(preset.reasons) ? [...preset.reasons] : [],
      })),
  }
}

function nextAfterScope(state) {
  const { action, routing, preset, target } = state.answers
  if (action === 'configure') {
    if (!routing) return 'routing'
    if (!preset) return 'preset'
    return 'confirm'
  }
  if (action === 'modify') return 'modify'
  if (action === 'restore') return target ? 'confirm' : 'restore'
  return 'done'
}

function nextAfterRouting(state) {
  return state.answers.preset ? 'confirm' : 'preset'
}

export function guideView(value, context = {}) {
  const state = normalizeState(value)
  const options = context && typeof context === 'object' ? context : {}
  let prompt
  let choices = []
  let canSkip = false
  let explanation = null
  let detail = null
  if (state.step === 'entry') {
    prompt = 'Come vuoi usare Codex Orchestrator?'
    choices = [
      choice('verify', 'Verifica soltanto', 'Legge lo stato corrente senza scrivere file.'),
      choice('configure', 'Configura', 'Sceglie ambito, modalità e preset con una decisione per volta.'),
      choice('modify', 'Modifica una scelta', 'Cambia un campo mantenendo le altre preferenze.'),
      choice('export', 'Crea preset riutilizzabile', 'Esporta solo configurazione portabile, senza consensi né dati locali.'),
      choice('restore', 'Ripristina', 'Mostra l’effetto di un backup o del ritorno al globale.'),
    ]
  } else if (state.step === 'scope') {
    prompt = 'Dove vuoi applicare la configurazione?'
    choices = [
      choice('global', 'Globale', 'Valida per tutti i progetti che non hanno override locali.'),
      choice('project', 'Questo progetto', 'Salva solo in .orchestrator/config.json del progetto corrente.'),
    ]
    canSkip = false
  } else if (state.step === 'routing') {
    prompt = 'Come devono lavorare i modelli?'
    choices = [
      choice('openai-only', 'Solo OpenAI', 'Nessun provider esterno e nessuna domanda su Router o credenziali esterne.'),
      choice('hybrid', 'Ibrido', 'OpenAI coordina e può delegare a provider esterni autorizzati.'),
      choice('external-only', 'Solo esterni', 'Anche la chat usa un supervisore esterno, con consenso separato.'),
    ]
  } else if (state.step === 'preset') {
    prompt = 'Quale preset vuoi usare?'
    const presetData = presetChoices(state, options)
    choices = presetData.choices
    detail = {
      routing: state.answers.routing ?? null,
      unavailable: presetData.unavailable,
      customAllowed: options.allowCustom === true,
    }
    canSkip = options.currentSetup !== undefined || options.allowCustom === true
    if (canSkip && !choices.some(item => item.value === 'custom')) {
      choices.push(choice('custom', 'Personalizza la configurazione corrente',
        'Mantiene le altre proprietà e prepara solo le modifiche indicate.'))
    }
    if (state.answers.routing === 'openai-only') {
      detail.note = 'Percorso Solo OpenAI: non vengono chieste alternative esterne, Router o selettori.'
    }
  } else if (state.step === 'modify') {
    prompt = 'Quale gruppo di impostazioni vuoi rivedere?'
    choices = [
      choice('preset', 'Preset e rotte', 'Supervisore, worker, revisore e provider.'),
      choice('levels', 'Livelli L0–L7', 'Modifica una riga, un intervallo o tutti i livelli.'),
      choice('automation', 'Automazione Smart', 'Attivazione, parallelismo, worker, ondate e rapporto.'),
      choice('review', 'Recuperi e review', 'Limiti del run, tentativi e budget della campagna.'),
      choice('permissions', 'Permessi e statistiche', 'Preferenze di test, telemetria e conservazione.'),
    ]
    canSkip = true
  } else if (state.step === 'restore') {
    prompt = 'Cosa vuoi ripristinare?'
    choices = [
      choice('latest', 'Ultimo backup di questo ambito', 'Mostra diff e simulazioni prima di confermare.'),
      choice('inherited', 'Eredità globale', 'Disponibile per il progetto; le revoche restano attive.'),
    ]
  } else if (state.step === 'confirm') {
    prompt = 'Confermi questa anteprima?'
    const preview = isPlainObject(options.preview) ? options.preview : null
    const applicable = preview ? preview.applicable !== false : true
    const fingerprint = preview?.fingerprint ?? null
    detail = {
      fingerprint,
      applicable,
      diff: Array.isArray(preview?.diff) ? preview.diff : [],
      simulations: Array.isArray(preview?.simulations) ? preview.simulations : [],
      revocations: Array.isArray(preview?.revocations) ? preview.revocations : [],
      authorizationRequirements: Array.isArray(preview?.authorizationRequirements)
        ? preview.authorizationRequirements : [],
    }
    choices = applicable
      ? [choice('apply', 'Applica il diff corrente', fingerprint
        ? `Impronta: ${fingerprint.slice(0, 12)}…`
        : 'Serve un’anteprima con impronta.')]
      : []
    choices.push(choice('simulate', 'Solo simulazione',
      'Non scrive configurazioni, non concede consensi e non avvia worker.'))
  } else if (state.step === 'done') {
    prompt = state.simulationOnly ? 'Simulazione completata.' : 'Operazione completata.'
    detail = {
      fingerprint: options.preview?.fingerprint ?? null,
      simulationOnly: state.simulationOnly,
      answers: copy(state.answers),
    }
  } else if (state.step === 'cancelled') {
    prompt = 'Guida annullata. Le scelte già indicate restano solo in memoria per riprendere.'
    detail = { canResume: Boolean(state.previousStep), previousStep: state.previousStep }
  }
  if (typeof options.explanation === 'string' && options.explanation.trim()) {
    explanation = options.explanation.trim()
  }
  const canBack = state.history.length > 0
  const canCancel = !['done', 'cancelled'].includes(state.step)
  const canExplain = !['done', 'cancelled'].includes(state.step)
  if (state.step === 'cancelled') {
    choices = [choice('resume', 'Riprendi', 'Torna alla decisione interrotta senza ripetere i valori già indicati.')]
  }
  const numbered = choices.map((item, index) => `${index + 1}. ${item.label}${item.description ? ` — ${item.description}` : ''}`)
  const hint = [
    state.step === 'cancelled' ? 'Scrivi «riprendi» per continuare.' : null,
    canBack ? 'Scrivi «indietro» per tornare alla decisione precedente.' : null,
    canSkip ? 'Scrivi «salta» per lasciare invariata questa opzione facoltativa.' : null,
    canExplain ? 'Scrivi «spiega» per un chiarimento.' : null,
    canCancel ? 'Scrivi «annulla» per interrompere senza applicare.' : null,
  ].filter(Boolean)
  const text = [prompt, ...numbered, ...hint].join('\n')
  return {
    schemaVersion: SETUP_GUIDE_SCHEMA_VERSION,
    step: state.step,
    prompt,
    choices,
    text,
    canBack,
    canSkip,
    canExplain,
    canCancel,
    decisions: state.decisions,
    detail,
    explanation,
  }
}

function snapshot(state) {
  return { step: state.step, answers: copy(state.answers) }
}

function validateAction(action) {
  if (!isPlainObject(action)) fail('GUIDE_INVALID_FIELD', 'Azione guida non valida')
  for (const key of Object.keys(action)) {
    if (!['type', 'value', 'explanation'].includes(key)) {
      fail('GUIDE_UNKNOWN_FIELD', `Campo azione guida sconosciuto: ${key}`)
    }
  }
  if (!['choose', 'back', 'skip', 'explain', 'cancel', 'resume'].includes(action.type)) {
    fail('GUIDE_INVALID_ACTION', 'Azione guida sconosciuta')
  }
  if (action.explanation !== undefined && typeof action.explanation !== 'string') {
    fail('GUIDE_INVALID_FIELD', 'Spiegazione guida non valida')
  }
}

export function reduceGuide(value, action, context = {}) {
  const state = normalizeState(value)
  validateAction(action)
  if (action.type === 'explain') {
    return {
      state,
      view: guideView(state, { ...context, explanation: action.explanation }),
    }
  }
  if (action.type === 'cancel') {
    if (['done', 'cancelled'].includes(state.step)) {
      return { state, view: guideView(state, context) }
    }
    const next = {
      ...copy(state),
      previousStep: state.step,
      step: 'cancelled',
      cancelled: true,
    }
    return { state: next, view: guideView(next, context) }
  }
  if (action.type === 'resume') {
    if (!state.cancelled || !state.previousStep) {
      return { state, view: guideView(state, context) }
    }
    const next = {
      ...copy(state),
      step: state.previousStep,
      previousStep: null,
      cancelled: false,
    }
    return { state: next, view: guideView(next, context) }
  }
  if (action.type === 'back') {
    if (!state.history.length) return { state, view: guideView(state, context) }
    const history = copy(state.history)
    const previous = history.pop()
    const next = {
      ...copy(state),
      step: previous.step,
      answers: previous.answers,
      history,
      backtracked: state.backtracked + 1,
      completed: false,
      cancelled: false,
      previousStep: null,
    }
    return { state: next, view: guideView(next, context) }
  }
  const view = guideView(state, context)
  if (action.type === 'skip') {
    if (!view.canSkip) {
      fail('GUIDE_SKIP_NOT_ALLOWED', 'Questa decisione non è facoltativa')
    }
  } else if (!view.choices.some(item => item.value === action.value)) {
    fail('GUIDE_INVALID_CHOICE', 'Scelta non disponibile nella schermata corrente')
  }
  const next = copy(state)
  next.history.push(snapshot(state))
  if (next.history.length > 32) next.history.shift()
  next.decisions += 1
  next.cancelled = false
  next.previousStep = null
  if (action.type === 'skip') {
    if (next.step === 'scope') {
      next.answers.scope = next.answers.scope ?? (next.answers.action === 'configure' ? 'project' : 'project')
      next.step = nextAfterScope(next)
    } else if (next.step === 'preset') {
      next.answers.preset = next.answers.preset ?? 'custom'
      next.step = 'confirm'
    } else if (next.step === 'modify') {
      next.answers.modify = next.answers.modify ?? 'none'
      next.step = 'confirm'
    } else {
      fail('GUIDE_SKIP_NOT_ALLOWED', 'Questa decisione non è facoltativa')
    }
    return { state: next, view: guideView(next, context) }
  }
  const chosen = action.value
  if (next.step === 'entry') {
    next.answers.action = chosen
    if (chosen === 'verify' || chosen === 'export') {
      next.step = 'done'
      next.completed = true
      next.simulationOnly = chosen === 'verify'
    } else {
      next.step = 'scope'
    }
  } else if (next.step === 'scope') {
    next.answers.scope = chosen
    next.step = nextAfterScope(next)
  } else if (next.step === 'routing') {
    next.answers.routing = chosen
    next.step = nextAfterRouting(next)
  } else if (next.step === 'preset') {
    next.answers.preset = chosen
    if (chosen === 'simulate') {
      next.step = 'done'
      next.completed = true
      next.simulationOnly = true
    } else {
      next.step = 'confirm'
    }
  } else if (next.step === 'modify') {
    next.answers.modify = chosen
    next.step = 'confirm'
  } else if (next.step === 'restore') {
    next.answers.target = chosen
    next.step = 'confirm'
  } else if (next.step === 'confirm') {
    if (chosen === 'apply') {
      const preview = isPlainObject(context.preview) ? context.preview : null
      if (preview && (preview.applicable === false
          || typeof preview.fingerprint !== 'string' || !preview.fingerprint)) {
        fail('GUIDE_PREVIEW_REQUIRED', 'Serve un’anteprima applicabile con impronta corrente')
      }
      next.step = 'done'
      next.completed = true
      next.simulationOnly = false
    } else if (chosen === 'simulate') {
      next.step = 'done'
      next.completed = true
      next.simulationOnly = true
    }
  } else if (next.step === 'cancelled' && chosen === 'resume') {
    next.step = next.previousStep ?? 'entry'
    next.cancelled = false
    next.previousStep = null
  }
  return { state: next, view: guideView(next, context) }
}

export function guideIsBrief(state) {
  const normalized = normalizeState(state)
  return normalized.decisions <= SETUP_GUIDE_BRIEF_SCREEN_LIMIT
}
