// Offline zero-network integration tests for bundled dist/scripts/action.mjs
// and dist/bin/install-action.mjs: verifies zero outbound network requests and
// zero lazy cue downloads on both valid and malformed inputs, strict event /
// repository JSON validation, foreign input rejection, and the dedicated
// verify-dist CLI subcommand.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { CONFIG, DIST, ICON, PROJECT, README, SOURCE, SOURCE_ID, scratch } from './fake.mjs'

const ACTION = fileURLToPath(new URL('../dist/scripts/action.mjs', import.meta.url))
const BIN = fileURLToPath(new URL('../dist/bin/install-action.mjs', import.meta.url))

// Preload hook that hard-fails the subprocess if ANY outbound network call
// (fetch, http, https, net, tls) or cue subprocess is attempted.
const GUARD_DIR = scratch('net-guard-')
const GUARD_FILE = join(GUARD_DIR, 'block-network.mjs')
writeFileSync(
  GUARD_FILE,
  `
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'

const fail = (kind) => (...args) => {
  throw new Error(\`NETWORK_BLOCKED: \${kind}(\${String(args[0])})\`)
}
globalThis.fetch = fail('fetch')
http.request = fail('http.request')
http.get = fail('http.get')
https.request = fail('https.request')
https.get = fail('https.get')
net.connect = fail('net.connect')
net.createConnection = fail('net.createConnection')
tls.connect = fail('tls.connect')
`,
)
const GUARD_URL = pathToFileURL(GUARD_FILE).href

// Minimal PATH directory with NO cue binary (only node's dir if it has no cue,
// otherwise a clean temp bin dir).
const EMPTY_BIN = scratch('empty-bin-')

function offlineEnv(extra = {}) {
  const runnerTemp = scratch('runner-temp-')
  const home = scratch('home-')
  const out = join(runnerTemp, 'output')
  const summary = join(runnerTemp, 'summary')
  writeFileSync(out, '')
  writeFileSync(summary, '')
  return {
    env: {
      PATH: EMPTY_BIN,
      HOME: home,
      XDG_CACHE_HOME: join(home, 'cache'),
      RUNNER_TEMP: runnerTemp,
      HTTP_PROXY: 'http://127.0.0.1:1',
      HTTPS_PROXY: 'http://127.0.0.1:1',
      ALL_PROXY: 'http://127.0.0.1:1',
      GITHUB_OUTPUT: out,
      GITHUB_STEP_SUMMARY: summary,
      ...extra,
    },
    runnerTemp,
    home,
    out,
    summary,
  }
}

function runBundledAction(inputs, extraEnv = {}) {
  const { env, runnerTemp, home, out, summary } = offlineEnv({
    ...Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])),
    ...extraEnv,
  })
  const r = spawnSync(process.execPath, ['--import', GUARD_URL, ACTION], { env, encoding: 'utf8' })
  // Assert zero lazy cue downloads in RUNNER_TEMP or cache
  const tempEntries = readdirSync(runnerTemp).filter((f) => f !== 'output' && f !== 'summary')
  assert.deepEqual(tempEntries, [], `unexpected files in RUNNER_TEMP: ${tempEntries.join(', ')}`)
  assert.deepEqual(readdirSync(home), [], `unexpected files in HOME/cache: ${readdirSync(home).join(', ')}`)
  assert.doesNotMatch(r.stdout + r.stderr, /NETWORK_BLOCKED/, `unexpected network attempt:\n${r.stdout}\n${r.stderr}`)
  const outputs = Object.fromEntries(
    readFileSync(out, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  )
  return { ...r, outputs, summary: readFileSync(summary, 'utf8') }
}

