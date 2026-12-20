import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  generateSeedSet,
  generateSequence,
  minimizeFailingCase
} from './oracle.mjs'

const KNOWN_SEEDS = [7, 42, 2026]

function parseArguments(argv) {
  const parsed = { seed: 7, count: 100, summary: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--summary') {
      parsed.summary = true
      continue
    }
    if (argument === '--seed') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('missing value for --seed')
      parsed.seed = value === 'all' ? 'all' : Number(value)
      index += 1
      continue
    }
    if (argument === '--count') {
      const value = Number(argv[index + 1])
      if (!Number.isSafeInteger(value) || value < 100) {
        throw new Error('--count must be an integer of at least 100')
      }
      parsed.count = value
      index += 1
      continue
    }
    throw new Error(`unknown option: ${argument}`)
  }
  if (parsed.seed !== 'all' && (!Number.isSafeInteger(parsed.seed) || parsed.seed < 0)) {
    throw new Error('--seed must be a non-negative integer or all')
  }
  return parsed
}

export function buildFailureArtifact(error, parsed = {}) {
  const seed = error?.seed ?? parsed?.seed ?? null
  let index = Number.isSafeInteger(error?.index) ? error.index : null
  let minimalCase = null
  let minimizationError = null
  if (error?.input && typeof error?.fails === 'function' && index !== null) {
    try {
      const minimized = minimizeFailingCase(seed, index, error.input, error.fails)
      index = minimized.index
      minimalCase = minimized.minimalCase
    } catch (failure) {
      minimizationError = failure instanceof Error ? failure.message : 'minimization failed'
    }
  }
  return {
    mode: 'failure-artifact',
    login: false,
    network: false,
    outputPaths: 'relative-only',
    seed,
    index,
    minimalCase,
    property: error?.property ?? null,
    ...(minimizationError === null ? {} : { minimizationError }),
    message: error instanceof Error ? error.message : 'generation failed',
    failurePolicy: 'preserve seed and index, then minimize the failing case without unrelated events'
  }
}

function main() {
  let parsed
  try {
    parsed = parseArguments(process.argv.slice(2))
    if (parsed.summary) {
      const seeds = parsed.seed === 'all' ? KNOWN_SEEDS : [parsed.seed]
      const summaries = seeds.map(seed => generateSeedSet(seed, parsed.count).summary)
      process.stdout.write(`${JSON.stringify({
        mode: 'summary',
        login: false,
        network: false,
        outputPaths: 'relative-only',
        summaries
      })}\n`)
      return
    }
    if (parsed.seed === 'all') throw new Error('--seed all requires --summary')
    const sequence = generateSequence(parsed.seed, 0)
    process.stdout.write(`${JSON.stringify({
      mode: 'sequence',
      login: false,
      network: false,
      outputPaths: 'relative-only',
      sequence
    })}\n`)
  } catch (error) {
    process.stdout.write(`${JSON.stringify(buildFailureArtifact(error, parsed))}\n`)
    process.exitCode = 1
  }
}

const invokedDirectly = process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (invokedDirectly) main()
