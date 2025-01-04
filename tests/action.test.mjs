// End to end: the action's entry point and the render command as the runner
// and a maintainer start them, against the fake GitHub served over HTTP.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, afterEach, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { escape, VERSION } from '../scripts/action.mjs'
import { annotation, attentionBlock } from '../scripts/attention.mjs'
import { registration } from '../scripts/gate.mjs'
import { readInstaller } from '../scripts/installer.mjs'
import { compareVersions } from '../scripts/publish.mjs'
import { CATALOG, DIST, FakeGitHub, PROJECT, gateVariable, SOURCE, SOURCE_ID, TAG, scratch, publishedFiles } from './fake.mjs'

const ACTION = fileURLToPath(new URL('../dist/scripts/action.mjs', import.meta.url))
const BIN = fileURLToPath(new URL('../bin/install-action.mjs', import.meta.url))
let gh
let api

const releaseFiles = () => publishedFiles()

before(async () => {
  gh = new FakeGitHub()
  gh.release(SOURCE, TAG, releaseFiles())
  gh.repo(SOURCE)
  // one key admits the repository, whatever installers it publishes
  gh.variables = [gateVariable()]
  api = await gh.listen()
})
after(() => gh.close())
// nothing of the catalog is read or written outside catalog/<name>/,
// its ref and its variables
afterEach(() => assert.deepEqual(gh.violations, []))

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

