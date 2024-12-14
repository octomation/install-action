// The publication against a fake GitHub over HTTP: the source release with
// its metadata and its repository, the catalog's main branch and the
// organization variable PUB_INSTALL shared with it, and every decision. The
// record is checked with the real cue against schema/install.cue. The fake
// answers 403 to, and keeps, any request to the catalog outside the action's
// directory, its ref of main and its variables: after each test there must
// be none.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, after, beforeEach, test } from 'node:test'

import { layoutOf, RefusedError, UsageError } from '../scripts/artifacts.mjs'
import { readInstaller, render } from '../scripts/installer.mjs'
import { compareVersions, diff, parseVersion, publish } from '../scripts/publish.mjs'
import { canonical } from '../scripts/record.mjs'
import { CATALOG, CONFIG, cue as realCue, DIST, FakeGitHub, fixtureModel, modelOf, registry, scratch, sha1, SOURCE, SOURCE_ID, TAG } from './fake.mjs'

// the release as GoReleaser publishes it with include_meta: the metadata,
// and empty files under the names of the archives and the checksums
const artifacts = JSON.parse(readFileSync(join(DIST, 'artifacts.json'), 'utf8'))
const META = JSON.parse(readFileSync(join(DIST, 'metadata.json'), 'utf8'))
const releaseFiles = (extra = {}) => {
  const files = new Map()
  for (const a of artifacts) if (a.type === 'Archive' || a.type === 'Checksum' || a.extra?.Format === 'binary') files.set(a.name, Buffer.from(''))
  for (const f of ['metadata.json', 'artifacts.json']) files.set(f, readFileSync(join(DIST, f)))
  for (const [k, v] of Object.entries(extra)) (v === null ? files.delete(k) : files.set(k, Buffer.from(v)))
  return files
}

const gh = new FakeGitHub()
await gh.listen()
after(() => gh.close())

const logs = []
const opts = (o = {}) => ({
  sourceTag: TAG,
  callerRepository: SOURCE,
  catalog: CATALOG,
  ids: ['hello'],
  publisher: 'octomation/install-action@v0.1.0',
  ...o,
})
const deps = () => ({
  ...gh.clients(),
  log: (m) => logs.push(m),
  notice: (m) => logs.push(`notice: ${m}`),
  warn: (m) => logs.push(`warning: ${m}`),
  wait: async () => {},
})
const run = (o) => publish(opts(o), deps())
const warnings = () => logs.filter((l) => l.startsWith('warning: '))
const RECORD = 'catalog/hello/index.json'
const SCRIPT = 'catalog/hello/install.sh'
const record = () => JSON.parse(gh.file(RECORD))
const installer = () => readInstaller(gh.file(SCRIPT))
const files = () => [...gh.head().files.keys()].sort()

// a release of the fixture under another tag: its files and metadata renamed
const retagged = (tag) => {
  const v = tag.slice(1)
  const files = new Map([...releaseFiles()].map(([k, b]) => [k.split('1.2.3').join(v), k.endsWith('.json') ? Buffer.from(b.toString().split('1.2.3').join(v)) : b]))
  files.set('metadata.json', Buffer.from(JSON.stringify({ ...META, tag, version: v })))
  return files
}

// variant is a release of the fixture under another tag and of another
// layout: another checksum algorithm, or another wrapping directory, in
// its configuration (files.config, which the fake serves at the tag) and
// in what GoReleaser built
const variant = (tag, { algorithm, wrap } = {}) => {
  const files = retagged(tag)
  const a = JSON.parse(files.get('artifacts.json'))
  let config = CONFIG
  for (const x of a) {
    if (algorithm && x.extra?.Checksum) x.extra.Checksum = x.extra.Checksum.replace(/^sha256:/, `${algorithm}:`)
    if (wrap !== undefined && x.type === 'Archive') x.extra.WrappedIn = wrap
  }
  if (algorithm) config = config.replace('checksum:\n', `checksum:\n  algorithm: ${algorithm}\n`)
  if (wrap !== undefined) config = config.replace('wrap_in_directory: true', `wrap_in_directory: ${wrap ? JSON.stringify(wrap) : 'false'}`)
  assert.notEqual(config, CONFIG)
  files.set('artifacts.json', Buffer.from(JSON.stringify(a)))
  files.config = config
  return files
}
// the model publish makes of release files
const modelOfFiles = (f) =>
  modelOf({ metadata: JSON.parse(f.get('metadata.json')), artifacts: JSON.parse(f.get('artifacts.json')), config: { text: f.config ?? CONFIG, file: '.goreleaser.yml' } })

beforeEach(() => {
  gh.releases.clear()
  gh.trees.clear()
  gh.release(SOURCE, TAG, releaseFiles())
  gh.repos.clear()
  gh.repo(SOURCE)
  gh.commits.splice(1)
  gh.commits[0].files = new Map([['dist/index.html', '<html></html>\n']])
  gh.variables = [registry()]
  gh.moveBeforeCommit = 0
  gh.onMove = null
  gh.scope = new Set(['hello'])
  gh.violations.length = 0
  gh.requests.length = 0
  logs.length = 0
})

// I3: the action asks the catalog for its ref, its variables and its own
// directory, and commits there; for nothing else
afterEach(() => {
  assert.deepEqual(gh.violations, [], 'requests to the catalog outside the action\'s directory')
})

test('parseVersion and compareVersions read stable tags only', () => {
  assert.deepEqual(parseVersion('v1.2.3'), [1n, 2n, 3n])
  for (const t of ['1.2.3', 'v1.2', 'v1.2.3-rc1', 'v01.2.3', '']) assert.equal(parseVersion(t), null, t)
  assert.equal(compareVersions('v1.10.0', 'v1.9.9'), 1)
  assert.equal(compareVersions('v1.2.3', 'v1.2.3'), 0)
  assert.equal(compareVersions('v0.9.0', 'v1.0.0'), -1)
})

