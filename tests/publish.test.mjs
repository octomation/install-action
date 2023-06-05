// The publication against a fake GitHub over HTTP: the source release with
// its metadata, the catalog's main branch, and every decision.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

import { RefusedError, UsageError } from '../scripts/artifacts.mjs'
import { header } from '../scripts/installer.mjs'
import { compareVersions, diff, parseVersion, publish } from '../scripts/publish.mjs'
import { CATALOG, DIST, FakeGitHub, SOURCE, TAG } from './fake.mjs'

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
const deps = () => ({ ...gh.clients(), log: (m) => logs.push(m), notice: (m) => logs.push(`notice: ${m}`), wait: async () => {} })
const run = (o) => publish(opts(o), deps())

beforeEach(() => {
  gh.releases.clear()
  gh.release(SOURCE, TAG, releaseFiles())
  gh.commits.splice(1)
  gh.commits[0].files = new Map([['dist/index.html', '<html></html>\n']])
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
  assert.match(gh.head().message, /^chore\(hello\): install v1\.2\.3\n\nSource: octomation\/hello v1\.2\.3 \([0-9a-f]{40}\)\nPlatforms: darwin\/amd64 .*\nPublisher: octomation\/install-action@v0\.1\.0$/)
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
  const out = await run({ callerRepository: 'octomation/Hello_World' })
  assert.equal(out.name, 'hello-world')
})

test('diff marks the changed lines', () => {
  assert.equal(diff('a\nb\n', 'a\nc\n'), '  a\n+ c\n- b\n  ')
})
