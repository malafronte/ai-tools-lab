// Mapping bidirezionale fra etichette e numeri per rischio, complessità e
// incertezza. Le etichette sono case-insensitive e accettano alias italiani
// e inglesi; i numeri storici della 2.14.0 restano validi. Il modulo è puro:
// nessun accesso al catalogo, alla policy o alla persistenza.

const DOMAINS = {
  risk: {
    noun: 'rischio',
    labels: ['public', 'private', 'sensitive'],
    aliases: {
      public: 0, pubblico: 0,
      private: 1, privato: 1, internal: 1, interno: 1,
      sensitive: 2, sensibile: 2, riservato: 2,
    },
  },
  complexity: {
    noun: 'complessità',
    labels: ['trivial', 'simple', 'moderate', 'complex'],
    aliases: {
      trivial: 0, banale: 0,
      simple: 1, semplice: 1,
      moderate: 2, moderata: 2, media: 2,
      complex: 3, complessa: 3,
    },
  },
  uncertainty: {
    noun: 'incertezza',
    labels: ['low', 'medium', 'high'],
    aliases: {
      low: 0, bassa: 0,
      medium: 1, media: 1,
      high: 2, alta: 2,
    },
  },
}

function fail(message) {
  throw new Error(message)
}

function domainOf(domain) {
  const spec = DOMAINS[domain]
  if (spec === undefined) {
    fail(`Dominio delle etichette non riconosciuto: «${String(domain)}»`)
  }
  return spec
}

function legend(spec) {
  return spec.labels.map((label, index) => `${index}=${label}`).join(', ')
}

// Converte un'etichetta o un numero legacy nel valore numerico del dominio.
// Una stringa numerica viene accettata per retrocompatibilità; un valore
// fuori intervallo o sconosciuto fallisce con un messaggio esplicito.
export function normalizeLabelValue(domain, value) {
  const spec = domainOf(domain)
  const maximum = spec.labels.length - 1
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      fail(`Valore di ${spec.noun} non intero: «${value}»`)
    }
    if (value < 0 || value > maximum) {
      fail(`Valore di ${spec.noun} fuori intervallo: «${value}». Usare ${legend(spec)}`)
    }
    return value
  }
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase()
    if (Object.hasOwn(spec.aliases, text)) return spec.aliases[text]
    if (/^\d+$/.test(text)) {
      const number = Number(text)
      if (number <= maximum) return number
    }
    fail(`Valore di ${spec.noun} non riconosciuto: «${value}». Usare ${legend(spec)}`)
  }
  fail(`Valore di ${spec.noun} non riconosciuto: «${String(value)}»`)
}

function formatLabelValue(domain, value) {
  const spec = domainOf(domain)
  return spec.labels[normalizeLabelValue(domain, value)]
}

export function parseRisk(value) {
  return normalizeLabelValue('risk', value)
}
export function formatRisk(value) {
  return formatLabelValue('risk', value)
}
export function parseComplexity(value) {
  return normalizeLabelValue('complexity', value)
}
export function formatComplexity(value) {
  return formatLabelValue('complexity', value)
}
export function parseUncertainty(value) {
  return normalizeLabelValue('uncertainty', value)
}
export function formatUncertainty(value) {
  return formatLabelValue('uncertainty', value)
}

// Etichetta canonica con il numero fra parentesi: «private (1)». In forma
// compatta restituisce solo l'etichetta canonica.
export function formatLabelPair(domain, value, { compact = false } = {}) {
  const number = normalizeLabelValue(domain, value)
  const label = formatLabelValue(domain, number)
  return compact ? label : `${label} (${number})`
}
