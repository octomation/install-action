// End to end: the action's entry point and the render command as the runner
// and a maintainer start them, against the fake GitHub served over HTTP.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { escape } from '../scripts/action.mjs'
import { header } from '../scripts/installer.mjs'
import { CATALOG, DIST, FakeGitHub, SOURCE, TAG, scratch } from './fake.mjs'

const ACTION = fileURLToPath(new URL('../scripts/action.mjs', import.meta.url))
const BIN = fileURLToPath(new URL('../bin/install-action.mjs', import.meta.url))
let gh
let api

const releaseFiles = () => {
  const artifacts = JSON.parse(readFileSync(join(DIST, 'artifacts.json'), 'utf8'))
  const files = new Map()
  for (const a of artifacts) if (a.type === 'Archive' || a.type === 'Checksum' || a.extra?.Format === 'binary') files.set(a.name, Buffer.from(''))
  for (const f of ['metadata.json', 'artifacts.json']) files.set(f, readFileSync(join(DIST, f)))
  return files
}

before(async () => {
  gh = new FakeGitHub()
  gh.release(SOURCE, TAG, releaseFiles())
  api = await gh.listen()
})
after(() => gh.close())

function spawnNode(args, env, cwd) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

// action runs scripts/action.mjs with the inputs and the runner's variables.
async function action(inputs, env = {}) {
  const tmp = scratch('run-')
  const files = { GITHUB_OUTPUT: join(tmp, 'output'), GITHUB_STEP_SUMMARY: join(tmp, 'summary') }
  for (const f of Object.values(files)) writeFileSync(f, '')
  const vars = {
    PATH: process.env.PATH,
    ...files,
    GITHUB_API_URL: api,
    GITHUB_GRAPHQL_URL: `${api}/graphql`,
    GITHUB_REPOSITORY: SOURCE,
    GITHUB_WORKSPACE: fileURLToPath(new URL('.', import.meta.url)),
    GITHUB_ACTION_REPOSITORY: 'octomation/install-action',
    GITHUB_ACTION_REF: 'v0.1.0',
    RUNNER_TEMP: tmp,
    'INPUT_SOURCE-TAG': TAG,
    'INPUT_CATALOG-REPOSITORY': CATALOG,
    'INPUT_GITHUB-TOKEN': 'source-token',
    'INPUT_DRY-RUN': 'false',
    ...Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])),
    ...env,
  }
  const r = await spawnNode([ACTION], vars, tmp)
  const outputs = Object.fromEntries(
    readFileSync(files.GITHUB_OUTPUT, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  )
  return { ...r, outputs, summary: readFileSync(files.GITHUB_STEP_SUMMARY, 'utf8'), tmp }
}

test('publish writes the outputs and the step summary', async () => {
  const r = await action({ token: 'catalog-token', ids: 'hello' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(r.outputs.decision, 'publish')
  assert.equal(r.outputs.changed, 'true')
  assert.equal(r.outputs.name, 'hello')
  assert.equal(r.outputs['script-path'], 'dist/hello')
  assert.equal(r.outputs['script-url'], 'https://install.octolab.org/hello')
  assert.equal(r.outputs.version, TAG)
  assert.equal(r.outputs['catalog-commit'], gh.head().oid)
  assert.match(r.summary, /### install\.octolab\.org\n\n\| Installer \| Release \| Decision \| Platforms \|/)
  assert.match(r.summary, /\| https:\/\/install\.octolab\.org\/hello \| v1\.2\.3 \| publish \| darwin\/amd64 /)
  assert.equal(header(gh.file('dist/hello')).generator, 'octomation/install-action@v0.1.0')

  const again = await action({ token: 'catalog-token', ids: 'hello' })
  assert.equal(again.outputs.decision, 'unchanged')
  assert.equal(again.outputs.changed, 'false')
})

test('publish reads a dist directory relative to the workspace', async () => {
  const r = await action({ token: 'catalog-token', ids: 'hello', dist: 'fixtures/dist', 'dry-run': 'true', name: 'hello-dist' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'publish')
  assert.equal(r.outputs.changed, 'false')
  assert.match(r.summary, /publish \(dry run\)/)
  assert.equal(gh.file('dist/hello-dist'), null)
})

test('a refusal exits 1, a usage error 2, both as one ::error:: line', async () => {
  let r = await action({ token: 'catalog-token' })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::artifacts\.json: linux\/armv7 has the archives .* choose one with the ids input$/m)
  r = await action({ token: '' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /::error::publish needs the input\(s\): token/)
  r = await action({ token: 't', 'dry-run': 'yes' })
  assert.equal(r.status, 2)
  r = await action({ command: 'nope' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /command must be publish or render, not nope/)
  assert.equal(escape('a%b\nc'), 'a%25b%0Ac')
})

test('render writes the installer to RUNNER_TEMP, from dist or from the release', async () => {
  let r = await action({ command: 'render', dist: 'fixtures/dist', ids: 'hello' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'render')
  assert.equal(r.outputs['script-file'], join(r.tmp, 'install-hello.sh'))
  assert.equal(statSync(r.outputs['script-file']).mode & 0o777, 0o755)
  const fromDist = readFileSync(r.outputs['script-file'], 'utf8')
  assert.equal(header(fromDist).source, SOURCE)

  r = await action({ command: 'render', ids: 'hello' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(readFileSync(r.outputs['script-file'], 'utf8'), fromDist, 'the release and its dist give one installer')
  r = await action({ command: 'render', 'source-tag': '' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /render needs the dist or the source-tag input/)
})

test('bin render prints the installer; usage errors exit 2', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  let r = await spawnNode([BIN, 'render', '--dist', DIST, '--repository', SOURCE, '--ids', 'hello'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(header(r.stdout), { kind: 'install-action', source: SOURCE, version: TAG, generator: 'octomation/install-action' })
  r = await spawnNode([BIN, 'render', '--release', TAG, '--repository', SOURCE, '--ids', 'raw', '--name', 'hi'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^# https:\/\/install\.octolab\.org\/hi: installs hello from/m)
  assert.match(r.stdout, /FORMAT='binary'/)
  r = await spawnNode([BIN, 'render', '--dist', DIST, '--repository', SOURCE], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /choose one with the ids input/)
  r = await spawnNode([BIN, 'render', '--bogus'], env)
  assert.equal(r.status, 2)
  r = await spawnNode([BIN, 'render', '--dist', DIST, '--release', TAG, '--repository', SOURCE], env)
  assert.equal(r.status, 2)
  r = await spawnNode([BIN, 'render', '--dist', '/nonexistent', '--repository', SOURCE], env)
  assert.equal(r.status, 2)
  r = await spawnNode([BIN], env)
  assert.equal(r.status, 2)
  r = await spawnNode([BIN, '--help'], env)
  assert.equal(r.status, 0)
  assert.match(r.stdout, /^usage: install-action render/)
})