// action runs dist/scripts/action.mjs with the inputs and the runner's variables.
async function action(inputs, env = {}) {
  gh.scope = new Set([inputs.name || 'hello'])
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
    INPUT_TAG: TAG,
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

// the links of the other channels, as the job links of cd.hub.yml passes them
const LINKS = JSON.stringify([{ type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: TAG, notes: 'https://hello.example.org/changelog/v1.2.3/', slogan: 'Says hello' }])

test('vet checks an installer catalog relative to the workspace, without a publisher token', async () => {
  const catalog = scratch('vet catalog-')
  cpSync(new URL('../examples/catalog', import.meta.url), catalog, { recursive: true })
  const env = { GITHUB_WORKSPACE: catalog, CUE_BIN: process.env.CUE_BIN }
  const valid = await action({ command: 'vet', path: '.' }, env)
  assert.equal(valid.status, 0, valid.stdout + valid.stderr)
  assert.deepEqual(valid.outputs, { decision: 'pass', changed: 'false' })

  writeFileSync(join(catalog, 'catalog/hello/index.json'), '{')
  const invalid = await action({ command: 'vet', path: catalog }, env)
  assert.equal(invalid.status, 1, invalid.stdout + invalid.stderr)
  assert.deepEqual(invalid.outputs, { decision: 'refuse', changed: 'false' })
})

test('publish writes the outputs and the step summary', async () => {
  const r = await action({ token: 'catalog-token', ids: 'hello', links: LINKS })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(r.outputs.decision, 'publish')
  assert.equal(r.outputs.changed, 'true')
  assert.equal(r.outputs.name, 'hello')
  assert.equal(r.outputs['script-path'], 'catalog/hello/install.sh')
  assert.equal(r.outputs['script-url'], undefined, 'the installer has no address to report')
  assert.equal(r.outputs.version, TAG)
  assert.equal(r.outputs['catalog-commit'], gh.head().oid)
  assert.equal(r.outputs['catalog-tag'], undefined)
  assert.equal(JSON.parse(gh.file('catalog/hello/index.json')).written_by, `octomation/install-action@v${VERSION}`)
  assert.deepEqual(JSON.parse(gh.file('catalog/hello/index.json')).neighbors, JSON.parse(LINKS))
  assert.doesNotMatch(r.stdout, /^::warning/m)
  assert.doesNotMatch(r.summary, /Needs attention/)
  assert.match(r.summary, /### example\/install\n\n\| Installer \| Release \| Decision \| Platforms \|/)
  assert.match(r.summary, /\| catalog\/hello\/install\.sh \| v1\.2\.3 \| publish \| darwin\/amd64 /)
  assert.equal(readInstaller(gh.file('catalog/hello/install.sh')).generator, `octomation/install-action@v${VERSION}`)
  assert.match(gh.head().message, new RegExp(`\nPublisher: octomation/install-action@v${VERSION.replaceAll('.', '\\.')}$`))

  const again = await action({ token: 'catalog-token', ids: 'hello', links: LINKS })
  assert.equal(again.outputs.decision, 'unchanged')
  assert.equal(again.outputs.changed, 'false')
  assert.equal(again.outputs['catalog-commit'], '', 'no commit written, none named')
})

test('an empty tag publishes the latest stable release; source-tag is no input any more', async () => {
  const r = await action({ token: 'catalog-token', ids: 'hello', tag: '', 'source-tag': 'v9.9.9', 'dry-run': 'true' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^tag: empty input, the latest stable release of octomation\/hello is v1\.2\.3$/m)
  assert.equal(r.outputs.version, TAG)
})

test('publish takes no dist since v0.3.1: a usage error that says what replaced it', async () => {
  const r = await action({ token: 'catalog-token', ids: 'hello', dist: 'fixtures/dist', 'dry-run': 'true', name: 'hello-dist' })
  assert.equal(r.status, 2, r.stdout)
  assert.match(r.stdout, /^::error::publish takes no dist since v0\.3\.1: the model is the one of \.goreleaser\.yml at the tag, checked against the assets and the checksums of the release/m)
  assert.equal(gh.file('catalog/hello-dist/install.sh'), null)
})

test('a refusal exits 1, a usage error 2, both as one ::error:: line', async () => {
  let r = await action({ token: 'catalog-token' })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::\.goreleaser\.yml: darwin\/amd64 has the archives .* choose one with the ids input$/m)
  r = await action({ token: '' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /::error::publish needs the input\(s\): token/)
  r = await action({ token: 't', 'catalog-repository': '' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /::error::publish needs the input\(s\): catalog-repository/)
  // catalog-url is no input any more: the showcase names its own site
  r = await action({ token: 'catalog-token', ids: 'hello', 'catalog-url': 'https://install.example.org', 'dry-run': 'true' })
  assert.equal(r.status, 0, r.stdout)
  r = await action({ token: 'catalog-token', ids: 'hello' }, { GITHUB_REPOSITORY_ID: '42' })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /::error::octomation\/hello has id \d+, but the workflow runs in repository 42/)
  r = await action({ token: 't', 'dry-run': 'yes' })
  assert.equal(r.status, 2)
  r = await action({ command: 'nope' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /command must be check, publish, link, render or vet, not nope/)
  assert.equal(escape('a%b\nc'), 'a%25b%0Ac')
})

test('a catalog that does not admit the repository fails the step with the command that admits it', async () => {
  const before = gh.variables
  gh.variables = [gateVariable({ 1: 'octomation/other' })]
  try {
    const r = await action({ token: 'catalog-token', ids: 'hello', name: 'hello-refused' })
    assert.equal(r.status, 1, r.stdout)
    assert.match(r.stdout, new RegExp(`^::error::example/install does not admit octomation/hello \\(repository ${SOURCE_ID}\\)\\. The owner of example admits it: .*gh api -X PATCH orgs/example/actions/variables/PUB_INSTALL .*Then run the job again\\.$`, 'm'))
    assert.equal(r.outputs.decision, undefined, 'a failure sets no outputs')
    assert.equal(gh.file('catalog/hello-refused/install.sh'), null)
  } finally {
    gh.variables = before
  }
})

test('a warning is an annotation with its topic and a bullet of Needs attention, first in the summary', async () => {
  const before = gh.variables
  gh.variables = [gateVariable({ [SOURCE_ID]: 'octolab/old-name' })]
  try {
    const r = await action({ token: 'catalog-token', ids: 'hello', 'dry-run': 'true' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const command = registration({ catalog: CATALOG, repository: SOURCE })
    const message = `PUB_INSTALL admits repository ${SOURCE_ID} under another owner/repo than ${SOURCE}; the value only names the repository for the reader, the owner of example may update it: ${command}`
    assert.ok(r.stdout.split('\n').includes(`::warning title=PUB_INSTALL::${escape(message)}`), r.stdout)
    assert.ok(r.summary.startsWith(`### Needs attention\n\n- **PUB_INSTALL**: PUB_INSTALL admits repository ${SOURCE_ID} `), r.summary)
    assert.ok(r.summary.includes(`may update it: \`${command}\`\n\n### example/install\n\n| Installer |`), 'the command as a code span, the table after the block')
  } finally {
    gh.variables = before
  }
})

test('a notice that only informs stays out of the summary block', async () => {
  const r = await action({ token: 'catalog-token', ids: 'hello', tag: 'v1.2.4-rc.1' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^::notice::v1\.2\.4-rc\.1 is a prerelease: the installer installs stable releases only, nothing to publish$/m)
  assert.doesNotMatch(r.summary, /Needs attention/)
  assert.match(r.summary, /^### example\/install\n/)
})

test('a command with no table of its own writes the block of its warnings alone', async () => {
  const dir = scratch('check-warn-')
  const repoFile = join(dir, 'repo.json')
  writeFileSync(
    repoFile,
    JSON.stringify({
      id: SOURCE_ID,
      full_name: SOURCE,
      description: '👋 Says hello from the command line',
      homepage: 'https://hello.octolab.org/',
      topics: ['cli', 'kind--cli', 'theme--dev-workflow'],
      license: { spdx_id: 'MIT' },
      is_template: false,
      archived: false,
      fork: false,
    }),
  )
  // PROJECT has .goreleaser.yml and README.md but no docs/public/icon.svg -> card warning
  const r = await action(
    { command: 'check', 'repository-file': repoFile, ids: 'hello', tag: '', 'catalog-repository': '' },
    { GITHUB_WORKSPACE: PROJECT },
  )
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^::warning title=install-action::/m, r.stdout)
  assert.match(r.summary, /^### Needs attention\n\n- \*\*install-action\*\*: /)
})

test('annotations escape their data and the title; the block keeps a command whole', () => {
  assert.equal(annotation('warning', 'a%b\r\nc: d, e', 'PUB:X,Y%'), '::warning title=PUB%3AX%2CY%25::a%25b%0D%0Ac: d, e')
  assert.equal(annotation('notice', 'nothing to do'), '::notice::nothing to do')
  assert.equal(
    attentionBlock([{ title: 'install-action', message: 'run <it> *now*: echo `x`', command: 'echo `x`' }, { title: 'T', message: 'set the input', command: 'gh x' }]),
    '### Needs attention\n\n- **install-action**: run \\<it\\> \\*now\\*: `` echo `x` ``\n- **T**: set the input `gh x`\n\n',
  )
  assert.equal(attentionBlock([]), '')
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
  assert.equal(r.outputs['script-url'], undefined)
  const fromDist = readFileSync(r.outputs['script-file'], 'utf8')
  assert.equal(readInstaller(fromDist).source, SOURCE)
  assert.equal(readInstaller(fromDist).since, TAG, 'since is the tag of the dist')
  assert.match(r.stdout, /^hello: hello v1\.2\.3 from v1\.2\.3, darwin\/amd64 /m)

  r = await action({ command: 'render', ids: 'hello' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(readFileSync(r.outputs['script-file'], 'utf8'), fromDist, 'the release and its dist give one installer')
  // an empty tag: the latest stable release, read through the API
  r = await action({ command: 'render', ids: 'hello', tag: '' })
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /^tag: empty input, the latest stable release of octomation\/hello is v1\.2\.3$/m)
  assert.equal(readFileSync(r.outputs['script-file'], 'utf8'), fromDist)
  // the input since, as in publish
  r = await action({ command: 'render', dist: 'fixtures/dist', ids: 'hello', since: 'v1.0.0' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(readInstaller(readFileSync(r.outputs['script-file'], 'utf8')).since, 'v1.0.0')
  // no catalog to name: the same installer
  r = await action({ command: 'render', dist: 'fixtures/dist', ids: 'hello', 'catalog-repository': '' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(readFileSync(r.outputs['script-file'], 'utf8'), fromDist)
  assert.ok(!gh.requests.some((q) => q.url.split('?')[0] === `/repos/${CATALOG}`), 'the catalog is never read')
})

test('bin render prints the installer; usage errors exit 2', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  let r = await spawnNode([BIN, 'render', '--dist', DIST, '--repository', SOURCE, '--ids', 'hello'], env)
  assert.equal(r.status, 0, r.stderr)
  const i = readInstaller(r.stdout)
  assert.deepEqual([i.source, i.version, i.generator, i.since], [SOURCE, TAG, 'octomation/install-action', TAG])
  assert.match(r.stdout, /^# Installs hello, hello-helper from the GitHub releases of octomation\/hello\.$/m)
  r = await spawnNode([BIN, 'render', '--release', TAG, '--repository', SOURCE, '--ids', 'raw', '--name', 'hi'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^# Installs hello from/m)
  assert.match(r.stdout, /FORMAT='binary'/)
  // the flags that named an address are gone
  for (const flag of [['--catalog', CATALOG], ['--catalog-url', 'https://install.octolab.org/']]) {
    r = await spawnNode([BIN, 'render', ...flag, '--dist', DIST, '--repository', SOURCE, '--ids', 'hello'], env)
    assert.equal(r.status, 2, flag[0])
    assert.match(r.stderr, /Unknown option/)
  }
  r = await spawnNode([BIN, 'render', '--dist', DIST, '--repository', SOURCE], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /choose one with the ids input/)
  // --since: the oldest release it installs, never later than the dist's tag
  r = await spawnNode([BIN, 'render', '--dist', DIST, '--repository', SOURCE, '--ids', 'hello', '--since', 'v1.0.0'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(readInstaller(r.stdout).since, 'v1.0.0')
  for (const [since, re] of [['v1.2.4', /^--since v1\.2\.4 is later than v1\.2\.3$/m], ['latest', /^--since latest: release tags look like vX\.Y\.Z$/m]]) {
    r = await spawnNode([BIN, 'render', '--dist', DIST, '--repository', SOURCE, '--ids', 'hello', '--since', since], env)
    assert.equal(r.status, 2, since)
    assert.match(r.stderr, re)
  }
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

test('bin render --config FILE --tag TAG is a preview, and says so; --release reads the configuration at the tag', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  const config = join(PROJECT, '.goreleaser.yml')
  let r = await spawnNode([BIN, 'render', '--config', config, '--tag', 'v2.0.0', '--repository', SOURCE, '--ids', 'hello'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, `preview: the installer of v2.0.0 made from ${config} with the defaults of GoReleaser v2.20.3; nothing GoReleaser built is compared with it\n`)
  const i = readInstaller(r.stdout)
  assert.deepEqual([i.version, i.since], ['v2.0.0', 'v2.0.0'])
  // the installer of the fixture, but for the tag and its header
  const dist = await spawnNode([BIN, 'render', '--dist', DIST, '--repository', SOURCE, '--ids', 'hello'], env)
  assert.equal(r.stdout.replaceAll('v2.0.0', 'v1.2.3'), dist.stdout)
  for (const [args, re] of [
    [['--config', config], /^--config FILE needs --tag TAG/m],
    [['--config', config, '--tag', 'latest'], /^--tag latest: release tags look like vX\.Y\.Z$/m],
    [['--config', config, '--tag', 'v1.0.0', '--dist', DIST], /^--config FILE makes a preview; --dist reads the config\.yaml GoReleaser wrote there$/m],
    [['--dist', DIST, '--tag', 'v1.0.0'], /^--tag goes with --config FILE/m],
    [['--config', '/nonexistent.yml', '--tag', 'v1.0.0'], /^\/nonexistent\.yml: not found$/m],
  ]) {
    r = await spawnNode([BIN, 'render', ...args, '--repository', SOURCE, '--ids', 'hello'], env)
    assert.equal(r.status, 2, args.join(' '))
    assert.match(r.stderr, re)
  }
  // --release with --config: the path of the configuration in the repository
  gh.tree(SOURCE, TAG, { 'ci/goreleaser.yml': readFileSync(config, 'utf8') })
  r = await spawnNode([BIN, 'render', '--release', TAG, '--config', 'ci/goreleaser.yml', '--repository', SOURCE, '--ids', 'hello'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, '')
  assert.equal(r.stdout, dist.stdout)
})