function runBundledBin(args, { extraEnv = {}, input } = {}) {
  const { env, runnerTemp, home } = offlineEnv(extraEnv)
  const r = spawnSync(process.execPath, ['--import', GUARD_URL, BIN, ...args], { env, input, encoding: 'utf8' })
  const tempEntries = readdirSync(runnerTemp).filter((f) => f !== 'output' && f !== 'summary')
  assert.deepEqual(tempEntries, [], `unexpected files in RUNNER_TEMP: ${tempEntries.join(', ')}`)
  assert.deepEqual(readdirSync(home), [], `unexpected files in HOME/cache: ${readdirSync(home).join(', ')}`)
  assert.doesNotMatch(r.stdout + r.stderr, /NETWORK_BLOCKED/, `unexpected network attempt:\n${r.stdout}\n${r.stderr}`)
  return r
}

function makeWorkspace(config = CONFIG) {
  const wc = scratch('wc-')
  mkdirSync(join(wc, 'docs/public'), { recursive: true })
  writeFileSync(join(wc, 'README.md'), README)
  writeFileSync(join(wc, 'docs/public/icon.svg'), ICON)
  writeFileSync(join(wc, '.goreleaser.yml'), config)
  return wc
}

const VALID_REPO = {
  id: SOURCE_ID,
  full_name: SOURCE,
  description: '👋 Says hello from the command line',
  homepage: 'https://hello.octolab.org/',
  topics: ['cli', 'kind--cli', 'theme--dev-workflow'],
  license: { spdx_id: 'MIT' },
  is_template: false,
  archived: false,
  fork: false,
}

test('bundled action check passes completely offline with event-file and ignores github-token', () => {
  const wc = makeWorkspace()
  const eventPath = join(scratch('event-'), 'event.json')
  writeFileSync(eventPath, JSON.stringify({ repository: VALID_REPO }))

  const r = runBundledAction(
    {
      command: 'check',
      'event-file': eventPath,
      ids: 'hello',
      'version-command': 'hello --version',
      'github-token': 'ghs_should_be_ignored',
      'dry-run': 'false',
    },
    {
      GITHUB_WORKSPACE: wc,
      GITHUB_REPOSITORY: SOURCE,
      GITHUB_REPOSITORY_ID: String(SOURCE_ID),
    },
  )
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual(r.outputs, {
    decision: 'pass',
    changed: 'false',
    name: 'hello',
    'script-path': 'catalog/hello/install.sh',
  })
  assert.match(r.stdout, /preview of hello, as the catalog would get it without the release:/)
  assert.match(r.stdout, /"version_command": "hello --version"/)
})

test('bundled action check passes offline with repository-file and refuses identity mismatch', () => {
  const wc = makeWorkspace()
  const repoPath = join(scratch('repo-'), 'repo.json')
  writeFileSync(repoPath, JSON.stringify(VALID_REPO))

  const ok = runBundledAction(
    { command: 'check', 'repository-file': repoPath, ids: 'hello' },
    { GITHUB_WORKSPACE: wc, GITHUB_REPOSITORY: SOURCE, GITHUB_REPOSITORY_ID: String(SOURCE_ID) },
  )
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)

  const wrongName = runBundledAction(
    { command: 'check', 'repository-file': repoPath, ids: 'hello' },
    { GITHUB_WORKSPACE: wc, GITHUB_REPOSITORY: 'octomation/other', GITHUB_REPOSITORY_ID: String(SOURCE_ID) },
  )
  assert.equal(wrongName.status, 1)
  assert.equal(wrongName.outputs.decision, 'refuse')
  assert.match(wrongName.stdout, /octomation\/hello does not match repository octomation\/other/)

  const wrongId = runBundledAction(
    { command: 'check', 'repository-file': repoPath, ids: 'hello' },
    { GITHUB_WORKSPACE: wc, GITHUB_REPOSITORY: SOURCE, GITHUB_REPOSITORY_ID: '999' },
  )
  assert.equal(wrongId.status, 1)
  assert.equal(wrongId.outputs.decision, 'refuse')
  assert.match(wrongId.stdout, new RegExp(`octomation/hello has id ${SOURCE_ID}, but the workflow runs in repository 999`))
})