test('a new installer: one commit with catalog/<name>/ of exactly the record and the installer', async () => {
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(out.changed, true)
  assert.equal(out.name, 'hello')
  assert.equal(out['script-path'], 'catalog/hello/install.sh')
  assert.equal(out['catalog-commit'], gh.head().oid)
  assert.equal(out.platforms, 'darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 linux/armv6 linux/armv7 windows/amd64')
  const i = installer()
  assert.equal(i.source, SOURCE)
  assert.equal(i.version, TAG)
  assert.equal(i.generator, 'octomation/install-action@v0.1.0')
  assert.equal(i.since, TAG)
  assert.deepEqual(files(), ['catalog/hello/index.json', 'catalog/hello/install.sh', 'dist/index.html'], 'nothing else changes')
  assert.equal(gh.file('dist/index.html'), '<html></html>\n')
  assert.equal(gh.head().message, `chore(hello): install v1.2.3\n\nPlatforms: ${out.platforms}\nSource: octomation/hello@${META.commit}\nPublisher: octomation/install-action@v0.1.0`)
  assert.ok(logs.includes(`octolab/install admits hello from octomation/hello (repository ${SOURCE_ID})`))
})

test('the metadata comes from the release through the asset API, the token never reaches storage', async () => {
  await run()
  const storage = gh.requests.filter((r) => r.url.startsWith('/storage/'))
  assert.equal(storage.length, 2)
  assert.ok(storage.every((r) => r.authorization === ''))
  assert.ok(gh.requests.some((r) => /\/releases\/assets\/\d+$/.test(r.url) && r.authorization === 'Bearer source-token'))
  assert.ok(gh.requests.filter((r) => r.url === '/graphql').every((r) => r.authorization === 'Bearer catalog-token'))
})

test('a rerun of the same release with the same action writes nothing', async () => {
  await run()
  const commits = gh.commits.length
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(out.changed, false)
  assert.equal(out['catalog-commit'], gh.head().oid)
  assert.equal(gh.commits.length, commits)
})

test('the same release with a newer action replaces the installer', async () => {
  await run()
  const out = await run({ publisher: 'octomation/install-action@v0.1.1' })
  assert.equal(out.decision, 'publish')
  assert.equal(installer().generator, 'octomation/install-action@v0.1.1')
})

test('D4: the whole pair of the same release by a newer action is kept', async () => {
  await run({ publisher: 'octomation/install-action@v0.2.0' })
  const commits = gh.commits.length
  const out = await run({ publisher: 'octomation/install-action@v0.1.0' })
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  assert.equal(installer().generator, 'octomation/install-action@v0.2.0')
  assert.equal(record().publisher, 'octomation/install-action@v0.2.0', 'and its record')
  assert.ok(logs.includes('notice: catalog/hello holds the installer of v1.2.3 by octomation/install-action@v0.2.0, newer than octomation/install-action@v0.1.0; nothing to do'))
  // a since the project claims is not applied by the older action, and it says so
  gh.release(SOURCE, 'v1.0.0', retagged('v1.0.0'))
  logs.length = 0
  const claimed = await run({ publisher: 'octomation/install-action@v0.1.0', since: 'v1.0.0' })
  assert.equal(claimed.decision, 'unchanged')
  assert.equal(record().since, TAG)
  assert.ok(logs.includes('notice: catalog/hello holds the installer of v1.2.3 by octomation/install-action@v0.2.0, newer than octomation/install-action@v0.1.0; nothing to do. The input since v1.0.0 is not applied: publish v1.2.3 with octomation/install-action@v0.2.0 or a newer version to apply it'))
})

test('an older release than the catalog installs is a backport: nothing written', async () => {
  await run()
  gh.release(SOURCE, 'v1.2.2', releaseFiles())
  // its metadata says v1.2.3: the dist of another release
  await assert.rejects(run({ sourceTag: 'v1.2.2' }), /metadata.json is of v1\.2\.3, not v1\.2\.2/)
  gh.release(SOURCE, 'v1.2.2', retagged('v1.2.2'))
  const commits = gh.commits.length
  const out = await run({ sourceTag: 'v1.2.2' })
  assert.equal(out.decision, 'backport')
  assert.equal(gh.commits.length, commits)
  assert.ok(logs.some((l) => /already installs octomation\/hello v1\.2\.3; v1\.2\.2 is older/.test(l)))
})

test('a prerelease, by its tag or on GitHub, is skipped', async () => {
  let out = await run({ sourceTag: 'v1.2.3-rc.1' })
  assert.equal(out.decision, 'skip')
  gh.releases.clear()
  gh.release(SOURCE, TAG, releaseFiles(), { prerelease: true })
  out = await run()
  assert.equal(out.decision, 'skip')
  assert.ok(logs.some((l) => /is a prerelease on GitHub/.test(l)))
  assert.equal(gh.file(SCRIPT), null)
})

test('what the release lacks is refused before anything is written', async () => {
  gh.releases.clear()
  await assert.rejects(run(), /no published release v1\.2\.3; run the installer job after GoReleaser/)
  gh.release(SOURCE, TAG, releaseFiles(), { draft: true })
  await assert.rejects(run(), /no published release/)
  gh.release(SOURCE, TAG, releaseFiles({ 'artifacts.json': null }))
  await assert.rejects(run(), /the release has no artifacts\.json; set release\.include_meta: true/)
  gh.release(SOURCE, TAG, releaseFiles({ 'hello-v1.2.3-linux-armv7.tar.gz': null }))
  await assert.rejects(run(), /the release has no hello-v1\.2\.3-linux-armv7\.tar\.gz; the installer would download nothing/)
  gh.release(SOURCE, TAG, releaseFiles({ 'artifacts.json': '{' }))
  await assert.rejects(run(), /artifacts\.json is not JSON/)
  assert.equal(gh.commits.length, 1)
})

test('the dist input reads the metadata from a directory instead of the release', async () => {
  gh.releases.clear()
  gh.release(SOURCE, TAG, releaseFiles({ 'metadata.json': null, 'artifacts.json': null }))
  const out = await run({ dist: DIST })
  assert.equal(out.decision, 'publish')
})

// --- D8: the configuration, on both publication paths --------------------------------

