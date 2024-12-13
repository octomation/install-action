// End to end: the action's entry point and the render command as the runner
// and a maintainer start them, against the fake GitHub served over HTTP.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { escape, VERSION } from '../scripts/action.mjs'
import { header } from '../scripts/installer.mjs'
import { compareVersions } from '../scripts/publish.mjs'
import { CATALOG, DIST, FakeGitHub, registry, SOURCE, SOURCE_ID, TAG, scratch } from './fake.mjs'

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
  gh.repo(SOURCE)
  gh.variables = [registry({ hello: SOURCE_ID, 'hello-dist': SOURCE_ID })]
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
    GITHUB_REPOSITORY_ID: String(SOURCE_ID),
    GITHUB_WORKSPACE: fileURLToPath(new URL('.', import.meta.url)),
    GITHUB_ACTION_REPOSITORY: 'octomation/install-action',
    // a pin by commit: the version comes from the action's package.json
    GITHUB_ACTION_REF: 'a'.repeat(40),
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
  assert.equal(r.outputs['catalog-tag'], undefined)
  assert.equal(JSON.parse(gh.file('catalog/hello/index.json')).publisher, `octomation/install-action@v${VERSION}`)
  assert.doesNotMatch(r.stdout, /::warning::/)
  assert.match(r.summary, /### octolab\/install\n\n\| Installer \| Release \| Decision \| Platforms \|/)
  assert.match(r.summary, /\| https:\/\/install\.octolab\.org\/hello \| v1\.2\.3 \| publish \| darwin\/amd64 /)
  assert.equal(header(gh.file('dist/hello')).generator, `octomation/install-action@v${VERSION}`)
  assert.match(gh.head().message, new RegExp(`\nPublisher: octomation/install-action@v${VERSION.replaceAll('.', '\\.')}$`))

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
  r = await action({ token: 't', 'catalog-repository': '' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /::error::publish needs the input\(s\): catalog-repository/)
  r = await action({ token: 'catalog-token', ids: 'hello' }, { GITHUB_REPOSITORY_ID: '42' })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /::error::octomation\/hello has id \d+, but the workflow runs in repository 42/)
  r = await action({ token: 't', 'dry-run': 'yes' })
  assert.equal(r.status, 2)
  r = await action({ command: 'nope' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /command must be publish or render, not nope/)
  assert.equal(escape('a%b\nc'), 'a%25b%0Ac')
})

test('a catalog that does not admit the name fails the step with the command that admits it', async () => {
  const r = await action({ token: 'catalog-token', ids: 'hello', name: 'hello-refused' })
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stdout, /^::error::octolab\/install does not admit hello-refused from octomation\/hello\. The owner of octolab admits it: .*gh api -X PATCH orgs\/octolab\/actions\/variables\/PUB_INSTALL .*Then run the job again\.$/m)
  assert.equal(r.outputs.decision, undefined, 'a failure sets no outputs')
  assert.equal(gh.file('dist/hello-refused'), null)
})

test('the version of the action is its newest release, or the next one', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/)
  const notes = readdirSync(new URL('../docs/content/changelog/', import.meta.url)).map((f) => /^(v\d+\.\d+\.\d+)\.md$/.exec(f)?.[1]).filter(Boolean)
  const newest = notes.sort(compareVersions).at(-1)
  assert.ok(compareVersions(`v${VERSION}`, newest) >= 0, `package.json says ${VERSION}, behind the release note ${newest}: bump it`)
})

test('render writes the installer to RUNNER_TEMP, from dist or from the release', async () => {
  let r = await action({ command: 'render', dist: 'fixtures/dist', ids: 'hello' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'render')
  assert.equal(r.outputs['script-file'], join(r.tmp, 'install-hello.sh'))
  assert.equal(statSync(r.outputs['script-file']).mode & 0o777, 0o755)
  assert.equal(r.outputs['script-url'], 'https://install.octolab.org/hello')
  const fromDist = readFileSync(r.outputs['script-file'], 'utf8')
  assert.equal(header(fromDist).source, SOURCE)

  r = await action({ command: 'render', ids: 'hello' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(readFileSync(r.outputs['script-file'], 'utf8'), fromDist, 'the release and its dist give one installer')
  r = await action({ command: 'render', 'source-tag': '' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /render needs the dist or the source-tag input/)
  // the catalog without a website: its raw file, with a notice; no catalog, no URL
  const catalog = gh.repos.get(CATALOG)
  gh.repos.set(CATALOG, { ...catalog, homepage: '' })
  try {
    r = await action({ command: 'render', dist: 'fixtures/dist', ids: 'hello' })
  } finally {
    gh.repos.set(CATALOG, catalog)
  }
  assert.equal(r.outputs['script-url'], 'https://raw.githubusercontent.com/octolab/install/main/dist/hello')
  assert.match(r.stdout, /::notice::octolab\/install names no website: the installer names its raw file on GitHub/)
  r = await action({ command: 'render', dist: 'fixtures/dist', ids: 'hello', 'catalog-repository': '' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /::error::the installer names the URL it is served from: set catalog-repository$/m)
})

test('bin render prints the installer; usage errors exit 2', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  let r = await spawnNode([BIN, 'render', '--catalog', CATALOG, '--dist', DIST, '--repository', SOURCE, '--ids', 'hello'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(header(r.stdout), { kind: 'install-action', source: SOURCE, version: TAG, generator: 'octomation/install-action' })
  assert.match(r.stdout, /^# https:\/\/install\.octolab\.org\/hello: installs /m, 'the website of the catalog')
  r = await spawnNode([BIN, 'render', '--catalog-url', 'https://install.octolab.org/', '--release', TAG, '--repository', SOURCE, '--ids', 'raw', '--name', 'hi'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^# https:\/\/install\.octolab\.org\/hi: installs hello from/m)
  assert.match(r.stdout, /FORMAT='binary'/)
  r = await spawnNode([BIN, 'render', '--dist', DIST, '--repository', SOURCE, '--ids', 'hello'], env)
  assert.equal(r.status, 2)
  assert.match(r.stderr, /set --catalog-url, or --catalog/)
  r = await spawnNode([BIN, 'render', '--catalog', 'octolab/no-such', '--dist', DIST, '--repository', SOURCE, '--ids', 'hello'], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^octolab\/no-such: the catalog is not readable on GitHub; set GITHUB_TOKEN for a private one$/m)
  r = await spawnNode([BIN, 'render', '--catalog', CATALOG, '--dist', DIST, '--repository', SOURCE], env)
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