test('bundled action check has no implicit fallback to GITHUB_EVENT_PATH and validates event/repo JSON strictly offline', () => {
  const wc = makeWorkspace()
  const eventPath = join(scratch('event-'), 'event.json')
  writeFileSync(eventPath, JSON.stringify({ repository: VALID_REPO }))
  const repoPath = join(scratch('repo-'), 'repo.json')
  writeFileSync(repoPath, JSON.stringify(VALID_REPO))

  // Neither event-file nor repository-file even when GITHUB_EVENT_PATH is set -> exit 2
  let r = runBundledAction({ command: 'check', ids: 'hello' }, { GITHUB_WORKSPACE: wc, GITHUB_EVENT_PATH: eventPath })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /one of event-file or repository-file is required/)

  // Both event-file and repository-file -> exit 2
  r = runBundledAction({ command: 'check', 'event-file': eventPath, 'repository-file': repoPath, ids: 'hello' }, { GITHUB_WORKSPACE: wc })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /event-file and repository-file exclude each other/)

  // Schedule event (missing .repository) -> exit 2
  const schedPath = join(scratch('event-'), 'schedule.json')
  writeFileSync(schedPath, JSON.stringify({ schedule: '0 7 1 * *' }))
  r = runBundledAction({ command: 'check', 'event-file': schedPath, ids: 'hello' }, { GITHUB_WORKSPACE: wc })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /event payload has no repository object/)

  // Malformed JSON -> exit 2
  const badJson = join(scratch('event-'), 'bad.json')
  writeFileSync(badJson, '{not json')
  r = runBundledAction({ command: 'check', 'repository-file': badJson, ids: 'hello' }, { GITHUB_WORKSPACE: wc })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /not valid JSON/)

  // Missing required fields (topics, is_template, archived, fork) -> exit 2
  for (const drop of ['id', 'full_name', 'topics', 'is_template', 'archived', 'fork']) {
    const partial = { ...VALID_REPO }
    delete partial[drop]
    const p = join(scratch('event-'), `missing-${drop}.json`)
    writeFileSync(p, JSON.stringify(partial))
    r = runBundledAction({ command: 'check', 'repository-file': p, ids: 'hello' }, { GITHUB_WORKSPACE: wc })
    assert.equal(r.status, 2, `dropping ${drop}`)
  }

  // Malformed YAML in .goreleaser.yml -> exit 1 (refuse), zero network, zero cue
  const badWc = makeWorkspace('version: 2\nbuilds: [\n')
  r = runBundledAction({ command: 'check', 'repository-file': repoPath }, { GITHUB_WORKSPACE: badWc })
  assert.equal(r.status, 1)
  assert.equal(r.outputs.decision, 'refuse')
  assert.match(r.stdout, /not valid YAML/)
})

test('bundled action rejects foreign inputs on check, publish, link, and render with exit 2', () => {
  const wc = makeWorkspace()
  const repoPath = join(scratch('repo-'), 'repo.json')
  writeFileSync(repoPath, JSON.stringify(VALID_REPO))

  for (const [k, v] of [
    ['catalog-repository', 'example/install'],
    ['token', 'secret'],
    ['tag', 'v1.2.3'],
    ['dry-run', 'true'],
    ['links', '[]'],
    ['link-file', '.hub-links/install.json'],
    ['repository', SOURCE],
    ['dist', DIST],
  ]) {
    const r = runBundledAction({ command: 'check', 'repository-file': repoPath, ids: 'hello', [k]: v }, { GITHUB_WORKSPACE: wc })
    assert.equal(r.status, 2, `foreign input ${k} on check`)
    assert.match(r.stdout, new RegExp(`check does not take the input\\(s\\): ${k}`))
    if (k === 'dist') assert.match(r.stdout, /install-action verify-dist/)
  }

  for (const cmd of ['publish', 'link', 'render']) {
    for (const k of ['event-file', 'repository-file']) {
      const r = runBundledAction({ command: cmd, [k]: repoPath }, { GITHUB_WORKSPACE: wc })
      assert.equal(r.status, 2, `foreign input ${k} on ${cmd}`)
      assert.match(r.stdout, new RegExp(`${cmd} does not take the input\\(s\\): ${k}`))
    }
  }
})