// distOf writes a dist directory of release files: their metadata.json and
// artifacts.json, and config.yaml, the fixture's as GoReleaser wrote it
// unless given
const DIST_CONFIG = readFileSync(join(DIST, 'config.yaml'), 'utf8')
function distOf(files, config = DIST_CONFIG) {
  const dir = scratch('dist-')
  for (const f of ['metadata.json', 'artifacts.json']) writeFileSync(join(dir, f), files.get(f))
  if (config !== null) writeFileSync(join(dir, 'config.yaml'), config)
  return dir
}
const configReads = () => gh.requests.filter((r) => r.url.startsWith(`/repos/${SOURCE}/contents/`)).map((r) => decodeURIComponent(r.url))

test('D8: without dist the configuration is read at the tag, the first of the names GoReleaser looks for, or the config input', async () => {
  await run({ dryRun: true })
  assert.deepEqual(configReads(), [`/repos/${SOURCE}/contents/.goreleaser.yml?ref=v1.2.3`])
  gh.requests.length = 0
  gh.tree(SOURCE, TAG, { 'goreleaser.yaml': CONFIG })
  await run({ dryRun: true })
  assert.deepEqual(configReads().map((u) => u.split('/contents/')[1]), ['.goreleaser.yml?ref=v1.2.3', '.goreleaser.yaml?ref=v1.2.3', 'goreleaser.yml?ref=v1.2.3', 'goreleaser.yaml?ref=v1.2.3'])
  gh.tree(SOURCE, TAG, { 'build/release.yml': CONFIG })
  assert.equal((await run({ dryRun: true, config: 'build/release.yml' })).decision, 'publish')
  await assert.rejects(run(), /octomation\/hello v1\.2\.3: no GoReleaser configuration \(\.goreleaser\.yml, \.goreleaser\.yaml, goreleaser\.yml, goreleaser\.yaml\); set the input config to its path, or pass the dist input/)
  await assert.rejects(run({ config: 'nope.yml' }), /octomation\/hello v1\.2\.3: no nope\.yml; set the input config/)
  await assert.rejects(run({ config: 'x.yml', dist: DIST }), (err) => err instanceof UsageError && /with dist the action reads the config\.yaml GoReleaser wrote there/.test(err.message))
  assert.equal(gh.commits.length, 1)
})

test('D8: with dist, config.yaml of the dist; the repository is not read', async () => {
  const out = await run({ dist: distOf(releaseFiles()) })
  assert.equal(out.decision, 'publish')
  assert.deepEqual(configReads(), [])
  await assert.rejects(run({ dist: distOf(releaseFiles(), null) }), /config\.yaml: not found; GoReleaser v2 writes it beside metadata\.json/)
})

test('D8: with dist, the D4 cases: unchanged, repair, backport, retry', async () => {
  const dist = distOf(releaseFiles())
  assert.equal((await run({ dist })).decision, 'publish')
  const pair = [gh.file(RECORD), gh.file(SCRIPT)]
  assert.equal((await run({ dist })).decision, 'unchanged')
  // repair: the installer went missing
  gh.push({ [SCRIPT]: null }, 'lost')
  assert.equal((await run({ dist })).decision, 'publish')
  assert.deepEqual([gh.file(RECORD), gh.file(SCRIPT)], pair)
  // backport: an older release, published late
  gh.release(SOURCE, 'v1.2.2', retagged('v1.2.2'))
  const commits = gh.commits.length
  assert.equal((await run({ dist: distOf(retagged('v1.2.2')), sourceTag: 'v1.2.2' })).decision, 'backport')
  assert.equal(gh.commits.length, commits)
  // retry: main moves before the commit of a newer action
  gh.moveBeforeCommit = 2
  assert.equal((await run({ dist, publisher: 'octomation/install-action@v0.1.1' })).decision, 'publish')
  assert.equal(installer().generator, 'octomation/install-action@v0.1.1')
  assert.deepEqual(configReads(), [])
})

test('D8: without dist, the same: the configuration is read again on each run', async () => {
  assert.equal((await run()).decision, 'publish')
  assert.equal((await run()).decision, 'unchanged')
  gh.push({ [SCRIPT]: null }, 'lost')
  assert.equal((await run()).decision, 'publish')
  gh.release(SOURCE, 'v1.2.2', retagged('v1.2.2'))
  assert.equal((await run({ sourceTag: 'v1.2.2' })).decision, 'backport')
  gh.moveBeforeCommit = 2
  assert.equal((await run({ publisher: 'octomation/install-action@v0.1.1' })).decision, 'publish')
  assert.equal(configReads().length, 5)
})

test('D8: a release decides nothing: a template in skip or checksum.disable is refused at either tag, on both paths', async () => {
  const skip = CONFIG.replace('    id: helper\n', `    id: helper\n    skip: '{{ eq .Version "1.2.3" }}'\n`)
  const disable = CONFIG.replace('checksum:\n', `checksum:\n  disable: '{{ eq .Version "9.9.9" }}'\n`)
  assert.notEqual(skip, CONFIG)
  assert.notEqual(disable, CONFIG)
  for (const [config, re] of [
    [skip, /builds\[1\]\.skip: .* is a template; the action reads a plain value here, so that a release decides nothing/],
    [disable, /checksum\.disable: .* is a template/],
  ]) {
    // at v1.3.0 the helper is built, and the witness of the release matches
    for (const tag of ['v1.2.3', 'v1.3.0']) {
      const files = retagged(tag)
      files.config = config
      gh.release(SOURCE, tag, files)
      await assert.rejects(run({ sourceTag: tag }), re, `${tag} without dist`)
      await assert.rejects(run({ sourceTag: tag, dist: distOf(files, config) }), re, `${tag} with dist`)
    }
  }
  assert.equal(gh.commits.length, 1)
})

test('D8: the witness of the release refuses a configuration GoReleaser did not run with', async () => {
  const files = releaseFiles()
  files.config = CONFIG.replace('wrap_in_directory: true', 'wrap_in_directory: false')
  gh.release(SOURCE, TAG, files)
  await assert.rejects(run(), /\.goreleaser\.yml does not describe v1\.2\.3: darwin\/amd64: the configuration gives no directory, GoReleaser built the directory hello-v1\.2\.3-darwin-amd64$/)
  assert.equal(gh.commits.length, 1)
})

