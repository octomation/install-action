// The publication against a fake GitHub over HTTP: the source release with
// its metadata and its repository, the catalog's main branch and the
// organization variable PUB_INSTALL shared with it, and every decision. The
// record is checked with the real cue against schema/install.cue.

import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

import { RefusedError, UsageError } from '../scripts/artifacts.mjs'
import { header } from '../scripts/installer.mjs'
import { compareVersions, diff, parseVersion, publish } from '../scripts/publish.mjs'
import { CATALOG, DIST, FakeGitHub, registry, scratch, sha1, SOURCE, SOURCE_ID, TAG } from './fake.mjs'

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

// a release of the fixture under another tag: its files and metadata renamed
const retagged = (tag) => {
  const v = tag.slice(1)
  const files = new Map([...releaseFiles()].map(([k, b]) => [k.split('1.2.3').join(v), k.endsWith('.json') ? Buffer.from(b.toString().split('1.2.3').join(v)) : b]))
  files.set('metadata.json', Buffer.from(JSON.stringify({ ...META, tag, version: v })))
  return files
}

beforeEach(() => {
  gh.releases.clear()
  gh.release(SOURCE, TAG, releaseFiles())
  gh.repos.clear()
  gh.site()
  gh.repo(SOURCE)
  gh.trees.clear()
  gh.commits.splice(1)
  gh.commits[0].files = new Map([['dist/index.html', '<html></html>\n']])
  gh.variables = [registry()]
  gh.moveBeforeCommit = 0
  gh.requests.length = 0
  logs.length = 0
})

test('parseVersion and compareVersions read stable tags only', () => {
  assert.deepEqual(parseVersion('v1.2.3'), [1n, 2n, 3n])
  for (const t of ['1.2.3', 'v1.2', 'v1.2.3-rc1', 'v01.2.3', '']) assert.equal(parseVersion(t), null, t)
  assert.equal(compareVersions('v1.10.0', 'v1.9.9'), 1)
  assert.equal(compareVersions('v1.2.3', 'v1.2.3'), 0)
  assert.equal(compareVersions('v0.9.0', 'v1.0.0'), -1)
})

test('a new installer: one commit with dist/<name>, the release and the publisher in its message', async () => {
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(out.changed, true)
  assert.equal(out.name, 'hello')
  assert.equal(out['script-path'], 'dist/hello')
  assert.equal(out['script-url'], 'https://install.octolab.org/hello')
  assert.equal(out['catalog-commit'], gh.head().oid)
  assert.equal(out.platforms, 'darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 linux/armv6 linux/armv7 windows/amd64')
  const script = gh.file('dist/hello')
  assert.deepEqual(header(script), { kind: 'install-action', source: SOURCE, version: TAG, generator: 'octomation/install-action@v0.1.0' })
  assert.equal(gh.file('dist/index.html'), '<html></html>\n', 'nothing else changes')
  assert.equal(gh.head().message, `chore(hello): install v1.2.3\n\nPlatforms: ${out.platforms}\nSource: octomation/hello@${META.commit}\nPublisher: octomation/install-action@v0.1.0`)
  assert.ok(gh.file(RECORD), 'the record in the same commit')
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
  assert.equal(header(gh.file('dist/hello')).generator, 'octomation/install-action@v0.1.1')
})

