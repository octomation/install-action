// The publication against a fake GitHub over HTTP: the source release with
// its metadata and its card, the catalog's main branch, its tags and the
// organization variables shared with it, and every decision.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

import { RefusedError, UsageError } from '../scripts/artifacts.mjs'
import { canonical, parseRecord, parseTrailers, recordFor } from '../scripts/hub-kit.mjs'
import { header } from '../scripts/installer.mjs'
import { compareVersions, diff, parseVersion, publish } from '../scripts/publish.mjs'
import { admission, CATALOG, DIST, FakeGitHub, sha1, SOURCE, TAG } from './fake.mjs'

// the release as GoReleaser publishes it with include_meta: the metadata,
// and empty files under the names of the archives and the checksums
const artifacts = JSON.parse(readFileSync(join(DIST, 'artifacts.json'), 'utf8'))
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

// the card of the hub-kit fixtures, with its icon and a social preview
const KIT = new URL('./fixtures/hub-kit/', import.meta.url)
const CARD = JSON.parse(readFileSync(new URL('manifest.json', KIT), 'utf8'))
const ICON = readFileSync(new URL('icon.svg', KIT), 'utf8')
const png = (w, h) => {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(w, 16)
  b.writeUInt32BE(h, 20)
  return b
}
const OG = png(1200, 630)
const card = (c = CARD, files = {}, repo = SOURCE) =>
  gh.tree(repo, TAG, { '.github/card.json': JSON.stringify(c, null, 2), 'docs/public/icon.svg': ICON, 'docs/public/og.png': OG, ...files })
const warnings = () => logs.filter((l) => l.startsWith('warning: '))

beforeEach(() => {
  gh.releases.clear()
  gh.release(SOURCE, TAG, releaseFiles())
  gh.trees.clear()
  gh.commits.splice(1)
  gh.commits[0].files = new Map([['dist/index.html', '<html></html>\n']])
  gh.tags.clear()
  gh.variables = [admission('hello', SOURCE)]
  gh.moveBeforeCommit = 0
  gh.unverified = false
  gh.tagRace = null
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
  assert.match(gh.head().message, /^chore\(hello\): install v1\.2\.3\n\nPlatforms: darwin\/amd64 .*\nSource: octomation\/hello@[0-9a-f]{40}\nPublisher: octomation\/install-action@v0\.1\.0$/)
  const meta = JSON.parse(readFileSync(join(DIST, 'metadata.json'), 'utf8'))
  assert.deepEqual(parseTrailers(gh.head().message), { repository: SOURCE, sha: meta.commit, publisher: 'octomation/install-action@v0.1.0' })
  assert.ok(logs.includes('octolab/install admits hello=octomation/hello by PUB_HELLO'))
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
  assert.ok(logs.some((l) => /by octomation\/install-action@v0\.2\.0, newer than octomation\/install-action@v0\.1\.0/.test(l)))
})

test('an older release than the catalog installs is a backport: nothing written', async () => {
  await run()
  gh.release(SOURCE, 'v1.2.2', releaseFiles())
  // its metadata says v1.2.3: the dist of another release
  await assert.rejects(run({ sourceTag: 'v1.2.2' }), /metadata.json is of v1\.2\.3, not v1\.2\.2/)
  const meta = JSON.parse(readFileSync(join(DIST, 'metadata.json'), 'utf8'))
  const renamed = new Map([...releaseFiles()].map(([k, v]) => [k.split('1.2.3').join('1.2.2'), k.endsWith('.json') ? Buffer.from(v.toString().split('1.2.3').join('1.2.2')) : v]))
  renamed.set('metadata.json', Buffer.from(JSON.stringify({ ...meta, tag: 'v1.2.2', version: '1.2.2' })))
  gh.release(SOURCE, 'v1.2.2', renamed)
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
  gh.variables.push(admission('hello-world', SOURCE))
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
  gh.variables.push(admission('hello-again', SOURCE))
  await assert.rejects(run({ name: 'hello-again' }), /kept moving; 5 attempts failed/)
})