test('D8: the version is the tag\'s: a snapshot, a prefixed tag and another version are refused on both paths', async () => {
  for (const meta of [{ version: '1.2.4-SNAPSHOT-abc1234' }, { tag: 'hello-v1.2.3', version: '1.2.3' }, { version: '1.2.0' }]) {
    const files = releaseFiles({ 'metadata.json': JSON.stringify({ ...META, ...meta }) })
    gh.release(SOURCE, TAG, files)
    await assert.rejects(run(), /is not the version of/, JSON.stringify(meta))
    await assert.rejects(run({ dist: distOf(files) }), /is not the version of/, JSON.stringify(meta))
  }
  assert.equal(gh.commits.length, 1)
})

test('a dry run decides and logs the diff, and writes nothing', async () => {
  const out = await run({ dryRun: true })
  assert.equal(out.decision, 'publish')
  assert.equal(out.changed, false)
  assert.equal(gh.commits.length, 1)
  assert.ok(logs.some((l) => l.startsWith('catalog/hello/install.sh:\n+ #!/bin/sh')))
  assert.ok(logs.includes('decision: publish (dry run, nothing written)'))
})

test('main moving meanwhile is retried, up to five attempts', async () => {
  gh.moveBeforeCommit = 2
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(gh.file('dist/other'), '#!/bin/sh\n', 'the concurrent commit stays')
  assert.ok(logs.some((l) => /main moved while publishing \(attempt 2\)/.test(l)))
  gh.moveBeforeCommit = 5
  gh.variables = [registry({ hello: SOURCE_ID, 'hello-again': SOURCE_ID })]
  gh.scope.add('hello-again')
  await assert.rejects(run({ name: 'hello-again' }), /kept moving; 5 attempts failed/)
})

test('usage errors: the caller, the catalog, the name, the tag', async () => {
  for (const [o, re] of [
    [{ callerRepository: 'nope' }, /caller repository nope/],
    [{ catalog: 'a/b/c' }, /catalog-repository a\/b\/c/],
    [{ catalog: '' }, /catalog-repository is required/],
    [{ name: 'A' }, /kebab-case/],
    [{ sourceTag: 'main' }, /release tags look like vX\.Y\.Z/],
  ]) {
    await assert.rejects(run(o), (err) => err instanceof UsageError && re.test(err.message), String(re))
  }
})

test('the name defaults to the repository name in kebab-case', async () => {
  const meta = readFileSync(join(DIST, 'metadata.json'))
  gh.release('octomation/Hello_World', TAG, new Map([...releaseFiles(), ['metadata.json', meta]]))
  gh.repo('octomation/Hello_World', { id: 77 })
  gh.variables = [registry({ hello: SOURCE_ID, 'hello-world': 77 })]
  gh.scope.add('hello-world')
  const out = await run({ callerRepository: 'octomation/Hello_World' })
  assert.equal(out.name, 'hello-world')
})

test('diff marks the changed lines', () => {
  assert.equal(diff('a\nb\n', 'a\nc\n'), '  a\n+ c\n- b\n  ')
})

test('the Source trailer falls back to the commit of the tag on GitHub', async () => {
  gh.release(SOURCE, TAG, releaseFiles({ 'metadata.json': JSON.stringify({ ...META, commit: '' }) }))
  await run()
  const sha = sha1(`${SOURCE}@${TAG}`)
  assert.match(gh.head().message, new RegExp(`\nSource: octomation/hello@${sha}\n`))
  assert.equal(JSON.parse(gh.file(RECORD)).sha, sha)
})

// --- the gate ----------------------------------------------------------------------

test('a name the catalog does not admit is refused with the command that admits it', async () => {
  gh.variables = [registry({ other: 1 })]
  const re = /octolab\/install does not admit hello from octomation\/hello\. The owner of octolab admits it: id="\$\(gh api repos\/octomation\/hello -q \.id\)" && v="\$\(gh variable get PUB_INSTALL --org octolab\)" && .* gh api -X PATCH orgs\/octolab\/actions\/variables\/PUB_INSTALL -f value="\$v" && .*\. Then run the job again\.$/
  await assert.rejects(run(), (err) => err instanceof RefusedError && re.test(err.message))
  await assert.rejects(run({ dryRun: true }), re)
  assert.equal(gh.commits.length, 1)
})

test('a name admitted for another repository is refused', async () => {
  gh.variables = [registry({ hello: SOURCE_ID + 1 })]
  await assert.rejects(run(), /octolab\/install admits hello for another repository, not octomation\/hello; set the name input to another name/)
  assert.equal(gh.commits.length, 1)
})

test('without PUB_INSTALL the catalog admits nothing; the refusal starts the registry', async () => {
  gh.variables = [{ name: 'PUB_HELLO', value: 'hello=octomation/hello' }]
  await assert.rejects(run(), /octolab\/install has no PUB_INSTALL shared with it, so it admits no installer\. If octolab has PUB_INSTALL, its owner shares it with the catalog: gh api -X PUT orgs\/octolab\/actions\/variables\/PUB_INSTALL\/repositories\/\$\(gh api repos\/octolab\/install -q \.id\)\. If it has none, the owner creates it with the first installer: id=.* gh api -X POST orgs\/octolab\/actions\/variables -f name=PUB_INSTALL .*-f visibility=selected -F "selected_repository_ids\[\]=\$cid" .*\. Then run the job again\.$/s)
})

test('a broken PUB_INSTALL refuses with a fixed message that never shows its value', async () => {
  for (const [value, re] of [
    ['{"hello": ', /PUB_INSTALL is not valid JSON; the owner of octolab fixes the variable$/],
    ['["hello"]', /PUB_INSTALL is not a JSON object of installer name to repository id/],
    [`{"hello": "${SOURCE_ID}"}`, /PUB_INSTALL holds a value that is not a repository id/],
  ]) {
    gh.variables = [{ name: 'PUB_INSTALL', value }]
    await assert.rejects(run(), (err) => re.test(err.message) && !err.message.includes(value), String(re))
  }
})