test('the same release from an older action keeps the newer installer', async () => {
  await run({ publisher: 'octomation/install-action@v0.2.0' })
  const commits = gh.commits.length
  const out = await run({ publisher: 'octomation/install-action@v0.1.0' })
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  assert.equal(header(gh.file('dist/hello')).generator, 'octomation/install-action@v0.2.0')
  assert.equal(JSON.parse(gh.file(RECORD)).publisher, 'octomation/install-action@v0.2.0', 'and its record')
  assert.ok(logs.some((l) => /by octomation\/install-action@v0\.2\.0, newer than octomation\/install-action@v0\.1\.0/.test(l)))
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

test('a godownloader script of the same repository is replaced', async () => {
  const legacy = readFileSync(new URL('./fixtures/godownloader.sh', import.meta.url), 'utf8').replace('OWNER=octomation\nREPO="maintainer"', 'OWNER=octomation\nREPO="hello"')
  gh.push({ 'dist/hello': legacy })
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.ok(logs.some((l) => /dist\/hello is a godownloader script; replacing it/.test(l)))
  assert.equal(header(gh.file('dist/hello')).kind, 'install-action')
})

test('an installer of another repository is refused', async () => {
  gh.variables = [registry({ hello: SOURCE_ID, 'hello-world': SOURCE_ID })]
  gh.push({ 'dist/hello': readFileSync(new URL('./fixtures/godownloader.sh', import.meta.url), 'utf8') })
  await assert.rejects(run(), (err) => err instanceof RefusedError && /dist\/hello installs octomation\/maintainer, not octomation\/hello; set the name input/.test(err.message))
  // and under its own name it publishes
  const out = await run({ name: 'hello-world' })
  assert.equal(out.decision, 'publish')
  assert.ok(gh.file('dist/hello-world'))
})

test('a hand-written file under the name is refused', async () => {
  gh.push({ 'dist/hello': '#!/bin/sh\necho hand-written\n' })
  await assert.rejects(run(), /dist\/hello was not generated for octomation\/hello; a maintainer has to look at it/)
})

test('a directory under the name is refused', async () => {
  gh.push({ 'dist/hello/x': 'x' })
  await assert.rejects(run(), /dist\/hello is not a file/)
})

test('a prerelease, by its tag or on GitHub, is skipped', async () => {
  let out = await run({ sourceTag: 'v1.2.3-rc.1' })
  assert.equal(out.decision, 'skip')
  gh.releases.clear()
  gh.release(SOURCE, TAG, releaseFiles(), { prerelease: true })
  out = await run()
  assert.equal(out.decision, 'skip')
  assert.ok(logs.some((l) => /is a prerelease on GitHub/.test(l)))
  assert.equal(gh.file('dist/hello'), null)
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

test('a dry run decides and logs the diff, and writes nothing', async () => {
  const out = await run({ dryRun: true })
  assert.equal(out.decision, 'publish')
  assert.equal(out.changed, false)
  assert.equal(gh.commits.length, 1)
  assert.ok(logs.some((l) => l.startsWith('dist/hello:\n+ #!/bin/sh')))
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
  await assert.rejects(run({ name: 'hello-again' }), /kept moving; 5 attempts failed/)
})

test('usage errors: the caller, the catalog, the name, the tag', async () => {
  for (const [o, re] of [
    [{ callerRepository: 'nope' }, /caller repository nope/],
    [{ catalog: 'a/b/c' }, /catalog-repository a\/b\/c/],
    [{ catalog: '' }, /catalog-repository is required/],
    [{ name: 'vendor' }, /reserved/],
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
  gh.site()
  await assert.rejects(run(), /octomation\/hello: the repository is not readable with the github-token/)
})

test('a renamed repository keeps its installer: the record holds its id', async () => {
  await run()
  // the repository moves to another owner; GitHub keeps its id
  const moved = 'octolab/hello'
  gh.release(moved, 'v1.2.4', retagged('v1.2.4'))
  gh.repo(moved)
  const out = await run({ callerRepository: moved, sourceTag: 'v1.2.4', name: 'hello' })
  assert.equal(out.decision, 'publish')
  assert.equal(header(gh.file('dist/hello')).source, moved)
  assert.equal(JSON.parse(gh.file(RECORD)).repository, moved)
  // an installer of v0.2.0, without a record: GitHub tells the old name
  gh.push({ [RECORD]: null, 'dist/hello': gh.file('dist/hello').replaceAll(moved, SOURCE) }, 'before the move')
  gh.repos.set(SOURCE.toLowerCase(), { ...gh.repos.get(moved.toLowerCase()), full_name: moved })
  assert.equal((await run({ callerRepository: moved, sourceTag: 'v1.2.4', name: 'hello' })).decision, 'publish')
  // another repository under the same name is still refused, by the gate first
  gh.release('octolab/other', TAG, releaseFiles())
  gh.repo('octolab/other', { id: 5 })
  gh.variables = [registry({ hello: 5 })]
  await assert.rejects(run({ callerRepository: 'octolab/other', name: 'hello' }), /dist\/hello installs octolab\/hello, not octolab\/other; set the name input/)
})

// --- the record ---------------------------------------------------------------------

test('the record: the card of the repository, the release, its platforms and commands', async () => {
  const out = await run()
  const record = JSON.parse(gh.file(RECORD))
  const binaries = gh.file('dist/hello').split('\n')[1].replace(/^# \S+: installs (.*) from the GitHub releases of .*$/, '$1').split(', ').sort()
  assert.deepEqual(record, {
    schema: 1,
    name: 'hello',
    project: { emoji: '👋', about: 'Says hello from the command line', url: 'https://hello.octolab.org/' },
    repository: SOURCE,
    repository_id: SOURCE_ID,
    tag: TAG,
    sha: META.commit,
    published_at: '2026-12-03T10:20:30Z',
    platforms: out.platforms.split(' ').sort(),
    binaries,
    script: 'dist/hello',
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
    [{ description: 'Says hello', homepage: 'http://hello.example/' }, { emoji: null, about: 'Says hello', url: null }, 'warning: octomation/hello: the homepage "http://hello.example/" is not a plain https URL; the record goes without one'],
    [{ description: '#️⃣ Says hello', homepage: 'https://h/"><script>' }, { emoji: null, about: '#️⃣ Says hello', url: null }, 'warning: octomation/hello: the homepage "https://h/\\"><script>" is not a plain https URL; the record goes without one'],
    [{ description: '', homepage: '' }, { emoji: null, about: null, url: null }],
    [{ description: '👋🏽  Says   hello ', homepage: null }, { emoji: '👋🏽', about: 'Says hello', url: null }],
    [{ description: '🇺🇳🇺🇳🇺🇳 Says hello', homepage: null }, { emoji: '🇺🇳', about: '🇺🇳🇺🇳 Says hello', url: null }],
  ]) {
    gh.repos.clear()
  gh.site()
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

test('an installer already in the catalog gets its record alone', async () => {
  await run()
  gh.push({ [RECORD]: null }, 'the record goes')
  logs.length = 0
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.ok(logs.some((l) => l.startsWith(`${RECORD}:\n+ {`)))
  assert.ok(!logs.some((l) => l.startsWith('dist/hello:')), 'the installer stays')
  // and then there is nothing to write
  const again = await run()
  assert.equal(again.decision, 'unchanged')
  assert.ok(logs.includes(`dist/hello already holds this installer, and ${RECORD} its record`))
})

test('a record of another shape is rewritten', async () => {
  await run()
  gh.push({ [RECORD]: '{ "schema": 1, "name": "hello", "hub": {} }\n' }, 'a hub-kit record')
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(JSON.parse(gh.file(RECORD)).repository_id, SOURCE_ID)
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
  writeFileSync(cue, '#!/bin/sh\necho "#Record.publisher: invalid value" >&2\nexit 1\n', { mode: 0o755 })
  const out = publish(opts(), { ...deps(), cue: async () => cue })
  await assert.rejects(out, (err) => err instanceof RefusedError && err.message === 'the record of hello does not pass schema/install.cue:\n#Record.publisher: invalid value')
  assert.equal(gh.commits.length, 1)
})

// --- the URL ------------------------------------------------------------------------

test('the URL is the website of the catalog, read at each publication; without one, the raw file on GitHub', async () => {
  const catalog = gh.repos.get(CATALOG)
  const website = async (homepage, o) => {
    gh.repos.set(CATALOG, { ...catalog, homepage })
    try {
      return await run(o)
    } finally {
      gh.repos.set(CATALOG, catalog)
    }
  }
  const raw = 'https://raw.githubusercontent.com/octolab/install/main/dist/hello'
  let out = await website('')
  assert.ok(logs.includes(`notice: octolab/install names no website: the installer names its raw file on GitHub, ${raw}; the owner of octolab/install sets its website to the site that serves dist/`))
  assert.equal(out['script-url'], raw)
  assert.ok(gh.file('dist/hello').includes(`curl -sSf ${raw} | sh -s --`))
  // the catalog moves its site: the next publication follows it
  out = await website('https://get.example.org/tools', { dryRun: true })
  assert.equal(out['script-url'], 'https://get.example.org/tools/hello')
  out = await website('http://get.example.org/', { dryRun: true })
  assert.equal(out['script-url'], raw)
  assert.ok(logs.includes(`warning: octolab/install: its website "http://get.example.org/" is not a plain https URL; the installer names its raw file on GitHub, ${raw}`))
})
