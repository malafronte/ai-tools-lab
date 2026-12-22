import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import {tmpdir} from 'node:os'
import {delimiter, dirname, join, sep} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {
  EXIT_CODES,
  buildSuitePlan,
  runTestSuite,
} from './test-runner.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

function tempDirectory(t, prefix) {
  const dir = fs.mkdtempSync(join(tmpdir(), prefix))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  return dir
}

function copyRunnerFiles(root) {
  fs.mkdirSync(root, {recursive: true})
  for (const file of ['test-runner.mjs', 'ux-resources.mjs']) {
    fs.copyFileSync(join(HERE, file), join(root, file))
  }
  return root
}

function syntheticParentEnvironment(t) {
  const sentinel = tempDirectory(t, 'ux06-int-env-')
  const codexHome = join(sentinel, 'codex-home')
  const temp = join(sentinel, 'temp')
  fs.mkdirSync(codexHome)
  fs.mkdirSync(temp)
  const configPath = join(codexHome, 'config.toml')
  const configContent = 'sentinel = "non modificare"\n'
  fs.writeFileSync(configPath, configContent)
  const env = {
    ...process.env,
    CODEX_HOME: codexHome,
    CODEX_THREAD_ID: 'synthetic-parent',
    TEMP: temp,
    TMP: temp,
    OPENAI_API_KEY: 'synthetic-secret-value',
  }
  delete env.PLAYWRIGHT_BROWSERS_PATH
  return {env, codexHome, configPath, configContent}
}

function runRunnerCli(root, args, env) {
  return spawnSync(process.execPath, [join(root, 'test-runner.mjs'), ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
    windowsHide: true,
  })
}

function setupFakeBrowser(t, runnerRoot, baseEnv) {
  const browserCache = join(runnerRoot, 'browser-cache')
  const browserProfile = tempDirectory(t, 'ux06-int-profile-')
  const fakeBin = join(browserProfile, '.local', 'bin')
  const fakePython = join(browserProfile, '.local', 'share', 'playwright-python', '.venv', 'Scripts', 'python.exe')
  fs.mkdirSync(browserCache, {recursive: true})
  fs.mkdirSync(fakeBin, {recursive: true})
  fs.mkdirSync(dirname(fakePython), {recursive: true})
  fs.writeFileSync(fakePython, 'synthetic Python placeholder\n')
  fs.writeFileSync(
    join(fakeBin, process.platform === 'win32' ? 'playwright-python.cmd' : 'playwright-python'),
    '@echo off\r\n"%USERPROFILE%\\.local\\share\\playwright-python\\.venv\\Scripts\\python.exe" %*\r\n',
  )
  return {
    browserCache,
    browserProfile,
    fullEnv: {
      ...baseEnv,
      USERPROFILE: browserProfile,
      HOME: browserProfile,
      PATH: fakeBin + delimiter + (baseEnv.PATH || ''),
      PLAYWRIGHT_BROWSERS_PATH: browserCache,
    },
    expectedBrowserCommand: process.platform === 'win32'
      ? fakePython
      : join(fakeBin, 'playwright-python'),
  }
}

const PASSING_UNIT = `
import test from 'node:test'
import assert from 'node:assert/strict'
import {statSync} from 'node:fs'
import {basename, dirname, join, relative, sep} from 'node:path'
test('ambiente sintetico del runner', () => {
  const profile = dirname(process.env.CODEX_HOME)
  const outside = relative(process.cwd(), profile)
  assert.ok(outside === '..' || outside.startsWith('..' + sep))
  assert.match(basename(profile), /^cxo-t-/)
  assert.notEqual(profile, process.cwd())
  assert.equal(profile.includes(sep + '.orchestrator' + sep + 'sandbox' + sep), false)
  assert.equal(dirname(process.env.USERPROFILE), profile)
  assert.equal(process.env.TEMP, join(profile, 'temp'))
  assert.equal(process.env.TMP, process.env.TEMP)
  assert.match(process.env.CODEX_THREAD_ID, /^synthetic-test-/)
  assert.notEqual(process.env.CODEX_HOME, process.env.TEMP)
  assert.notEqual(process.env.HOME, process.env.TEMP)
  assert.equal(process.env.OPENAI_API_KEY, undefined)
  assert.equal(process.env.PLAYWRIGHT_BROWSERS_PATH, undefined)
  assert.ok(statSync(process.env.CODEX_HOME).isDirectory())
})
`