test('the gate reads the pages of the variables with the catalog token until it finds PUB_INSTALL', async () => {
  gh.variables = [...Array.from({ length: 30 }, (_, i) => ({ name: `PUB_T${i}`, value: 'x' })), registry()]
  assert.equal((await run()).decision, 'publish')
  const reads = gh.requests.filter((r) => r.url.startsWith(`/repos/${CATALOG}/actions/organization-variables`))
  assert.deepEqual(reads.map((r) => new URL(`http://x${r.url}`).searchParams.get('page')), ['1', '2'])
  assert.ok(reads.every((r) => r.authorization === 'Bearer catalog-token'))
})

test('a gate that cannot be read refuses: nothing unchecked is written', async () => {
  for (const [status, re] of [
    [401, /^octolab\/install: the token cannot read the organization variables shared with it \(401\); grant the App the repository permission Variables: read/],
    [403, /\(403\); grant the App the repository permission Variables: read and mint the token without permission-\* inputs/],
    [404, /^octolab\/install: the organization variables are not readable \(404\); the catalog must belong to an organization, with the App installed on it/],
    [500, /^octolab\/install: the organization variables could not be read \(500\); run the job again$/],
  ]) {
    gh.variables = status
    await assert.rejects(run(), (err) => err instanceof RefusedError && re.test(err.message), String(status))
  }
  assert.equal(gh.commits.length, 1)
})

test('the repository id comes from GitHub and must be the one the workflow runs in', async () => {
  await assert.rejects(run({ repositoryId: '42' }), new RegExp(`octomation/hello has id ${SOURCE_ID}, but the workflow runs in repository 42`))
  assert.equal((await run({ repositoryId: String(SOURCE_ID) })).decision, 'publish')
  gh.repos.clear()
  await assert.rejects(run(), /octomation\/hello: the repository is not readable with the github-token/)
})

// --- the record ---------------------------------------------------------------------