test('bundled CLI preview works completely offline via --repository-file - (stdin) and rejects --dist / --catalog-repository', () => {
  const wc = makeWorkspace()
  const r = runBundledBin(['preview', '--path', wc, '--repository-file', '-', '--ids', 'hello'], {
    input: JSON.stringify(VALID_REPO),
  })
  assert.equal(r.status, 0, r.stderr)
  const parsed = JSON.parse(r.stdout)
  assert.equal(parsed.repository, SOURCE)
  assert.equal(parsed.project.name, 'hello')
  assert.equal(parsed.checksum, 'sha256')

  const noDist = runBundledBin(['preview', '--path', wc, '--repository-file', '-', '--dist', DIST], {
    input: JSON.stringify(VALID_REPO),
  })
  assert.equal(noDist.status, 2)
  assert.match(noDist.stderr, /verify-dist/)

  const noCat = runBundledBin(['preview', '--path', wc, '--repository-file', '-', '--catalog-repository', 'example/install'], {
    input: JSON.stringify(VALID_REPO),
  })
  assert.equal(noCat.status, 2)
  assert.match(noCat.stderr, /--catalog-repository/)
})

test('bundled CLI verify-dist validates snapshot dist offline without cue and exits 2 without --dist', () => {
  const wc = makeWorkspace()
  const missing = runBundledBin(['verify-dist', '--path', wc])
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /--dist DIR is required/)

  const ok = runBundledBin(['verify-dist', '--path', wc, '--dist', DIST, '--ids', 'hello'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /^hello 1\.2\.3: 7 platform\(s\)\n$/)

  const badCmd = runBundledBin(['verify-dist', '--path', wc, '--dist', DIST, '--ids', 'hello', '--version-command', 'sh -c id'])
  assert.equal(badCmd.status, 1)
  assert.match(badCmd.stderr, /refused: version-command "sh -c id" runs sh/)

  // Stale dist warns when working-copy config diverges
  const staleWc = makeWorkspace(CONFIG.replace('wrap_in_directory: true', 'wrap_in_directory: false'))
  const stale = runBundledBin(['verify-dist', '--path', staleWc, '--dist', DIST, '--ids', 'hello'])
  assert.equal(stale.status, 0, stale.stderr)
  assert.match(stale.stderr, /warning: .* is stale/)
})

test('bundled CLI and bundled action refuse YAML alias bombs cleanly with exit code 1', () => {
  const levels = ['version: 2', 'project_name: hello', 'l0: &l0 [x, x]']
  for (let i = 1; i <= 20; i++) levels.push(`l${i}: &l${i} [*l${i - 1}, *l${i - 1}]`)
  const bombWc = makeWorkspace(levels.join('\n') + '\n')
  const repoPath = join(scratch('repo-'), 'repo.json')
  writeFileSync(repoPath, JSON.stringify(VALID_REPO))

  const actionRes = runBundledAction(
    { command: 'check', 'repository-file': repoPath, ids: 'hello' },
    { GITHUB_WORKSPACE: bombWc, GITHUB_REPOSITORY: SOURCE, GITHUB_REPOSITORY_ID: String(SOURCE_ID) },
  )
  assert.equal(actionRes.status, 1)
  assert.equal(actionRes.outputs.decision, 'refuse')
  assert.match(actionRes.stdout, /not valid YAML:.*node limit/)

  const previewRes = runBundledBin(['preview', '--path', bombWc, '--repository-file', '-', '--ids', 'hello'], {
    input: JSON.stringify(VALID_REPO),
  })
  assert.equal(previewRes.status, 1)
  assert.match(previewRes.stderr, /not valid YAML:.*node limit/)

  const verifyRes = runBundledBin(['verify-dist', '--path', bombWc, '--dist', DIST, '--ids', 'hello'])
  assert.equal(verifyRes.status, 1)
  assert.match(verifyRes.stderr, /not valid YAML:.*node limit/)
})