test('usage errors: the caller, the catalog, the name, the tag', async () => {
  for (const [o, re] of [
    [{ callerRepository: 'nope' }, /caller repository nope/],
    [{ catalog: 'a/b/c' }, /catalog-repository a\/b\/c/],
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
  gh.variables.push(admission('hello-world', 'octomation/Hello_World'))
  const out = await run({ callerRepository: 'octomation/Hello_World' })
  assert.equal(out.name, 'hello-world')
})

test('diff marks the changed lines', () => {
  assert.equal(diff('a\nb\n', 'a\nc\n'), '  a\n+ c\n- b\n  ')
})

// --- the gate ----------------------------------------------------------------------

test('a catalog that does not admit the publisher refuses before anything is written', async () => {
  for (const variables of [[], [{ name: 'PUB_HELLO', value: 'hello=someone/else' }], [{ name: 'OTHER', value: 'hello=octomation/hello' }]]) {
    gh.variables = variables
    await assert.rejects(run(), (err) => err instanceof RefusedError && /^octolab\/install does not admit hello=octomation\/hello\. .*PUB_HELLO = "hello=octomation\/hello"/.test(err.message))
    await assert.rejects(run({ dryRun: true }), /does not admit hello=octomation\/hello/)
  }
  assert.equal(gh.commits.length, 1)
  assert.equal(gh.tags.size, 0)
  // the value decides, without regard to case, and the variable is only a key
  gh.variables = [{ name: 'PUB_ANYTHING', value: 'Hello=Octomation/Hello' }]
  assert.equal((await run()).decision, 'publish')
})

test('the gate reads every page of the variables with the catalog token', async () => {
  gh.variables = [...Array.from({ length: 30 }, (_, i) => ({ name: `PUB_T${i}`, value: `t${i}=o/r` })), admission('hello', SOURCE)]
  assert.equal((await run()).decision, 'publish')
  const reads = gh.requests.filter((r) => r.url.startsWith(`/repos/${CATALOG}/actions/organization-variables`))
  assert.deepEqual(reads.map((r) => new URL(`http://x${r.url}`).searchParams.get('page')), ['1', '2'])
  assert.ok(reads.every((r) => r.authorization === 'Bearer catalog-token'))
})

test('a token that may not read the gate fails before anything is written', async () => {
  for (const status of [401, 403]) {
    gh.variables = status
    await assert.rejects(run(), (err) => err instanceof RefusedError && new RegExp(`^octolab/install: the token cannot read the organization variables shared with the hub \\(${status}\\)\\. Grant the App the repository permission Variables: read`).test(err.message))
  }
  assert.equal(gh.commits.length, 1)
})

test('a gate the API cannot read for another reason is a warning, never a refusal', async () => {
  for (const status of [404, 429]) {
    gh.variables = status
    logs.length = 0
    const out = await run({ name: `hello-${status}` })
    assert.equal(out.decision, 'publish')
    assert.ok(warnings().some((l) => l.startsWith(`warning: could not check that octolab/install admits hello-${status}=octomation/hello, octolab/install: `)), logs.join('\n'))
  }
})

// --- the record ---------------------------------------------------------------------

test('the record comes with the installer in one commit, from .github/card.json at the tag', async () => {
  card()
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(gh.commits.length, 2, 'one commit')
  const text = gh.file('catalog/hello/index.json')
  assert.deepEqual(parseRecord(text, { hub: 'install' }).errors, [])
  const expected = recordFor({ manifest: CARD, hub: 'install', name: 'hello', repository: SOURCE, publisher: 'octomation/install-action@v0.1.0', icon: true, og: true })
  assert.equal(text, canonical(expected))
  assert.deepEqual(JSON.parse(text).hub, { check: 'remindersctl version' }, 'the fields of hubs.install only')
  assert.equal(gh.file('catalog/hello/icon.svg'), ICON)
  assert.ok(Buffer.from(gh.file('catalog/hello/og.png')).equals(OG), 'the preview byte for byte')
  assert.deepEqual(warnings(), [])
  // the card is read with the token that reads the release, at the tag
  const read = gh.requests.find((r) => r.url.startsWith(`/repos/${SOURCE}/contents/.github/card.json`))
  assert.equal(new URL(`http://x${read.url}`).searchParams.get('ref'), TAG)
  assert.equal(read.authorization, 'Bearer source-token')
})

test('the record is the bytes of the hub-kit fixture', async () => {
  const repo = 'tact-app/reminders'
  gh.release(repo, TAG, releaseFiles())
  gh.variables = [admission('reminders', repo)]
  card(CARD, { 'docs/public/og.png': png(300, 200) }, repo)
  const out = await run({ callerRepository: repo, publisher: 'octomation/install-action@v1.2.3' })
  assert.equal(out.name, 'reminders')
  assert.equal(gh.file('catalog/reminders/index.json'), readFileSync(new URL('record-install.json', KIT), 'utf8'))
  assert.deepEqual(warnings(), [`warning: ${repo} ${TAG}: og: 300x200 is smaller than 600x315; the record goes without og.png`])
  assert.equal(gh.file('catalog/reminders/og.png'), null)
})

test('without a valid card the installer is published alone, with a warning', async () => {
  const cases = [
    [null, /^warning: octomation\/hello v1\.2\.3: no \.github\/card\.json: the installer goes without its record, and the catalog shows it from the installer alone$/],
    ['{', /\.github\/card\.json is not JSON/],
    [JSON.stringify({ ...CARD, title: '' }), /\.github\/card\.json: title is required/],
    [JSON.stringify({ ...CARD, hubs: { install: { brew: true } } }), /hubs\.install\.brew is not a field of the install hub/],
  ]
  for (const [text, re] of cases) {
    gh.trees.clear()
    if (text !== null) gh.tree(SOURCE, TAG, { '.github/card.json': text })
    gh.commits.splice(1)
    logs.length = 0
    const out = await run()
    assert.equal(out.decision, 'publish', String(re))
    assert.ok(gh.file('dist/hello'))
    assert.equal(gh.file('catalog/hello/index.json'), null)
    assert.ok(warnings().some((l) => re.test(l)), `${re}: ${warnings().join(' | ')}`)
  }
})

test('without a card a record already in the catalog stays', async () => {
  gh.push({ 'catalog/hello/index.json': '{ "kept": true }\n', 'catalog/hello/icon.svg': ICON }, 'a maintainer record')
  await run()
  assert.equal(gh.file('catalog/hello/index.json'), '{ "kept": true }\n')
  assert.equal(gh.file('catalog/hello/icon.svg'), ICON)
})

test('an icon or a preview that fails its check is left out with a warning', async () => {
  card(CARD, { 'docs/public/icon.svg': '<svg onload="x()"></svg>', 'docs/public/og.png': 'GIF89a' })
  await run()
  const record = JSON.parse(gh.file('catalog/hello/index.json'))
  assert.equal(record.icon, null)
  assert.equal(record.og, null)
  assert.equal(gh.file('catalog/hello/icon.svg'), null)
  assert.deepEqual(warnings(), [
    'warning: octomation/hello v1.2.3: icon: no event handler attributes; the record goes without icon.svg',
    'warning: octomation/hello v1.2.3: og: not a PNG; the record goes without og.png',
  ])
})

test('a card that names a missing icon publishes the record without it', async () => {
  gh.tree(SOURCE, TAG, { '.github/card.json': JSON.stringify(CARD) })
  await run()
  assert.equal(JSON.parse(gh.file('catalog/hello/index.json')).icon, null)
  assert.ok(warnings().includes('warning: octomation/hello v1.2.3: icon: docs/public/icon.svg not found; the record goes without icon.svg'))
})

test('a file the record no longer has is removed in the same commit', async () => {
  card()
  await run()
  const { icon, og, ...rest } = CARD
  card(rest)
  logs.length = 0
  const commits = gh.commits.length
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(gh.commits.length, commits + 1)
  assert.equal(gh.file('catalog/hello/icon.svg'), null)
  assert.equal(gh.file('catalog/hello/og.png'), null)
  assert.equal(JSON.parse(gh.file('catalog/hello/index.json')).icon, null)
  assert.ok(logs.includes('catalog/hello/icon.svg: removed, the record has none'))
})

test('a new record for an installer already in the catalog is published alone', async () => {
  await run()
  card()
  logs.length = 0
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(out.changed, true)
  assert.ok(logs.includes('dist/hello already holds this installer'))
  assert.ok(logs.some((l) => l.startsWith('catalog/hello/index.json:\n+ {')))
  assert.ok(logs.includes('catalog/hello/og.png: 33 bytes'))
  assert.ok(gh.file('catalog/hello/index.json'))
  // and then there is nothing to write
  const again = await run()
  assert.equal(again.decision, 'unchanged')
  assert.ok(logs.includes('dist/hello already holds this installer, and catalog/hello/ its record'))
})

test('a dry run logs the record and writes nothing', async () => {
  card()
  const out = await run({ dryRun: true })
  assert.equal(out.decision, 'publish')
  assert.equal(out['catalog-tag'], '')
  assert.equal(gh.commits.length, 1)
  assert.equal(gh.tags.size, 0)
  assert.ok(logs.some((l) => l.startsWith('catalog/hello/index.json:\n+ {\n+   "schema": 1,')))
  assert.ok(logs.includes('catalog/hello/icon.svg: 2310 bytes'))
})

// --- the trailers and the tag ---------------------------------------------------------

test('the Source trailer falls back to the commit of the tag on GitHub', async () => {
  const meta = JSON.parse(readFileSync(join(DIST, 'metadata.json'), 'utf8'))
  gh.release(SOURCE, TAG, releaseFiles({ 'metadata.json': JSON.stringify({ ...meta, commit: '' }) }))
  await run()
  assert.equal(parseTrailers(gh.head().message).sha, sha1(`${SOURCE}@${TAG}`))
})

test('a publication tags its commit <name>--vX.Y.Z once GitHub verifies it', async () => {
  const out = await run()
  assert.equal(out['catalog-tag'], 'hello--v1.2.3')
  assert.equal(gh.tags.get('hello--v1.2.3'), gh.head().oid)
  assert.ok(logs.includes(`tagged ${gh.head().oid} as hello--v1.2.3`))
  assert.ok(gh.requests.some((r) => r.method === 'GET' && r.url === `/repos/${CATALOG}/commits/${gh.head().oid}`), 'verified before tagging')
})

test('a re-render of the same version never moves its tag', async () => {
  await run()
  const first = gh.head().oid
  const out = await run({ publisher: 'octomation/install-action@v0.1.1' })
  assert.equal(out.decision, 'publish')
  assert.notEqual(gh.head().oid, first)
  assert.equal(out['catalog-tag'], 'hello--v1.2.3')
  assert.equal(gh.tags.get('hello--v1.2.3'), first)
  assert.ok(logs.includes(`hello--v1.2.3 stays on ${first}, the first publication of the version`))
  // and an older action leaves both alone
  const older = await run({ publisher: 'octomation/install-action@v0.1.0' })
  assert.equal(older.decision, 'unchanged')
  assert.equal(older['catalog-tag'], 'hello--v1.2.3')
  assert.equal(gh.tags.get('hello--v1.2.3'), first)
})

test('a rerun tags the publication that lost its tag, not the head of main', async () => {
  await run()
  const publication = gh.head().oid
  gh.tags.clear()
  gh.push({ 'dist/other': '#!/bin/sh\n' }, 'another publisher')
  let out = await run({ dryRun: true })
  assert.equal(out.decision, 'unchanged')
  assert.equal(out['catalog-tag'], '')
  assert.ok(logs.includes(`dist/hello is on main without hello--v1.2.3; a run tags ${publication}`))
  assert.equal(gh.tags.size, 0)
  out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(out['catalog-tag'], 'hello--v1.2.3')
  assert.equal(gh.tags.get('hello--v1.2.3'), publication)
})

test('an unverified commit is never tagged; the rerun tags it once GitHub verifies it', async () => {
  gh.unverified = true
  await assert.rejects(run(), /GitHub does not report the commit as verified, so it is not tagged; run the job again once it is/)
  const publication = gh.head()
  assert.equal(gh.tags.size, 0)
  await assert.rejects(run(), new RegExp(`octolab/install@${publication.oid} wrote dist/hello, but GitHub does not report it as verified`))
  publication.verified = true
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.tags.get('hello--v1.2.3'), publication.oid)
})

test('a tag another run of the version created meanwhile stays where it is', async () => {
  await run()
  const first = gh.head().oid
  gh.tags.clear()
  gh.tagRace = first
  const out = await run({ publisher: 'octomation/install-action@v0.1.1' })
  assert.equal(out.decision, 'publish')
  assert.equal(gh.tags.get('hello--v1.2.3'), first)
  assert.ok(logs.includes(`hello--v1.2.3 stays on ${first}, the first publication of the version`))
})

test('a tag of the version that exists before its first publication is checked too', async () => {
  const root = gh.commits[0].oid
  gh.tags.set('hello--v1.2.3', root)
  await assert.rejects(run(), new RegExp(`hello--v1\\.2\\.3 points at ${root}, which holds no dist/hello, not the installer of octomation/hello v1\\.2\\.3; a maintainer has to look at it; the tag is not moved`))
  assert.ok(gh.file('dist/hello'), 'the installer is published; only the tag is wrong')
  assert.equal(gh.tags.get('hello--v1.2.3'), root)
})

test('a tag of the version off main, or on another installer, fails and stays', async () => {
  const off = 'f'.repeat(40)
  gh.tagRace = off
  await assert.rejects(run(), new RegExp(`octolab/install: hello--v1\\.2\\.3 points at ${off}, which is not on main; a maintainer has to look at it; the tag is not moved$`))
  assert.equal(gh.tags.get('hello--v1.2.3'), off)
  // the rerun finds the installer on main and the same tag: it fails again
  await assert.rejects(run(), /points at f+, which is not on main/)

  // on main, but before the installer was there
  gh.tags.set('hello--v1.2.3', gh.commits[0].oid)
  await assert.rejects(run(), new RegExp(`hello--v1\\.2\\.3 points at ${gh.commits[0].oid}, which holds no dist/hello, not the installer of octomation/hello v1\\.2\\.3`))

  // on the installer of another version
  gh.push({ 'dist/hello': gh.file('dist/hello').split('# version: v1.2.3').join('# version: v1.2.0') }, 'v1.2.0')
  const older = gh.head().oid
  gh.push({ 'dist/hello': gh.commits.at(-2).files.get('dist/hello') }, 'v1.2.3 again')
  gh.tags.set('hello--v1.2.3', older)
  await assert.rejects(run(), new RegExp(`points at ${older}, which holds dist/hello of octomation/hello v1\\.2\\.0, not the installer of octomation/hello v1\\.2\\.3`))
  assert.equal(gh.tags.get('hello--v1.2.3'), older, 'never moved')
})

test('a backport tags nothing', async () => {
  await run()
  gh.tags.clear()
  const meta = JSON.parse(readFileSync(join(DIST, 'metadata.json'), 'utf8'))
  const renamed = new Map([...releaseFiles()].map(([k, v]) => [k.split('1.2.3').join('1.2.2'), k.endsWith('.json') ? Buffer.from(v.toString().split('1.2.3').join('1.2.2')) : v]))
  renamed.set('metadata.json', Buffer.from(JSON.stringify({ ...meta, tag: 'v1.2.2', version: '1.2.2' })))
  gh.release(SOURCE, 'v1.2.2', renamed)
  const out = await run({ sourceTag: 'v1.2.2' })
  assert.equal(out.decision, 'backport')
  assert.equal(out['catalog-tag'], '')
  assert.equal(gh.tags.size, 0)
})