test('the record: the card of the repository, the release, its platforms and commands', async () => {
  const out = await run()
  const binaries = gh.file(SCRIPT).split('\n')[1].replace(/^# Installs (.*) from the GitHub releases of .*$/, '$1').split(', ').sort()
  assert.deepEqual(record(), {
    schema: 1,
    name: 'hello',
    project: { title: null, emoji: '👋', about: 'Says hello from the command line', url: 'https://hello.octolab.org/' },
    repository: SOURCE,
    repository_id: SOURCE_ID,
    tag: TAG,
    since: TAG,
    sha: META.commit,
    published_at: '2026-12-03T10:20:30Z',
    platforms: out.platforms.split(' ').sort(),
    binaries,
    checksum: 'sha256',
    layout: layoutOf(await fixtureModel()),
    script: 'install.sh',
    links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3' },
    publisher: 'octomation/install-action@v0.1.0',
  })
  assert.ok(gh.file(RECORD).includes('"emoji": "\\ud83d\\udc4b"'), 'everything past ASCII escaped')
  assert.ok(gh.file(RECORD).endsWith('}\n'))
  // the card is read with the token that reads the release
  assert.ok(gh.requests.some((r) => r.url === `/repos/${SOURCE}` && r.authorization === 'Bearer source-token'))
})

test('the card takes what the repository has', async () => {
  for (const [repo, project, warning] of [
    [{ description: 'Says hello', homepage: 'http://hello.example/' }, { title: null, emoji: null, about: 'Says hello', url: null }, 'warning: octomation/hello: the homepage "http://hello.example/" is not an https URL with a host and plain characters; the record goes without one'],
    [{ description: '#️⃣ Says hello', homepage: 'https://h/"><script>' }, { title: null, emoji: null, about: '#️⃣ Says hello', url: null }, 'warning: octomation/hello: the homepage "https://h/\\"><script>" is not an https URL with a host and plain characters; the record goes without one'],
    [{ description: 'Says hello', homepage: 'https:///hello' }, { title: null, emoji: null, about: 'Says hello', url: null }, 'warning: octomation/hello: the homepage "https:///hello" is not an https URL with a host and plain characters; the record goes without one'],
    [{ description: 'Says hello', homepage: 'https://hello.example:99999/' }, { title: null, emoji: null, about: 'Says hello', url: null }, 'warning: octomation/hello: the homepage "https://hello.example:99999/" is not an https URL with a host and plain characters; the record goes without one'],
    [{ description: 'Says hello', homepage: 'https://hello.example' }, { title: null, emoji: null, about: 'Says hello', url: 'https://hello.example' }],
    [{ description: '', homepage: '' }, { title: null, emoji: null, about: null, url: null }],
    [{ description: '👋🏽  Says   hello ', homepage: null }, { title: null, emoji: '👋🏽', about: 'Says hello', url: null }],
    [{ description: '🇺🇳🇺🇳🇺🇳 Says hello', homepage: null }, { title: null, emoji: '🇺🇳', about: '🇺🇳🇺🇳 Says hello', url: null }],
  ]) {
    gh.repos.clear()
    gh.repo(SOURCE, repo)
    gh.commits.splice(1)
    logs.length = 0
    await run()
    assert.deepEqual(JSON.parse(gh.file(RECORD)).project, project, JSON.stringify(repo))
    assert.deepEqual(warnings(), warning ? [warning] : [])
  }
})

test('a release without its publication time is refused', async () => {
  gh.release(SOURCE, TAG, releaseFiles(), { publishedAt: null })
  await assert.rejects(run(), /octomation\/hello v1\.2\.3: the release has no publication time/)
})

test('an installer without its record gets its record alone', async () => {
  await run()
  gh.push({ [RECORD]: null }, 'the record goes')
  logs.length = 0
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.ok(logs.some((l) => l.startsWith(`${RECORD}:\n+ {`)))
  assert.ok(!logs.some((l) => l.startsWith(`${SCRIPT}:`)), 'the installer stays')
  // and then there is nothing to write
  const again = await run()
  assert.equal(again.decision, 'unchanged')
  assert.ok(logs.includes('catalog/hello already holds this installer and its record'))
})

test('D4: an unreadable record is replaced, whatever is next to it', async () => {
  for (const bytes of ['{ "schema": 1, "name": "hello", "hub": {} }\n', '{', '[]']) {
    gh.push({ [RECORD]: bytes, [SCRIPT]: '#!/bin/sh\necho hand-written\n' }, 'a record of another shape')
    logs.length = 0
    const out = await run()
    assert.equal(out.decision, 'publish', bytes)
    assert.equal(record().repository_id, SOURCE_ID)
    assert.equal(installer().source, SOURCE)
    assert.ok(logs.includes('notice: catalog/hello holds no readable record; this run replaces what is there'))
  }
})

test('a dry run logs the record and writes nothing', async () => {
  const out = await run({ dryRun: true })
  assert.equal(out.decision, 'publish')
  assert.equal(gh.commits.length, 1)
  assert.ok(logs.some((l) => l.startsWith(`${RECORD}:\n+ {\n+   "schema": 1,\n+   "name": "hello",`)))
})

test('a record the schema refuses is never written', async () => {
  // a cue that refuses every record, as the schema would refuse a bug
  const cue = join(scratch('cue-'), 'cue')
  // it reads the configuration as the real one does
  writeFileSync(cue, `#!/bin/sh\n[ "$1" = export ] && exec '${await realCue()}' "$@"\necho "#Record.publisher: invalid value" >&2\nexit 1\n`, { mode: 0o755 })
  const out = publish(opts(), { ...deps(), cue: async () => cue })
  await assert.rejects(out, (err) => err instanceof RefusedError && err.message === 'the record of hello does not pass schema/install.cue:\n#Record.publisher: invalid value')
  assert.equal(gh.commits.length, 1)
})

// --- the address ----------------------------------------------------------------

test('the installer names no address: its bytes are the same whatever the catalog', async () => {
  await run()
  const here = gh.file(SCRIPT)
  assert.doesNotMatch(here, /install\.octolab\.org|raw\.githubusercontent|octolab\/install/)
  assert.equal(here, render(await fixtureModel(), { repository: SOURCE, name: 'hello', generator: 'octomation/install-action@v0.1.0' }), 'what render prints')
  // another catalog, of another organization
  const other = new FakeGitHub({ catalog: 'example/tools' })
  await other.listen()
  try {
    other.release(SOURCE, TAG, releaseFiles())
    other.repo(SOURCE)
    other.variables = [registry()]
    const out = await publish(opts({ catalog: 'example/tools' }), { ...deps(), ...other.clients() })
    assert.equal(out.decision, 'publish')
    assert.equal(other.file(SCRIPT), here)
    assert.deepEqual(other.violations, [])
  } finally {
    other.close()
  }
  // the catalog repository itself is never read
  assert.ok(!gh.requests.some((r) => r.url.split('?')[0] === `/repos/${CATALOG}`))
})

// --- D1 and I3: the action's own directory --------------------------------------------

test('I3: the fake refuses and keeps a request to the catalog outside the directory', async () => {
  const { catalogClient } = gh.clients()
  await assert.rejects(catalogClient.rest('GET', `/repos/${CATALOG}/contents/dist/hello?ref=main`), /403/)
  await assert.rejects(catalogClient.rest('GET', `/repos/${CATALOG}`), /403/)
  await assert.rejects(catalogClient.rest('GET', `/repos/${CATALOG}/contents/catalog/hello-world/index.json?ref=main`), /403/)
  assert.deepEqual(gh.violations, ['GET dist/hello', `GET /repos/${CATALOG}`, 'GET catalog/hello-world/index.json'])
  gh.violations.length = 0
})

test('I3: a publication reads the ref, the variables and catalog/<name>/, and nothing else of the catalog', async () => {
  gh.push({ 'dist/hello': '#!/bin/sh\n', 'catalog/hello-world/index.json': '{}\n', 'README.md': '# catalog\n' }, 'the hub\'s own files')
  await run()
  await run()
  const catalog = gh.requests.filter((r) => r.url.startsWith(`/repos/${CATALOG}`)).map((r) => new URL(`http://x${r.url}`).pathname.slice(`/repos/${CATALOG}`.length))
  assert.ok(catalog.length)
  for (const path of catalog) assert.match(path, /^(\/git\/ref\/heads\/main|\/actions\/organization-variables|\/contents\/catalog\/hello(\/index\.json|\/install\.sh)?)$/, path)
  assert.equal(gh.file('dist/hello'), '#!/bin/sh\n', 'a file of the hub stays')
})

test('D1: a stray file in the directory is deleted in the commit that writes the pair', async () => {
  await run()
  gh.push({ 'catalog/hello/icon.svg': '<svg/>', 'catalog/hello/og/og.png': 'png', 'catalog/hello-world/index.json': '{}\n' }, 'v0.2.0 left these')
  gh.scope.add('hello-world')
  logs.length = 0
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.deepEqual(files(), ['catalog/hello-world/index.json', 'catalog/hello/index.json', 'catalog/hello/install.sh', 'dist/index.html'])
  assert.ok(logs.includes('catalog/hello/icon.svg: deleted, a file the contract does not name'))
  assert.ok(logs.includes('catalog/hello/og/og.png: deleted, a file the contract does not name'))
  assert.ok(warnings().some((w) => /catalog\/hello is not a whole pair: catalog\/hello\/icon\.svg: a file the contract does not name/.test(w)))
  // the pair itself did not change: the commit only deletes
  assert.equal(gh.commits.length, 4)
  assert.equal((await run()).decision, 'unchanged')
})

test('D1: a file where the directory should be is refused', async () => {
  gh.push({ 'catalog/hello': 'x' })
  await assert.rejects(run(), /octolab\/install: catalog\/hello is not a directory; a maintainer has to look at it/)
})

// --- D4: one owner of a name, the gate; then the pair -------------------------------------

const OTHER = 'octolab/other'
// publishOther publishes tag of another repository under the name hello, as
// PUB_INSTALL allowed it before it gave hello to SOURCE
async function publishOther(tag, files = retagged(tag)) {
  gh.release(OTHER, tag, files)
  gh.repo(OTHER, { id: 5 })
  gh.variables = [registry({ hello: 5 })]
  assert.equal((await run({ callerRepository: OTHER, sourceTag: tag, name: 'hello' })).decision, 'publish')
  gh.variables = [registry()]
  logs.length = 0
}

test('D4: a record of another repository id is replaced, even of a newer tag', async () => {
  await publishOther('v9.0.0')
  assert.equal(record().repository_id, 5)
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(record().repository_id, SOURCE_ID)
  assert.equal(record().tag, TAG)
  assert.equal(installer().source, SOURCE)
  assert.ok(logs.includes(`notice: catalog/hello holds the installer of ${OTHER} (repository 5); octolab/install admits hello for octomation/hello now, so this run replaces it`))
})

test('D4: a renamed or moved repository keeps its directory: the record holds its id', async () => {
  await run()
  const moved = 'octolab/hello'
  gh.release(moved, 'v1.2.4', retagged('v1.2.4'))
  gh.repo(moved)
  const out = await run({ callerRepository: moved, sourceTag: 'v1.2.4', name: 'hello' })
  assert.equal(out.decision, 'publish')
  assert.equal(installer().source, moved)
  assert.equal(record().repository, moved)
  assert.ok(!logs.some((l) => /holds the installer of/.test(l)))
})

test('D4: a missing installer next to an equal record is written', async () => {
  await run()
  gh.push({ [SCRIPT]: null }, 'the installer goes')
  logs.length = 0
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.ok(gh.file(SCRIPT))
  assert.ok(logs.some((l) => l.startsWith(`${SCRIPT}:\n+ #!/bin/sh`)))
  assert.ok(!logs.some((l) => l.startsWith(`${RECORD}:`)), 'the record stays')
  assert.ok(warnings().some((w) => /^warning: catalog\/hello is not a whole pair: catalog\/hello: no install\.sh\. This run writes it again$/.test(w)))
})

test('D4: unchanged only byte for byte: an equal record in other bytes is written again', async () => {
  await run()
  gh.push({ [RECORD]: `${JSON.stringify(record())}\n` }, 'the same record, compact')
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(gh.file(RECORD), canonical(record()))
  assert.equal((await run()).decision, 'unchanged')
})

test('D4: a title written by hand into a record of the action is another record: the next publication writes null again', async () => {
  await run()
  const titled = record()
  titled.project.title = 'Hello World'
  gh.push({ [RECORD]: canonical(titled) }, 'a title by hand')
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(record().project.title, null)
  assert.deepEqual(warnings(), [], 'a whole pair: no repair, just another record')
})

test('D4: a damaged pair of a newer action is written again, with a warning', async () => {
  await run({ publisher: 'octomation/install-action@v0.2.0' })
  gh.push({ 'catalog/hello/notes.md': 'x' }, 'a stray file')
  logs.length = 0
  const out = await run({ publisher: 'octomation/install-action@v0.1.0' })
  assert.equal(out.decision, 'publish')
  assert.equal(installer().generator, 'octomation/install-action@v0.1.0')
  assert.equal(gh.file('catalog/hello/notes.md'), null)
  assert.ok(warnings().some((w) => /catalog\/hello is not a whole pair: .*notes\.md.*\. This run writes it again, and replaces the work of octomation\/install-action@v0\.2\.0$/.test(w)))
})

test('D4: a damaged pair under a newer tag fails: rerun the release of that tag', async () => {
  gh.release(SOURCE, 'v1.2.4', retagged('v1.2.4'))
  await run({ sourceTag: 'v1.2.4' })
  gh.push({ [SCRIPT]: null }, 'the installer goes')
  const commits = gh.commits.length
  await assert.rejects(run(), (err) => err instanceof RefusedError && /^catalog\/hello holds the record of v1\.2\.4, newer than v1\.2\.3, and the pair is not whole: catalog\/hello: no install\.sh\. This run cannot make the installer of v1\.2\.4: rerun the release of v1\.2\.4$/.test(err.message))
  assert.equal(gh.commits.length, commits)
  // the rerun of v1.2.4 repairs it
  assert.equal((await run({ sourceTag: 'v1.2.4' })).decision, 'publish')
  assert.equal((await run()).decision, 'backport')
})

test('D4: the gate is read again at each attempt: one that changes between two refuses', async () => {
  gh.moveBeforeCommit = 1
  gh.onMove = () => (gh.variables = [registry({ hello: 5 })])
  await assert.rejects(run(), /octolab\/install admits hello for another repository, not octomation\/hello/)
  assert.equal(gh.file(RECORD), null)
  const reads = gh.requests.filter((r) => r.url.startsWith(`/repos/${CATALOG}/actions/organization-variables`))
  assert.equal(reads.length, 2, 'once per attempt')
})

// --- D7: how far back an installer goes ---------------------------------------------

// publishes tag of the given files, then returns the record
async function release(tag, files, o = {}) {
  gh.release(SOURCE, tag, files)
  logs.length = 0
  const out = await run({ sourceTag: tag, ...o })
  return { out, record: record() }
}

test('D7: another checksum algorithm, or another wrapping directory, is another layout', async () => {
  const base = layoutOf(await modelOfFiles(retagged('v1.3.0')))
  for (const o of [{ algorithm: 'sha512' }, { wrap: 'hello' }, { wrap: '' }]) {
    const l = layoutOf(await modelOfFiles(variant('v1.3.0', o)))
    assert.notEqual(l, base, JSON.stringify(o))
  }
  // the version is not in the layout
  assert.equal(layoutOf(await fixtureModel()), base)
})

test('D7: the next release of the same layout keeps since; one of another layout starts it again, with a warning', async () => {
  await release('v1.0.0', retagged('v1.0.0'))
  let r = await release('v1.1.0', retagged('v1.1.0'))
  assert.equal(r.record.since, 'v1.0.0')
  assert.equal(installer().since, 'v1.0.0')
  assert.deepEqual(warnings(), [])
  for (const [tag, o] of [['v1.2.0', { algorithm: 'sha512' }], ['v1.3.0', { wrap: 'hello' }]]) {
    r = await release(tag, variant(tag, o))
    assert.equal(r.record.since, tag, JSON.stringify(o))
    assert.ok(warnings().some((w) => w.startsWith(`warning: ${tag} installs from ${tag}, no longer from `) && w.includes(' is of another layout than ')), JSON.stringify(o))
  }
})

test('D7: a release the catalog never saw ends the range', async () => {
  await release('v1.0.0', retagged('v1.0.0'))
  gh.release(SOURCE, 'v1.1.0', retagged('v1.1.0'))
  // a draft and a prerelease are not releases in between
  gh.release(SOURCE, 'v1.1.1', retagged('v1.1.1'), { draft: true })
  gh.release(SOURCE, 'v1.1.2-rc.1', retagged('v1.1.2'), { prerelease: true })
  const r = await release('v1.2.0', retagged('v1.2.0'))
  assert.equal(r.record.since, 'v1.2.0')
  assert.deepEqual(warnings(), ['warning: v1.2.0 installs from v1.2.0, no longer from v1.0.0: the catalog never saw v1.1.0, released after v1.0.0; set the input since to v1.0.0 if they keep the layout of v1.2.0'])
})

test('D7: layouts A, B, A with B never published: the claim, the late B, the correction', async () => {
  const A1 = retagged('v1.0.0')
  const B = variant('v1.1.0', { wrap: 'hello' })
  const A2 = retagged('v1.2.0')
  await release('v1.0.0', A1)
  gh.release(SOURCE, 'v1.1.0', B)
  // without a claim: since is its own tag
  let r = await release('v1.2.0', A2)
  assert.equal(r.record.since, 'v1.2.0')
  // the claim of the first tag: the project vouches for v1.1.0
  r = await release('v1.2.0', A2, { since: 'v1.0.0' })
  assert.equal(r.out.decision, 'publish')
  assert.equal(r.record.since, 'v1.0.0')
  assert.equal(installer().since, 'v1.0.0')
  // the late publication of B: the range is wrong about it, nothing is written
  const commits = gh.commits.length
  await assert.rejects(
    release('v1.1.0', B),
    (err) =>
      err instanceof RefusedError &&
      err.message === 'octolab/install: the installer of v1.2.0 says it installs from v1.0.0, and v1.1.0 is of another layout: set the input since to v1.2.0, or to a release after v1.1.0 that you vouch for, and publish v1.2.0 again',
  )
  assert.equal(gh.commits.length, commits)
  // the same tag again without a claim keeps the since it finds
  r = await release('v1.2.0', A2)
  assert.equal(r.out.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  // with the claim of the third tag: the corrected bound
  r = await release('v1.2.0', A2, { since: 'v1.2.0' })
  assert.equal(r.out.decision, 'publish')
  assert.equal(r.record.since, 'v1.2.0')
  // the installer refuses B's tag, before asking GitHub
  const script = join(scratch('since-'), 'install.sh')
  writeFileSync(script, gh.file(SCRIPT))
  let refused
  try {
    execFileSync('sh', [script, 'v1.1.0'], { env: { PATH: process.env.PATH, INSTALLER_GITHUB_URL: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
  } catch (err) {
    refused = err
  }
  assert.equal(refused?.status, 1)
  assert.equal(refused.stderr, 'hello: error: this installer installs hello from v1.2.0; older releases are at http://127.0.0.1:9/octomation/hello/releases\n')
  // and stays unchanged on the next run; B is a backport now
  assert.equal((await release('v1.2.0', A2)).out.decision, 'unchanged')
  assert.equal((await release('v1.1.0', B)).out.decision, 'backport')
})

test('D7: a name that came from another repository starts at its own tag, whatever its layout', async () => {
  await publishOther('v1.0.0')
  const r = await release('v1.2.0', retagged('v1.2.0'))
  assert.equal(r.record.since, 'v1.2.0')
  assert.deepEqual(warnings(), [])
})

test('D7: a claim is refused later than the tag, with a release in the range that lacks a file, and over a record of another layout', async () => {
  await assert.rejects(run({ since: 'v1.2.4' }), (err) => err instanceof UsageError && err.message === 'since v1.2.4 is later than v1.2.3: an installer installs from a release up to its own')
  await assert.rejects(run({ since: 'main' }), (err) => err instanceof UsageError && /since main: release tags look like vX\.Y\.Z/.test(err.message))
  await assert.rejects(run({ since: 'v1.0.0' }), /^RefusedError: since v1\.0\.0: octomation\/hello has no published stable release v1\.0\.0$|since v1\.0\.0: octomation\/hello has no published stable release v1\.0\.0/)
  const lacking = retagged('v1.1.0')
  lacking.delete('hello-v1.1.0-linux-arm64.tar.gz')
  gh.release(SOURCE, 'v1.0.0', retagged('v1.0.0'))
  gh.release(SOURCE, 'v1.1.0', lacking)
  await assert.rejects(run({ since: 'v1.0.0' }), (err) => err.message === 'since v1.0.0: octomation/hello v1.1.0 has no hello-v1.1.0-linux-arm64.tar.gz, which the installer of v1.2.3 would ask for; set since to a release after v1.1.0')
  assert.equal(gh.commits.length, 1)
  // over a record of another layout, not older than the claim
  gh.releases.clear()
  await release('v1.0.0', retagged('v1.0.0'))
  await release('v1.1.0', variant('v1.1.0', { algorithm: 'sha512' }))
  gh.release(SOURCE, 'v1.2.0', retagged('v1.2.0'))
  await assert.rejects(run({ sourceTag: 'v1.2.0', since: 'v1.0.0' }), (err) => err.message === 'since v1.0.0: the installer of v1.1.0 in catalog/hello is of another layout than v1.2.0, and v1.1.0 is not older than v1.0.0; set since to a release after v1.1.0')
  // a claim after it is the project's word
  const r = await release('v1.2.0', retagged('v1.2.0'), { since: 'v1.2.0' })
  assert.equal(r.record.since, 'v1.2.0')
})