test('integrazione reale: CLI unit e integration su distribuzione sintetica', t => {
  const root = copyRunnerFiles(tempDirectory(t, 'ux06-int-cli-'))
  fs.writeFileSync(join(root, 'sample.test.mjs'), PASSING_UNIT)
  fs.writeFileSync(join(root, 'flow.integration.test.mjs'), `
    import test from 'node:test'
    test('integrazione sintetica reale', () => {})
  `)
  const sentinel = syntheticParentEnvironment(t)

  const unit = runRunnerCli(root, ['--suite', 'unit', '--json'], sentinel.env)
  assert.equal(unit.status, EXIT_CODES.passed, unit.stderr)
  const unitReport = JSON.parse(unit.stdout)
  assert.equal(unitReport.status, 'passed')
  assert.equal(unitReport.steps.length, 1)
  assert.equal(unitReport.steps[0].tests.pass, 1)
  assert.equal(unitReport.steps[0].tests.skipped, 0)
  assert.equal(unitReport.isolation.synthetic, true)
  assert.equal(fs.existsSync(join(root, '.orchestrator', 'sandbox')), false)
  assert.equal(fs.readFileSync(sentinel.configPath, 'utf8'), sentinel.configContent)
  assert.deepEqual(fs.readdirSync(sentinel.codexHome), ['config.toml'])

  const integration = runRunnerCli(root, ['--suite', 'integration', '--json'], sentinel.env)
  assert.equal(integration.status, EXIT_CODES.passed, integration.stderr)
  const integrationReport = JSON.parse(integration.stdout)
  assert.equal(integrationReport.status, 'passed')
  assert.equal(integrationReport.steps.length, 1)
  assert.equal(integrationReport.steps[0].tests.pass, 1)
  assert.equal(integrationReport.steps[0].tests.tests, 1)
  assert.equal(fs.existsSync(join(root, '.orchestrator', 'sandbox')), false)
  assert.equal(fs.readFileSync(sentinel.configPath, 'utf8'), sentinel.configContent)
})

test('integrazione reale: full e browser pianificano Python diretto senza cmd', t => {
  const root = copyRunnerFiles(tempDirectory(t, 'ux06-int-full-'))
  fs.writeFileSync(join(root, 'sample.test.mjs'), `
    import test from 'node:test'
    test('unità sintetica', () => {})
  `)
  fs.writeFileSync(join(root, 'flow.integration.test.mjs'), `
    import test from 'node:test'
    test('integrazione sintetica', () => {})
  `)
  fs.writeFileSync(join(root, 'dashboard.playwright.py'), '# synthetic browser entry\n')
  const sentinel = syntheticParentEnvironment(t)
  const {browserCache, browserProfile, fullEnv, expectedBrowserCommand} =
    setupFakeBrowser(t, root, sentinel.env)

  const plan = buildSuitePlan({suite: 'full', root, env: fullEnv})
  assert.deepEqual(plan.steps.map(step => step.name), ['node-unit', 'node-integration', 'browser'])
  assert.equal(plan.steps[2].command.toLowerCase(), expectedBrowserCommand.toLowerCase())
  assert.equal(plan.steps[2].shell, false)
  assert.ok(plan.steps[2].args[0].endsWith('dashboard.playwright.py'))
  assert.equal(plan.steps[2].envExtra.PLAYWRIGHT_BROWSERS_PATH, browserCache)
  assert.equal(plan.steps[2].envExtra.PLAYWRIGHT_SKIP_BROWSER_GC, '1')

  const calls = []
  let coordinationPresent = false
  const fakeSpawn = (command, args, options) => {
    calls.push({command, args, options})
    coordinationPresent = fs.existsSync(join(root, '.orchestrator', 'sandbox'))
    if (args.includes('--test')) {
      return {status: 0, stdout: '# tests 1\n# pass 1\n# fail 0\n# skipped 0\n', stderr: ''}
    }
    return {status: 0, stdout: '', stderr: ''}
  }
  const report = runTestSuite({suite: 'full', root, env: fullEnv, spawn: fakeSpawn})
  assert.equal(report.status, 'passed')
  assert.equal(report.exitCode, EXIT_CODES.passed)
  assert.equal(calls.length, 3)
  const browserCall = calls.find(call => call.args.some(arg => arg.includes('dashboard.playwright.py')))
  assert.equal(browserCall.command.toLowerCase(), expectedBrowserCommand.toLowerCase())
  assert.equal(browserCall.options.shell, false)
  assert.equal(browserCall.options.env.PLAYWRIGHT_BROWSERS_PATH, browserCache)
  assert.equal(browserCall.options.env.PLAYWRIGHT_SKIP_BROWSER_GC, '1')
  assert.notEqual(browserCall.options.env.USERPROFILE, browserProfile)
  const tempBase = fs.realpathSync(tmpdir())
  const childProfile = dirname(browserCall.options.env.CODEX_HOME)
  assert.ok(childProfile.toLowerCase().startsWith((tempBase + sep).toLowerCase()))
  assert.equal(childProfile.toLowerCase().startsWith(root.toLowerCase()), false)
  assert.equal(dirname(browserCall.options.env.USERPROFILE), childProfile)
  assert.equal(browserCall.options.env.CODEX_HOME.includes(`${sep}.orchestrator${sep}sandbox${sep}`), false)
  assert.equal(coordinationPresent, true)
  assert.equal(fs.existsSync(childProfile), false)
  const nodeCalls = calls.filter(call => call.args.includes('--test'))
  assert.equal(nodeCalls.length, 2)
  assert.ok(nodeCalls.every(call => call.options.env.PLAYWRIGHT_BROWSERS_PATH === undefined))
  assert.ok(nodeCalls.every(call => call.options.env.CODEX_HOME === browserCall.options.env.CODEX_HOME))
  assert.equal(fs.existsSync(join(root, '.orchestrator', 'sandbox')), false)
  assert.equal(fs.readFileSync(sentinel.configPath, 'utf8'), sentinel.configContent)

  const browser = runTestSuite({suite: 'browser', root, env: fullEnv, spawn: fakeSpawn})
  assert.equal(browser.status, 'passed')
  assert.deepEqual(browser.steps.map(step => step.name), ['browser'])
  assert.equal(fs.existsSync(join(root, '.orchestrator', 'sandbox')), false)
})
