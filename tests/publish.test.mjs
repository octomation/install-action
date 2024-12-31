// The publication against a fake GitHub over HTTP: the source release with
// its assets, their digests and its checksums file, and its repository, the catalog's main branch and the
// organization variable PUB_INSTALL shared with it, and every decision. The
// record is checked with the real cue against the contract, schema/hugs/. The fake
// answers 403 to, and keeps, any request to the catalog outside the action's
// directory, its ref of main and its variables: after each test there must
// be none.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, after, beforeEach, test } from 'node:test'

import { layoutOf, RefusedError, UsageError } from '../scripts/artifacts.mjs'
import { readInstaller, render } from '../scripts/installer.mjs'
import { compareVersions, diff, parseVersion, publish } from '../scripts/publish.mjs'
import { inspectHistory } from '../scripts/history.mjs'
import { registration } from '../scripts/gate.mjs'
import { canonical } from '../scripts/record.mjs'
import { CATALOG, CONFIG, HUGS, cue as realCue, DIST, FakeGitHub, fixtureModel, modelOf, README, gateVariable, scratch, ICON, sha1, SOURCE, SOURCE_ID, TAG } from './fake.mjs'

// the release as GoReleaser publishes it: a file under the name of each
// archive and the checksums file of their sums; no metadata
const artifacts = JSON.parse(readFileSync(join(DIST, 'artifacts.json'), 'utf8'))
const META = JSON.parse(readFileSync(join(DIST, 'metadata.json'), 'utf8'))
const ARCHIVES = artifacts.filter((a) => a.type === 'Archive' || (a.type === 'Binary' && a.extra?.Format === 'binary')).map((a) => a.name)
const SUMS = artifacts.find((a) => a.type === 'Checksum').name
// sumsOf is the checksums file of the files of a release
const sumsOf = (files, algorithm = 'sha256') =>
  [...files]
    .filter(([n]) => n !== SUMS.split('1.2.3').join(files.version || '1.2.3'))
    .map(([n, b]) => `${createHash(algorithm).update(b).digest('hex')}  ${n}`)
    .join('\n') + '\n'
const releaseFiles = (extra = {}, { version = '1.2.3', algorithm = 'sha256' } = {}) => {
  const files = new Map(ARCHIVES.map((n) => [n.split('1.2.3').join(version), Buffer.from(`the archive ${n.split('1.2.3').join(version)}\n`)]))
  files.version = version
  files.set(SUMS.split('1.2.3').join(version), Buffer.from(sumsOf(files, algorithm)))
  for (const [k, v] of Object.entries(extra)) (v === null ? files.delete(k) : files.set(k, Buffer.from(v)))
  return files
}

const gh = new FakeGitHub()
await gh.listen()
after(() => gh.close())

const logs = []
const opts = (o = {}) => ({
  tag: TAG,
  callerRepository: SOURCE,
  catalog: CATALOG,
  ids: ['hello'],
  writtenBy: 'octomation/install-action@v0.1.0',
  ...o,
})
const deps = () => ({
  ...gh.clients(),
  log: (m) => logs.push(m),
  notice: (m) => logs.push(`notice: ${m}`),
  warn: (m) => logs.push(`warning: ${m}`),
  wait: async () => {},
})
const run = (o, d = {}) => publish(opts(o), { ...deps(), ...d })
const warnings = () => logs.filter((l) => l.startsWith('warning: '))
const RECORD = 'catalog/hello/index.json'
const SCRIPT = 'catalog/hello/install.sh'
const record = () => JSON.parse(gh.file(RECORD))
const installer = () => readInstaller(gh.file(SCRIPT))
const files = () => [...gh.head().files.keys()].sort()

// a release of the fixture under another tag: its files renamed
const retagged = (tag) => releaseFiles({}, { version: tag.slice(1) })

// variant is a release of the fixture under another tag and of another
// layout: another checksum algorithm, or another wrapping directory, in
// its configuration (files.config, which the fake serves at the tag)
const variant = (tag, { algorithm, wrap } = {}) => {
  const files = releaseFiles({}, { version: tag.slice(1), algorithm: algorithm || 'sha256' })
  let config = CONFIG
  if (algorithm) config = config.replace('checksum:\n', `checksum:\n  algorithm: ${algorithm}\n`)
  if (wrap !== undefined) config = config.replace('wrap_in_directory: true', `wrap_in_directory: ${wrap ? JSON.stringify(wrap) : 'false'}`)
  assert.notEqual(config, CONFIG)
  files.config = config
  return files
}
// the model publish makes of release files: the configuration at the tag
const modelOfFiles = (f, tag = TAG) => modelOf({ config: { text: f.config ?? CONFIG, file: '.goreleaser.yml' }, tag })

beforeEach(() => {
  gh.releases.clear()
  gh.trees.clear()
  gh.release(SOURCE, TAG, releaseFiles())
  gh.repos.clear()
  gh.repo(SOURCE)
  gh.commits.splice(1)
  gh.commits[0].files = new Map([['hugs.json', HUGS], ['ownership.yml', ''], ['dist/index.html', '<html></html>\n']])
  gh.variables = [gateVariable()]
  gh.moveBeforeCommit = 0
  gh.onMove = null
  gh.scope = new Set(['hello'])
  gh.violations.length = 0
  gh.requests.length = 0
  logs.length = 0
})

// the action asks the catalog for its ref, its variables and its own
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

test('a new installer: one commit with catalog/<name>/ of exactly the record, the installer and the icon', async () => {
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
  assert.deepEqual(files(), ['catalog/hello/icon.svg', 'catalog/hello/index.json', 'catalog/hello/install.sh', 'dist/index.html', 'history/hello/v1.2.3.json', 'hugs.json', 'ownership.yml'], 'nothing else changes')
  // the first publication claims the name, in the same commit
  assert.equal(gh.file('ownership.yml'), `hello: {"${SOURCE_ID}": "${SOURCE}"}\n`)
  assert.equal(gh.commits.length, 2)
  assert.ok(logs.includes(`notice: ownership.yml: hello is claimed for ${SOURCE} (repository ${SOURCE_ID}) by this publication`))
  assert.equal(JSON.parse(gh.file('history/hello/v1.2.3.json')).installer, 'catalog/hello/install.sh')
  assert.equal(gh.file('catalog/hello/icon.svg'), ICON, 'docs/public/icon.svg of the tag, as it is')
  assert.equal(gh.file('dist/index.html'), '<html></html>\n')
  assert.equal(gh.head().message, `chore(hello): install v1.2.3\n\nPlatforms: ${out.platforms}\nSource: octomation/hello@${META.commit}\nPublisher: octomation/install-action@v0.1.0`)
  assert.ok(logs.includes(`example/install admits octomation/hello (repository ${SOURCE_ID})`))
})

test('the checksums file comes from the release through the asset API, the token never reaches storage; the archives are not downloaded when GitHub gives their digests', async () => {
  await run()
  const storage = gh.requests.filter((r) => r.url.startsWith('/storage/'))
  assert.equal(storage.length, 1, 'the checksums file only')
  assert.ok(storage.every((r) => r.authorization === ''))
  assert.ok(gh.requests.some((r) => /\/releases\/assets\/\d+$/.test(r.url) && r.authorization === 'Bearer source-token'))
  assert.ok(gh.requests.filter((r) => r.url === '/graphql').every((r) => r.authorization === 'Bearer catalog-token'))
})

test('the model is held against the published release: each archive an asset, its sum the one of the checksums file', async () => {
  // no digest: the archive is downloaded and hashed
  gh.release(SOURCE, TAG, releaseFiles(), { digests: false })
  const platforms = (await run({ dryRun: true })).platforms.split(' ').length
  assert.equal(gh.requests.filter((r) => r.url.startsWith('/storage/')).length, platforms + 1)
  // a digest that is not the sum of the checksums file
  const one = 'hello-v1.2.3-linux-armv7.tar.gz'
  gh.release(SOURCE, TAG, releaseFiles(), { digests: { [one]: `sha256:${'0'.repeat(64)}` } })
  await assert.rejects(run(), new RegExp(`the sha256 of ${one.replace(/\./g, '\\.')} is 0{64}, but ${SUMS.replace(/\./g, '\\.')} says [0-9a-f]{64}; the installer would refuse the download`))
  // an archive the checksums file does not name
  const files = releaseFiles()
  files.set(SUMS, Buffer.from(sumsOf(files).split('\n').filter((l) => !l.endsWith(`  ${one}`)).join('\n')))
  gh.release(SOURCE, TAG, files)
  await assert.rejects(run(), new RegExp(`${SUMS.replace(/\./g, '\\.')} has no line for ${one.replace(/\./g, '\\.')}`))
  // sha512: the archives are hashed here, whatever the digests say
  gh.release(SOURCE, 'v1.2.4', variant('v1.2.4', { algorithm: 'sha512' }))
  gh.requests.length = 0
  assert.equal((await run({ tag: 'v1.2.4', dryRun: true })).decision, 'publish')
  assert.equal(gh.requests.filter((r) => r.url.startsWith('/storage/')).length, platforms + 1)
  assert.equal(gh.commits.length, 1)
})

test('a rerun of the same release with the same action writes nothing', async () => {
  await run()
  const commits = gh.commits.length
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(out.changed, false)
  assert.equal(out['catalog-commit'], '', 'nothing committed: no commit to name')
  assert.equal(gh.commits.length, commits)
})

test('the same release with a newer action replaces the installer', async () => {
  await run()
  const out = await run({ writtenBy: 'octomation/install-action@v0.1.1' })
  assert.equal(out.decision, 'publish')
  assert.equal(installer().generator, 'octomation/install-action@v0.1.1')
})

test('the whole pair of the same release by a newer action is kept', async () => {
  await run({ writtenBy: 'octomation/install-action@v0.2.0' })
  const commits = gh.commits.length
  const out = await run({ writtenBy: 'octomation/install-action@v0.1.0' })
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  assert.equal(installer().generator, 'octomation/install-action@v0.2.0')
  assert.equal(record().written_by, 'octomation/install-action@v0.2.0', 'and its record')
  assert.ok(logs.includes('notice: catalog/hello holds the installer of v1.2.3 by octomation/install-action@v0.2.0, newer than octomation/install-action@v0.1.0; nothing to do'))
  // a since the project claims is not applied by the older action: a warning, it asks for a publication again
  gh.release(SOURCE, 'v1.0.0', retagged('v1.0.0'))
  logs.length = 0
  const claimed = await run({ writtenBy: 'octomation/install-action@v0.1.0', since: 'v1.0.0' })
  assert.equal(claimed.decision, 'unchanged')
  assert.equal(record().since, TAG)
  assert.ok(logs.includes('warning: catalog/hello holds the installer of v1.2.3 by octomation/install-action@v0.2.0, newer than octomation/install-action@v0.1.0; nothing to do. The input since v1.0.0 is not applied: publish v1.2.3 with octomation/install-action@v0.2.0 or a newer version to apply it'))
})

test('an older release than the catalog installs goes into the history: the file of its version in the history, the record stays', async () => {
  await run()
  const pair = [gh.file(RECORD), gh.file(SCRIPT)]
  gh.release(SOURCE, 'v1.2.2', retagged('v1.2.2'))
  const out = await run({ tag: 'v1.2.2' })
  assert.equal(out.decision, 'history')
  assert.equal(out.changed, true)
  assert.deepEqual([gh.file(RECORD), gh.file(SCRIPT)], pair, 'the record and the installer stay')
  assert.equal(gh.head().message.split('\n')[0], 'chore(hello): list v1.2.2')
  const v = JSON.parse(gh.file('history/hello/v1.2.2.json'))
  // the installer of the record installs from v1.2.3: its own layout gets its own, rendered for v1.2.2
  assert.match(v.installer, /^history\/hello\/install\.[0-9a-f]{64}\.sh$/)
  assert.equal(v.installer, `history/hello/install.${record().layout}.sh`)
  assert.equal(readInstaller(gh.file(v.installer)).since, 'v1.2.2')
  assert.ok(logs.some((l) => /installs octomation\/hello v1\.2\.3; v1\.2\.2 is older: this run writes its version into history\/hello\/, the record stays/.test(l)))
  // again: nothing to write
  const commits = gh.commits.length
  assert.equal((await run({ tag: 'v1.2.2' })).decision, 'history')
  assert.equal(gh.commits.length, commits)
})

test('a new layout saves the installer of the old one in the history, and the old versions point at it', async () => {
  let now = new Date('2026-12-01T00:00:00Z')
  const at = { now: () => now }
  await run({}, at)
  const before = gh.file(SCRIPT)
  const oldLayout = record().layout
  gh.release(SOURCE, 'v1.3.0', variant('v1.3.0', { wrap: false }))
  now = new Date('2026-12-02T00:00:00Z')
  assert.equal((await run({ tag: 'v1.3.0' }, at)).decision, 'publish')
  assert.notEqual(record().layout, oldLayout)
  const old = JSON.parse(gh.file('history/hello/v1.2.3.json'))
  assert.equal(old.installer, `history/hello/install.${oldLayout}.sh`)
  assert.equal(gh.file(old.installer), before, 'the installer of the old layout, byte for byte')
  assert.equal(old.listed_at, '2026-12-01T00:00:00Z', 'listed_at never changes')
  const cur = JSON.parse(gh.file('history/hello/v1.3.0.json'))
  assert.equal(cur.installer, 'catalog/hello/install.sh')
  assert.equal(cur.listed_at, '2026-12-02T00:00:00Z')
  // the layout comes back: the saved installer of the old layout is still used by v1.2.3
  gh.release(SOURCE, 'v1.4.0', retagged('v1.4.0'))
  assert.equal((await run({ tag: 'v1.4.0' })).decision, 'publish')
  assert.equal(record().layout, oldLayout)
  assert.equal(JSON.parse(gh.file('history/hello/v1.2.3.json')).installer, `history/hello/install.${oldLayout}.sh`, 'v1.2.3 is older than since v1.4.0')
  assert.match(JSON.parse(gh.file('history/hello/v1.3.0.json')).installer, /^history\/hello\/install\.[0-9a-f]{64}\.sh$/)
  // a saved installer that downloads from another repository: refused
  // unless GitHub confirms the old name is this repository
  const files = new Map([...gh.head().files].filter(([p]) => p.startsWith('history/hello/')).map(([p, b]) => [p.slice('history/hello/'.length), Buffer.from(b)]))
  const saved = [...files.keys()].find((f) => f.startsWith('install.'))
  files.set(saved, Buffer.from(files.get(saved).toString('utf8').replace("OWNER='octomation'", "OWNER='evil'")))
  const args = { name: 'hello', files, record: record(), script: Buffer.from(gh.file(SCRIPT)), vet: async () => [] }
  assert.match((await inspectHistory(args)).problems.join('\n'), new RegExp(`history/hello/v1\\.\\d\\.\\d\\.json: history/hello/${saved.replaceAll('.', '\\.')} downloads from evil/hello, which GitHub does not confirm as repository ${record().repository_id}`))
  assert.deepEqual((await inspectHistory({ ...args, resolveId: async () => record().repository_id })).problems, [])
  assert.equal((await inspectHistory({ ...args, resolveId: async () => 1 })).problems.length, 1)
})

test('the same tag again rereads the record and the file of its version; listed_at stays; a moved tag is refused', async () => {
  await run({}, { now: () => new Date('2026-12-01T00:00:00Z') })
  gh.release(SOURCE, TAG, releaseFiles(), { name: 'v1.2.3 — Says hello again.' })
  const out = await run({}, { now: () => new Date('2026-12-05T00:00:00Z') })
  assert.equal(out.decision, 'publish')
  assert.equal(record().slogan, 'Says hello again')
  const v = JSON.parse(gh.file('history/hello/v1.2.3.json'))
  assert.equal(v.slogan, 'Says hello again')
  assert.equal(v.listed_at, '2026-12-01T00:00:00Z')
  gh.release(SOURCE, TAG, releaseFiles(), { name: 'v1.2.3 — Says hello again.', commit: sha1('moved') })
  await assert.rejects(run(), /catalog\/hello\/index\.json is of v1\.2\.3 at the commit [0-9a-f]{40}, and v1\.2\.3 points at [0-9a-f]{40} now: a tag is never moved/)
  // without the file of the version (a record by an older action) the record holds the commit
  gh.push({ 'history/hello/v1.2.3.json': null }, 'no history')
  await assert.rejects(run(), /a tag is never moved/)
})

// previous is a file of the previous contract, as install-action v0.3.3
// wrote it: publisher for written_by, no type, the commands of its
// installer
const previous = (v, more = {}) => {
  const { type, written_by: publisher, ...rest } = v
  return canonical({ ...rest, publisher, ...more })
}

test('a card of the previous contract without history holds its layout too', async () => {
  await run()
  // a card as v0.3.3 wrote it, of another layout, no history
  gh.push({ [RECORD]: previous({ ...record(), layout: 'f'.repeat(64) }, { link: { url: 'https://install.example.org/catalog/hello/' } }), 'history/hello/v1.2.3.json': null }, 'v0.3.3')
  await assert.rejects(run(), /catalog\/hello\/index\.json: v1\.2\.3 was published with layout f{64}, and this run makes layout [0-9a-f]{64}: the artifact of a version never changes/)
})

test('the file of each version names the path of its installer and no command: the current one, or the saved one of its layout', async () => {
  await run({}, { now: () => new Date('2026-12-01T00:00:00Z') })
  const v = JSON.parse(gh.file('history/hello/v1.2.3.json'))
  assert.deepEqual(Object.keys(v), ['schema', 'type', 'profile', 'repository_id', 'tag', 'sha', 'published_at', 'listed_at', 'slogan', 'links', 'notes', 'written_by', 'platforms', 'layout', 'installer'])
  assert.deepEqual([v.schema, v.type, v.profile, v.written_by, v.notes, v.installer], [1, 'install', 'published', 'octomation/install-action@v0.1.0', null, 'catalog/hello/install.sh'])
  const oldLayout = record().layout
  gh.release(SOURCE, 'v1.3.0', variant('v1.3.0', { wrap: false }))
  assert.equal((await run({ tag: 'v1.3.0' })).decision, 'publish')
  // v1.2.3 moved to the saved installer of its layout
  assert.equal(JSON.parse(gh.file('history/hello/v1.2.3.json')).installer, `history/hello/install.${oldLayout}.sh`)
  assert.equal(JSON.parse(gh.file('history/hello/v1.3.0.json')).installer, 'catalog/hello/install.sh')
  for (const [p, bytes] of gh.head().files) if (p.startsWith('history/hello/v') || p === RECORD) assert.doesNotMatch(String(bytes), /curl|wget|https:\/\/install\./, p)
})

test('a catalog of the previous contract: an older tag is refused with the fix, and so is the same tag again while a file of its history is of that contract', async () => {
  gh.release(SOURCE, 'v1.2.2', retagged('v1.2.2'))
  await run()
  await run({ tag: 'v1.2.2' })
  const v122 = JSON.parse(gh.file('history/hello/v1.2.2.json'))
  gh.push({ [RECORD]: previous(record(), { link: { url: 'https://install.example.org/catalog/hello/' } }), 'history/hello/v1.2.2.json': previous(v122, { install: [] }) }, 'v0.3.3')
  gh.release(SOURCE, 'v1.2.1', retagged('v1.2.1'))
  await assert.rejects(run({ tag: 'v1.2.1' }), /catalog\/hello holds the record of v1\.2\.3, newer than v1\.2\.1, and the pair is not whole: catalog\/hello\/index\.json: data of the previous contract: publish it again with an action of the new contract/)
  await assert.rejects(run(), /history\/hello would not pass install-action check after this commit:\nhistory\/hello\/v1\.2\.2\.json: data of the previous contract/)
  // once the history is of this contract, the same tag again writes the card anew
  gh.push({ 'history/hello/v1.2.2.json': canonical(v122) }, 'migrated')
  logs.length = 0
  assert.equal((await run()).decision, 'publish')
  assert.equal(record().written_by, 'octomation/install-action@v0.1.0')
  assert.equal('link' in record(), false)
})

// --- hugs.json: the showcase takes this contract ---------------------------------------

test('publish reads hugs.json of the showcase first: none, another type, a lower contract or not JSON is refused, and nothing is written', async () => {
  const cases = [
    [null, /^example\/install has no hugs\.json: it is not a showcase of the Hugs contract yet; its owner adds hugs\.json with the type install/],
    ['{"schema": 1, "type": "brew", "site": "https://brew.example.org"}\n', /^example\/install\/hugs\.json: the showcase is of the type "brew", and install-action publishes to a showcase of the type install; check catalog-repository$/],
    ['{"schema": 0, "type": "install", "site": "https://install.example.org"}\n', /^example\/install\/hugs\.json: schema 0 is not the number of a contract$/],
    ['{"type": "install", "site": "https://install.example.org"}\n', /^example\/install\/hugs\.json: schema null is not the number of a contract$/],
    ['not json', /^example\/install\/hugs\.json: not JSON/],
    ['[]', /^example\/install\/hugs\.json: not a JSON object$/],
  ]
  for (const [bytes, want] of cases) {
    gh.push({ 'hugs.json': bytes }, 'hugs.json')
    await assert.rejects(run(), (err) => err instanceof RefusedError && want.test(err.message), String(bytes))
    assert.equal(gh.file(RECORD), null)
  }
  // a showcase that accepts a newer contract takes this one
  gh.push({ 'hugs.json': '{"schema": 2, "type": "install", "site": "https://install.example.org"}\n' }, 'hugs.json')
  assert.equal((await run()).decision, 'publish')
})

test('a showcase of a lower contract than the action is refused, naming the move of Hugs', async () => {
  const { showcaseProblem } = await import('../scripts/publish.mjs')
  const { CONTRACT } = await import('../scripts/schema.mjs')
  assert.equal(CONTRACT, 1)
  // the rule, for the next number of the contract: a showcase of 1 against an action of 2
  const at = (n, contract) => showcaseProblem(CATALOG, Buffer.from(JSON.stringify({ schema: n, type: 'install', site: 'https://install.example.org' })), contract)
  assert.equal(at(1), null)
  assert.equal(at(2), null)
  assert.equal(at(2, 2), null)
  assert.equal(at(1, 2), 'example/install/hugs.json: the showcase accepts contract 1, and this action writes contract 2: the showcase moves to a version of Hugs that accepts contract 2 first, then the job runs again')
  assert.match(at(0.5), /schema 0\.5 is not the number of a contract/)
})

test('the same tag again with other inputs that change the artifact is refused', async () => {
  await run()
  const ids = record().binaries
  await assert.rejects(run({ ids: ['raw'] }), /the artifact of a version never changes/)
  assert.deepEqual(record().binaries, ids)
  // without the file of the version, the record holds the artifact
  gh.push({ 'history/hello/v1.2.3.json': null }, 'no history')
  await assert.rejects(run({ ids: ['raw'] }), /catalog\/hello\/index\.json: v1\.2\.3 was published with .*: the artifact of a version never changes/)
  assert.deepEqual(record().binaries, ids)
})

test('a prerelease, by its tag or on GitHub, and a draft are skipped', async () => {
  let out = await run({ tag: 'v1.2.3-rc.1' })
  assert.equal(out.decision, 'skip')
  gh.releases.clear()
  gh.release(SOURCE, TAG, releaseFiles(), { prerelease: true })
  out = await run()
  assert.equal(out.decision, 'skip')
  assert.ok(logs.some((l) => /is a prerelease on GitHub/.test(l)))
  gh.releases.clear()
  gh.release(SOURCE, TAG, releaseFiles(), { draft: true })
  out = await run()
  assert.deepEqual([out.decision, out.changed, out['catalog-commit']], ['skip', false, ''])
  assert.ok(logs.some((l) => /the release is a draft/.test(l)))
  assert.equal(gh.file(SCRIPT), null)
})

test('an empty tag is the latest stable release of the repository: no draft, no prerelease', async () => {
  gh.release(SOURCE, 'v1.2.2', retagged('v1.2.2'))
  gh.release(SOURCE, 'v1.3.0', retagged('v1.3.0'), { prerelease: true })
  gh.release(SOURCE, 'v1.4.0', retagged('v1.4.0'), { draft: true })
  gh.release(SOURCE, 'v1.5.0-rc.1', retagged('v1.5.0-rc.1'))
  const out = await run({ tag: '' })
  assert.equal(out.version, TAG)
  assert.ok(logs.includes(`tag: empty input, the latest stable release of ${SOURCE} is ${TAG}`))
  gh.releases.clear()
  await assert.rejects(run({ tag: '' }), /octomation\/hello has no stable vX\.Y\.Z release to publish/)
})

test('the links become the neighbors of the record and the note of the version; the link to this showcase goes; a bad link writes nothing', async () => {
  const links = [
    { type: 'install', showcase: CATALOG, name: 'hello', tag: TAG, since: null, platforms: ['linux/amd64'] },
    { type: 'brew', showcase: 'example/homebrew-tap', name: 'hello', tag: TAG, package: 'formula', service: false },
    { type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: TAG, notes: 'https://hello.example.org/changelog/v1.2.3/', slogan: 'Says hello' },
  ]
  await run({ links: JSON.stringify(links) })
  assert.deepStrictEqual(record().neighbors, links.slice(1))
  assert.ok(logs.includes('links[0]: the link to example/install, the showcase of this run; dropped'))
  assert.deepStrictEqual(JSON.parse(gh.file('history/hello/v1.2.3.json')).notes, { url: 'https://hello.example.org/changelog/v1.2.3/', slogan: 'Says hello' })
  const commits = gh.commits.length
  await assert.rejects(run({ links: JSON.stringify([links[1], links[1]]) }), /^Error: links\[1\]: a second link of type brew into example\/homebrew-tap/)
  await assert.rejects(run({ links: JSON.stringify([{ ...links[1], url: 'https://brew.example.org/catalog/hello/' }]) }), /links\[0\]: not a link of the contract/)
  assert.equal(gh.commits.length, commits, 'nothing written')
})

test('no links: the record goes with no neighbors', async () => {
  await run()
  assert.deepEqual(record().neighbors, [])
})

test('what the release lacks is refused before anything is written', async () => {
  gh.releases.clear()
  await assert.rejects(run(), /no published release v1\.2\.3; run the installer job after GoReleaser/)
  gh.release(SOURCE, TAG, releaseFiles({ 'hello-v1.2.3-linux-armv7.tar.gz': null }))
  await assert.rejects(run(), /the release has no hello-v1\.2\.3-linux-armv7\.tar\.gz, which the model of \.goreleaser\.yml at v1\.2\.3 names; the installer would download nothing/)
  gh.release(SOURCE, TAG, releaseFiles({ [SUMS]: null }))
  await assert.rejects(run(), new RegExp(`the release has no ${SUMS.replace(/\./g, '\\.')}`))
  assert.equal(gh.commits.length, 1)
})

// --- the configuration, on both publication paths --------------------------------

// the reads of the configuration: README.md and the icon are the card's
const configReads = () => gh.requests.filter((r) => r.url.startsWith(`/repos/${SOURCE}/contents/`) && !/\/contents\/(README\.md|docs\/public\/icon\.svg)\?/.test(r.url)).map((r) => decodeURIComponent(r.url))

test('without dist the configuration is read at the tag, the first of the names GoReleaser looks for, or the config input', async () => {
  await run({ dryRun: true })
  assert.deepEqual(configReads(), [`/repos/${SOURCE}/contents/.goreleaser.yml?ref=v1.2.3`])
  gh.requests.length = 0
  gh.tree(SOURCE, TAG, { 'goreleaser.yaml': CONFIG })
  await run({ dryRun: true })
  assert.deepEqual(configReads().map((u) => u.split('/contents/')[1]), ['.goreleaser.yml?ref=v1.2.3', '.goreleaser.yaml?ref=v1.2.3', 'goreleaser.yml?ref=v1.2.3', 'goreleaser.yaml?ref=v1.2.3'])
  gh.tree(SOURCE, TAG, { 'build/release.yml': CONFIG })
  assert.equal((await run({ dryRun: true, config: 'build/release.yml' })).decision, 'publish')
  await assert.rejects(run(), /octomation\/hello v1\.2\.3: no GoReleaser configuration \(\.goreleaser\.yml, \.goreleaser\.yaml, goreleaser\.yml, goreleaser\.yaml\); set the input config to its path$/)
  await assert.rejects(run({ config: 'nope.yml' }), /octomation\/hello v1\.2\.3: no nope\.yml; set the input config/)
  assert.equal(gh.commits.length, 1)
})

test('the configuration is read again on each run: unchanged, repair, history, retry', async () => {
  assert.equal((await run()).decision, 'publish')
  assert.equal((await run()).decision, 'unchanged')
  gh.push({ [SCRIPT]: null }, 'lost')
  assert.equal((await run()).decision, 'publish')
  gh.release(SOURCE, 'v1.2.2', retagged('v1.2.2'))
  assert.equal((await run({ tag: 'v1.2.2' })).decision, 'history')
  gh.moveBeforeCommit = 2
  assert.equal((await run({ writtenBy: 'octomation/install-action@v0.1.1' })).decision, 'publish')
  assert.equal(installer().generator, 'octomation/install-action@v0.1.1')
  assert.equal(configReads().length, 5)
})

test('a release decides nothing: a template in skip or checksum.disable is refused at either tag', async () => {
  const skip = CONFIG.replace('    id: helper\n', `    id: helper\n    skip: '{{ eq .Version "1.2.3" }}'\n`)
  const disable = CONFIG.replace('checksum:\n', `checksum:\n  disable: '{{ eq .Version "9.9.9" }}'\n`)
  assert.notEqual(skip, CONFIG)
  assert.notEqual(disable, CONFIG)
  for (const [config, re] of [
    [skip, /builds\[1\]\.skip: .* is a template; the action reads a plain value here, so that a release decides nothing/],
    [disable, /checksum\.disable: .* is a template/],
  ]) {
    for (const tag of ['v1.2.3', 'v1.3.0']) {
      const files = retagged(tag)
      files.config = config
      gh.release(SOURCE, tag, files)
      await assert.rejects(run({ tag: tag }), re, tag)
    }
  }
  assert.equal(gh.commits.length, 1)
})

test('a configuration whose archives the release does not have is refused', async () => {
  const files = releaseFiles()
  files.config = CONFIG.replace('name_template: "{{ .ProjectName }}-{{ .Tag }}-', 'name_template: "{{ .ProjectName }}_{{ .Version }}_')
  assert.notEqual(files.config, CONFIG)
  gh.release(SOURCE, TAG, files)
  await assert.rejects(run(), /the release has no hello_1\.2\.3_/)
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
  gh.scope.add('hello-again')
  await assert.rejects(run({ name: 'hello-again' }), /kept moving; 5 attempts failed/)
})

test('usage errors: the caller, the catalog, the name, the tag', async () => {
  for (const [o, re] of [
    [{ callerRepository: 'nope' }, /caller repository nope/],
    [{ catalog: 'a/b/c' }, /catalog-repository a\/b\/c/],
    [{ catalog: '' }, /catalog-repository is required/],
    [{ name: 'A' }, /kebab-case/],
    [{ tag: 'main' }, /release tags look like vX\.Y\.Z/],
  ]) {
    await assert.rejects(run(o), (err) => err instanceof UsageError && re.test(err.message), String(re))
  }
})

test('the name defaults to the repository name in kebab-case', async () => {
  gh.release('octomation/Hello_World', TAG, releaseFiles(), { commit: META.commit })
  gh.repo('octomation/Hello_World', { id: 77 })
  gh.variables = [gateVariable({ [SOURCE_ID]: SOURCE, 77: 'octomation/Hello_World' })]
  gh.scope.add('hello-world')
  const out = await run({ callerRepository: 'octomation/Hello_World' })
  assert.equal(out.name, 'hello-world')
})

test('diff marks the changed lines', () => {
  assert.equal(diff('a\nb\n', 'a\nc\n'), '  a\n+ c\n- b\n  ')
})

test('sha is the commit of the tag on GitHub', async () => {
  const other = sha1('another commit')
  gh.release(SOURCE, TAG, releaseFiles(), { commit: other })
  await run()
  assert.match(gh.head().message, new RegExp(`\nSource: octomation/hello@${other}\n`))
  assert.equal(JSON.parse(gh.file(RECORD)).sha, other)
  assert.equal(JSON.parse(gh.file('history/hello/v1.2.3.json')).sha, other)
})

// --- the gate ----------------------------------------------------------------------

test('a repository the catalog does not admit is refused with the command that admits it', async () => {
  gh.variables = [gateVariable({ 1: 'octomation/other' })]
  const admit = registration({ catalog: CATALOG, repository: SOURCE })
  assert.match(admit, /^id="\$\(gh api repos\/octomation\/hello -q \.id\)" && v="\$\(gh variable get PUB_INSTALL --org example\)" && v="\$\(printf '%s' "\$v" \| jq -ce --arg id "\$id" --arg r octomation\/hello 'if type=="object" .* then \. \+ \{\(\$id\): \$r\} else error\(.*\) end'\)" && gh api -X PATCH orgs\/example\/actions\/variables\/PUB_INSTALL -f value="\$v" && /)
  const message = `example/install does not admit octomation/hello (repository ${SOURCE_ID}). The owner of example admits it: ${admit}. Then run the job again.`
  const re = { test: (m) => m === message }
  await assert.rejects(run(), (err) => err instanceof RefusedError && err.message === message)
  await assert.rejects(run({ dryRun: true }), (err) => re.test(err.message))
  // the value names a repository for the reader: it never admits another id
  gh.variables = [gateVariable({ [SOURCE_ID + 1]: SOURCE })]
  await assert.rejects(run(), (err) => re.test(err.message))
  assert.equal(gh.commits.length, 1)
})

test('admitted by the id: a value that is not the caller\'s owner/repo is a warning with the command that updates it, never a refusal', async () => {
  gh.variables = [gateVariable({ [SOURCE_ID]: 'octolab/old-name' })]
  const given = []
  const out = await run({}, { warn: (m, o) => (given.push(o), logs.push(`warning: ${m}`)) })
  assert.equal(out.decision, 'publish')
  assert.deepEqual(given, [{ title: 'PUB_INSTALL', command: registration({ catalog: CATALOG, repository: SOURCE }) }], 'the topic is the variable, the command a field of its own')
  const n = logs.filter((l) => l.startsWith('warning: PUB_INSTALL admits'))
  assert.deepEqual(n, [`warning: PUB_INSTALL admits repository ${SOURCE_ID} under another owner/repo than octomation/hello; the value only names the repository for the reader, the owner of example may update it: ${registration({ catalog: CATALOG, repository: SOURCE })}`])
  assert.ok(!logs.some((l) => l.includes('old-name')), 'the value is never logged')
})

test('one repository with two installer names needs one key of the gate', async () => {
  gh.scope.add('hello-again')
  assert.equal((await run()).decision, 'publish')
  assert.equal((await run({ name: 'hello-again' })).decision, 'publish')
  assert.equal(JSON.parse(gh.file('catalog/hello-again/index.json')).repository_id, SOURCE_ID)
  assert.deepEqual(JSON.parse(gh.variables[0].value), { [SOURCE_ID]: SOURCE })
})

test('without PUB_INSTALL the catalog admits nothing; the refusal starts the gate', async () => {
  gh.variables = [{ name: 'PUB_HELLO', value: 'hello=octomation/hello' }]
  await assert.rejects(run(), /example\/install has no PUB_INSTALL shared with it, so it admits no publisher\. If example has PUB_INSTALL, its owner shares it with the catalog: gh api -X PUT orgs\/example\/actions\/variables\/PUB_INSTALL\/repositories\/\$\(gh api repos\/example\/install -q \.id\)\. If it has none, the owner creates it with the first publisher: id=.* v="\$\(jq -cn --arg id "\$id" --arg r octomation\/hello '\{\(\$id\): \$r\}'\)" && gh api -X POST orgs\/example\/actions\/variables -f name=PUB_INSTALL .*-f visibility=selected -F "selected_repository_ids\[\]=\$cid" .*\. Then run the job again\.$/s)
})

test('a broken PUB_INSTALL, or one of the old form, refuses with a fixed message that never shows its value', async () => {
  const form = '; the gate is \\{"<repository id>": "owner/repo"\\}; the owner of example fixes the variable$'
  for (const [value, re] of [
    ['{"hello": ', new RegExp(`PUB_INSTALL is not valid JSON${form}`)],
    ['["hello"]', new RegExp(`PUB_INSTALL is not a JSON object${form}`)],
    // the form before: installer names as keys, ids as values
    [`{"hello": ${SOURCE_ID}}`, new RegExp(`PUB_INSTALL: a key is not a repository id${form}`)],
    [`{"${SOURCE_ID}": ${SOURCE_ID}}`, new RegExp(`PUB_INSTALL: a value is not an owner/repo string${form}`)],
    [`{"${SOURCE_ID}": "${SOURCE}", "hello": "${SOURCE}"}`, new RegExp(`PUB_INSTALL: a key is not a repository id${form}`)],
  ]) {
    gh.variables = [{ name: 'PUB_INSTALL', value }]
    await assert.rejects(run(), (err) => re.test(err.message) && !err.message.includes(value) && !err.message.includes('"hello"'), String(re))
  }
  assert.equal(gh.commits.length, 1)
})

test('the check of a publisher with the catalog token asks what publish would: the gate by the id, the holder of the name by ownership.yml', async () => {
  const { preview } = await import('../scripts/preview.mjs')
  const wc = scratch('wc-')
  writeFileSync(join(wc, 'README.md'), README)
  writeFileSync(join(wc, '.goreleaser.yml'), CONFIG)
  // no public file: ownership.yml comes through the API
  const offline = async () => ({ ok: false, status: 404 })
  const said = []
  // the catalog itself answers the early check, which tells a missing file
  // from one it cannot read (publish never reads it: the fake refuses it)
  const clients = gh.clients()
  const catalogClient = { ...clients.catalogClient, rest: async (m, p) => (p === `/repos/${CATALOG}` ? { full_name: CATALOG } : clients.catalogClient.rest(m, p)) }
  const warned = []
  const check = (o = {}, d = {}) => preview({ path: wc, repository: SOURCE, ids: ['hello'], catalog: CATALOG, token: 'catalog-token', ...o }, { ...clients, catalogClient, fetch: offline, cue: realCue, log: (m) => said.push(m), warn: (m, opt) => opt?.title === 'ownership.yml' && warned.push([m, opt.title]), ...d })
  assert.deepEqual((await check()).problems, [])
  gh.variables = [gateVariable({ [SOURCE_ID]: 'octolab/old-name' })]
  let r = await check()
  assert.deepEqual(r.problems, [])
  assert.ok(r.warnings.some((w) => w.startsWith(`PUB_INSTALL admits repository ${SOURCE_ID} under another owner/repo than octomation/hello`)))
  gh.variables = [gateVariable({ 5: 'octolab/other' })]
  r = await check()
  assert.equal(r.problems.length, 1)
  assert.match(r.problems[0], new RegExp(`^example/install does not admit octomation/hello \\(repository ${SOURCE_ID}\\)`))
  gh.variables = [gateVariable()]
  // free: the first publication claims it
  said.length = 0
  assert.deepEqual((await check()).problems, [])
  assert.ok(said.includes('ownership.yml: hello: free, claimed by the first publication; a maintainer can reserve it now'), said.join('\n'))
  // yours
  gh.push({ 'ownership.yml': `hello: {"${SOURCE_ID}": "octolab/old-name"}\n` }, 'a maintainer reserves hello')
  said.length = 0
  assert.deepEqual((await check()).problems, [])
  assert.ok(said.includes('ownership.yml: hello: yours'))
  // held by another repository: refused, whatever the records say
  gh.push({ 'ownership.yml': 'hello: {"5": "octolab/other"}\n' }, 'another repository holds hello')
  r = await check()
  assert.deepEqual(r.problems, ['hello: held by octolab/other (repository 5)'])
  // the public file is read first, without a token
  const asked = []
  const pub = async (url) => (asked.push(url), { ok: true, status: 200, text: async () => `hello: {"${SOURCE_ID}": "${SOURCE}"}\n` })
  said.length = 0
  assert.deepEqual((await check({}, { fetch: pub })).problems, [])
  assert.deepEqual(asked, [`https://raw.githubusercontent.com/${CATALOG}/HEAD/ownership.yml`])
  assert.ok(said.includes('ownership.yml: hello: yours'))
  // a file that does not parse refuses; one that cannot be read is said
  gh.push({ 'ownership.yml': 'hello: 5\n' }, 'a broken line')
  assert.deepEqual((await check()).problems, ['ownership.yml:1: expected <name>: {"<repository id>": "owner/repo"}'])
  // no file in a readable catalog: missing; a catalog it cannot read:
  // unreadable; each a warning titled ownership.yml, never a silent pass
  gh.push({ 'ownership.yml': null }, 'no file')
  warned.length = 0
  r = await check()
  assert.deepEqual(r.problems, [])
  assert.deepEqual(warned, [[`${CATALOG}: ownership.yml is missing; every showcase holds its names in it`, 'ownership.yml']])
  assert.ok(r.warnings.includes(`${CATALOG}: ownership.yml is missing; every showcase holds its names in it`))
  warned.length = 0
  assert.deepEqual((await check({}, { catalogClient: clients.catalogClient })).problems, [])
  assert.deepEqual(warned, [[`not checked: ownership.yml of ${CATALOG} is not readable`, 'ownership.yml']])
  gh.violations.length = 0
  // without the catalog token the early check still runs, with the github-token
  gh.push({ 'ownership.yml': 'hello: {"5": "octolab/other"}\n' }, 'held again')
  assert.deepEqual((await check({ token: undefined })).problems, ['hello: held by octolab/other (repository 5)'])
})

test('the gate reads the pages of the variables with the catalog token until it finds PUB_INSTALL', async () => {
  gh.variables = [...Array.from({ length: 30 }, (_, i) => ({ name: `PUB_T${i}`, value: 'x' })), gateVariable()]
  assert.equal((await run()).decision, 'publish')
  const reads = gh.requests.filter((r) => r.url.startsWith(`/repos/${CATALOG}/actions/organization-variables`))
  assert.deepEqual(reads.map((r) => new URL(`http://x${r.url}`).searchParams.get('page')), ['1', '2'])
  assert.ok(reads.every((r) => r.authorization === 'Bearer catalog-token'))
})

test('a gate that cannot be read refuses: nothing unchecked is written', async () => {
  for (const [status, re] of [
    [401, /^example\/install: the token cannot read the organization variables shared with it \(401\); grant the App the repository permission Variables: read/],
    [403, /\(403\); grant the App the repository permission Variables: read and mint the token without permission-\* inputs/],
    [404, /^example\/install: the organization variables are not readable \(404\); the catalog must belong to an organization, with the App installed on it/],
    [500, /^example\/install: the organization variables could not be read \(500\); run the job again$/],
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
    type: 'install',
    profile: 'published',
    repository_id: SOURCE_ID,
    repository: SOURCE,
    tag: TAG,
    sha: META.commit,
    published_at: '2026-12-03T10:20:30Z',
    slogan: 'Says hello',
    links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3' },
    written_by: 'octomation/install-action@v0.1.0',
    project: {
      name: 'hello',
      title: 'Hello',
      about: 'Says hello from the command line',
      description: 'Says hello from the command line, in every language it knows.',
      emoji: '👋',
      url: 'https://hello.octolab.org/',
      kind: 'cli',
      theme: 'dev-workflow',
      family: null,
      status: 'active',
      archived: false,
      fork: false,
      upstream: null,
      license: 'MIT',
    },
    neighbors: [],
    icon: 'icon.svg',
    since: TAG,
    platforms: out.platforms.split(' ').sort(),
    binaries,
    checksum: 'sha256',
    layout: layoutOf(await fixtureModel()),
    script: 'install.sh',
    version_command: null,
    notice: null,
  })
  // in the order of the contract's example
  assert.deepEqual(Object.keys(record()), ['schema', 'type', 'profile', 'repository_id', 'repository', 'tag', 'sha', 'published_at', 'slogan', 'links', 'written_by', 'project', 'neighbors', 'icon', 'since', 'platforms', 'binaries', 'checksum', 'layout', 'script', 'version_command', 'notice'])
  assert.deepEqual(warnings(), [], 'a whole card warns of nothing')
  assert.ok(gh.file(RECORD).includes('"emoji": "\\ud83d\\udc4b"'), 'everything past ASCII escaped')
  assert.ok(gh.file(RECORD).endsWith('}\n'))
  // the card is read with the token that reads the release
  assert.ok(gh.requests.some((r) => r.url === `/repos/${SOURCE}` && r.authorization === 'Bearer source-token'))
})

test('the card takes what the repository has: a value that does not fit is null, with a warning', async () => {
  const card = (p) => ({ emoji: p.emoji, about: p.about, url: p.url })
  for (const [repo, project, warned] of [
    [{ description: 'Says hello', homepage: 'http://hello.example/' }, { emoji: null, about: 'Says hello', url: null }, ['project.emoji: warning, no-emoji', 'project.url: warning, invalid-homepage']],
    [{ description: '#️⃣ Says hello', homepage: 'https://h/"><script>' }, { emoji: null, about: '#️⃣ Says hello', url: null }, ['project.emoji: warning, no-emoji', 'project.url: warning, invalid-homepage']],
    [{ description: 'Says hello', homepage: 'https:///hello' }, { emoji: null, about: 'Says hello', url: null }, ['project.emoji: warning, no-emoji', 'project.url: warning, invalid-homepage']],
    [{ description: 'Says hello', homepage: 'https://hello.example' }, { emoji: null, about: 'Says hello', url: 'https://hello.example' }, ['project.emoji: warning, no-emoji']],
    [{ description: '', homepage: '' }, { emoji: null, about: null, url: null }, ['project.emoji: warning, no-emoji', 'project.about: warning, no-description']],
    [{ description: '👋🏽  Says   hello ', homepage: null }, { emoji: '👋🏽', about: 'Says hello', url: null }, []],
  ]) {
    gh.repos.clear()
    gh.repo(SOURCE, repo)
    gh.commits.splice(1)
    logs.length = 0
    await run()
    assert.deepEqual(card(JSON.parse(gh.file(RECORD)).project), project, JSON.stringify(repo))
    assert.deepEqual(warnings().map((w) => w.replace(/^warning: octomation\/hello v1\.2\.3: /, '').replace(/^([^:]+: [^,]+, [a-z-]+).*$/, '$1')), warned, JSON.stringify(repo))
  }
  gh.repos.clear()
  gh.repo(SOURCE)
})

test('a form error of the card writes null and a warning; a kind against the service block of brews keeps the kind, with a warning', async () => {
  gh.repo(SOURCE, { topics: ['kind--cli', 'kind--app', 'theme--a_b'] })
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(record().project.kind, null)
  assert.equal(record().project.theme, null)
  assert.ok(warnings().some((w) => /project\.kind: form error, multiple-values/.test(w)))
  assert.ok(warnings().some((w) => /project\.theme: form error, invalid-value/.test(w)))
  // the fixture has no service block: kind--service is declared against the fact
  gh.repo(SOURCE, { topics: ['kind--service', 'theme--dev-workflow'] })
  gh.commits.splice(1)
  logs.length = 0
  await run()
  assert.equal(record().project.kind, 'service')
  assert.deepEqual(warnings(), ['warning: octomation/hello: the repository declares kind--service, but the GoReleaser configuration has no service block in brews; the record keeps the declared kind service'])
  // an icon that does not fit: null, a warning, and no icon.svg
  gh.repo(SOURCE)
  gh.tree(SOURCE, TAG, { '.goreleaser.yml': CONFIG, 'README.md': '# Hello\n\nSays hello.\n', 'docs/public/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>' })
  gh.commits.splice(1)
  logs.length = 0
  await run()
  assert.equal(record().icon, null)
  assert.equal(gh.file('catalog/hello/icon.svg'), null)
  assert.ok(warnings().some((w) => /icon: form error/.test(w)))
})

test('version-command: publish runs no binary of the release: the input as given, a form error null with a warning', async () => {
  const calls = []
  const runVersion = async (o) => (calls.push(o), { status: 'ok', output: '' })
  const out = await run({ versionCommand: 'hello --version', notice: 'Needs a terminal.' }, { runVersion })
  assert.equal(out.decision, 'publish')
  assert.equal(record().version_command, 'hello --version')
  assert.equal(record().notice, 'Needs a terminal.')
  assert.equal(calls.length, 0, 'nothing runs')
  assert.deepEqual(warnings(), [])
  assert.ok(logs.some((l) => /version-command "hello --version": taken as given; publish runs no binary of the release/.test(l)))
  // not one of the binaries, or a notice of two lines: null and a warning
  gh.commits.splice(1)
  logs.length = 0
  await run({ versionCommand: 'sh -c id', notice: 'two\nlines' }, { runVersion })
  assert.equal(record().version_command, null)
  assert.equal(record().notice, null)
  assert.equal(calls.length, 0, 'nothing runs')
  assert.equal(warnings().length, 2)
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
  assert.ok(logs.includes('catalog/hello already holds this installer and its record, and history/hello its version'))
})

const unreadable = 'hello has records but no line in ownership.yml, and no record of hello gives its repository id; the showcase is inconsistent: a maintainer adds the line of hello or removes the records, then the job runs again'

test('an unreadable record and no line of the name refuses: the catalog fails closed, nothing is written', async () => {
  for (const bytes of ['{ "schema": 1, "name": "hello", "hub": {} }\n', '{', '[]', '{"repository_id": "1480960522"}\n', '{"repository_id": 0}\n', '{"repository_id": -5}\n']) {
    gh.push({ [RECORD]: bytes, [SCRIPT]: '#!/bin/sh\necho hand-written\n' }, 'a record of another shape')
    const commits = gh.commits.length
    await assert.rejects(run(), (err) => err instanceof RefusedError && err.message === unreadable, bytes)
    assert.equal(gh.commits.length, commits)
  }
  // a history that holds no readable file refuses as well, without a record
  gh.push({ [RECORD]: null, [SCRIPT]: null, 'history/hello/v1.2.3.json': '{"schema": 1}\n' }, 'a history of no repository')
  await assert.rejects(run(), (err) => err.message === unreadable)
  // a stray file alone, too
  gh.push({ 'history/hello/v1.2.3.json': null, 'catalog/hello/notes.md': 'x' }, 'a stray file alone')
  await assert.rejects(run(), (err) => err.message === unreadable)
})

test('an unreadable record beside a file of this repository is replaced, with a notice; a file of no repository goes', async () => {
  await run()
  for (const bytes of ['{ "schema": 1, "name": "hello", "hub": {} }\n', '{', '[]']) {
    gh.push({ [RECORD]: bytes, [SCRIPT]: '#!/bin/sh\necho hand-written\n', 'history/hello/v1.2.2.json': '{"schema": 1}\n' }, 'a record of another shape')
    logs.length = 0
    const out = await run()
    assert.equal(out.decision, 'publish', bytes)
    assert.equal(record().repository_id, SOURCE_ID)
    assert.equal(installer().source, SOURCE)
    assert.equal(gh.file('history/hello/v1.2.2.json'), null, 'not a file of the contract')
    assert.ok(logs.includes('notice: catalog/hello holds no readable record; this run replaces what is there'))
    assert.ok(!logs.some((l) => /repository undefined/.test(l)))
  }
})

test('a dry run logs the record and writes nothing', async () => {
  const out = await run({ dryRun: true })
  assert.equal(out.decision, 'publish')
  assert.equal(gh.commits.length, 1)
  assert.ok(logs.some((l) => l.startsWith(`${RECORD}:\n+ {\n+   "schema": 1,\n+   "type": "install",\n+   "profile": "published",`)))
})

test('a record the schema refuses is never written', async () => {
  // a cue that refuses every record, as the schema would refuse a bug
  const cue = join(scratch('cue-'), 'cue')
  // it reads the configuration as the real one does
  writeFileSync(cue, `#!/bin/sh\n[ "$1" = export ] && exec '${await realCue()}' "$@"\necho "#InstallRecord.written_by: invalid value" >&2\nexit 1\n`, { mode: 0o755 })
  const out = publish(opts(), { ...deps(), cue: async () => cue })
  await assert.rejects(out, (err) => err instanceof RefusedError && err.message === 'the record of hello does not pass #InstallRecord of schema/hugs:\n#InstallRecord.written_by: invalid value')
  assert.equal(gh.commits.length, 1)
})

// --- the address ----------------------------------------------------------------

test('the installer names no address: its bytes are the same whatever the catalog', async () => {
  await run()
  const here = gh.file(SCRIPT)
  assert.doesNotMatch(here, /install\.octolab\.org|install\.example\.org|raw\.githubusercontent|octolab\/install|example\/install/)
  assert.equal(here, render(await fixtureModel(), { repository: SOURCE, name: 'hello', generator: 'octomation/install-action@v0.1.0' }), 'what render prints')
  // another catalog, of another organization
  const other = new FakeGitHub({ catalog: 'example/tools' })
  await other.listen()
  try {
    other.release(SOURCE, TAG, releaseFiles())
    other.repo(SOURCE)
    other.variables = [gateVariable()]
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

// --- the action's own directory --------------------------------------------

test('the fake refuses and keeps a request to the catalog outside the directory', async () => {
  const { catalogClient } = gh.clients()
  await assert.rejects(catalogClient.rest('GET', `/repos/${CATALOG}/contents/dist/hello?ref=main`), /403/)
  await assert.rejects(catalogClient.rest('GET', `/repos/${CATALOG}`), /403/)
  await assert.rejects(catalogClient.rest('GET', `/repos/${CATALOG}/contents/catalog/hello-world/index.json?ref=main`), /403/)
  assert.deepEqual(gh.violations, ['GET dist/hello', `GET /repos/${CATALOG}`, 'GET catalog/hello-world/index.json'])
  gh.violations.length = 0
})

test('a publication reads the ref, hugs.json, ownership.yml, the variables and catalog/<name>/ and history/<name>/, and nothing else of the catalog', async () => {
  gh.push({ 'dist/hello': '#!/bin/sh\n', 'catalog/hello-world/index.json': '{}\n', 'README.md': '# catalog\n' }, 'the hub\'s own files')
  await run()
  await run()
  const catalog = gh.requests.filter((r) => r.url.startsWith(`/repos/${CATALOG}`)).map((r) => new URL(`http://x${r.url}`).pathname.slice(`/repos/${CATALOG}`.length))
  assert.ok(catalog.length)
  for (const path of catalog) assert.match(path, /^(\/git\/ref\/heads\/main|\/contents\/hugs\.json|\/contents\/ownership\.yml|\/actions\/organization-variables|\/contents\/catalog\/hello(\/index\.json|\/install\.sh|\/icon\.svg)?|\/contents\/history\/hello(\/v\d+\.\d+\.\d+\.json|\/install\.[0-9a-f]{64}\.sh)?)$/, path)
  assert.equal(gh.file('dist/hello'), '#!/bin/sh\n', 'a file of the hub stays')
})

test('a stray file in the directory is deleted in the commit that writes the pair', async () => {
  await run()
  gh.push({ 'catalog/hello/thumb.png': 'png', 'catalog/hello/og/og.png': 'png', 'catalog/hello-world/index.json': '{}\n' }, 'v0.2.0 left these')
  gh.scope.add('hello-world')
  logs.length = 0
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.deepEqual(files(), ['catalog/hello-world/index.json', 'catalog/hello/icon.svg', 'catalog/hello/index.json', 'catalog/hello/install.sh', 'dist/index.html', 'history/hello/v1.2.3.json', 'hugs.json', 'ownership.yml'])
  assert.ok(logs.includes('catalog/hello/thumb.png: deleted, a file the contract does not name'))
  assert.ok(logs.includes('catalog/hello/og/og.png: deleted, a file the contract does not name'))
  assert.ok(warnings().some((w) => /catalog\/hello is not a whole pair: catalog\/hello\/og\/og\.png: a file the contract does not name/.test(w)))
  // the pair itself did not change: the commit only deletes
  assert.equal(gh.commits.length, 4)
  assert.equal((await run()).decision, 'unchanged')
})

test('a file where the directory should be is refused', async () => {
  gh.push({ 'catalog/hello': 'x' })
  await assert.rejects(run(), /example\/install: catalog\/hello is not a directory; a maintainer has to look at it/)
})

// --- one owner of a name, by ownership.yml; then the pair ---------------------------------

const OTHER = 'octolab/other'
// publishOther publishes tag of another repository, admitted too, under the
// name hello
async function publishOther(tag, files = retagged(tag)) {
  gh.release(OTHER, tag, files)
  gh.repo(OTHER, { id: 5 })
  gh.variables = [gateVariable({ [SOURCE_ID]: SOURCE, 5: OTHER })]
  assert.equal((await run({ callerRepository: OTHER, tag: tag, name: 'hello' })).decision, 'publish')
  logs.length = 0
}

const taken = 'hello is held by octolab/other (repository 5) in ownership.yml; choose another name, or a maintainer moves the line'

test('an installer name of another repository is refused, whatever its tag: nothing is written', async () => {
  await publishOther('v9.0.0')
  assert.equal(record().repository_id, 5)
  assert.equal(gh.file('ownership.yml'), 'hello: {"5": "octolab/other"}\n')
  const commits = gh.commits.length
  // both are admitted: the gate admits publishers, ownership.yml holds the names
  for (const o of [{}, { dryRun: true }]) await assert.rejects(run(o), (err) => err instanceof RefusedError && err.message === taken)
  assert.equal(gh.commits.length, commits)
  assert.equal(record().repository_id, 5)
  // an older tag than the record's: refused too, the history stays the other's
  gh.release(SOURCE, 'v1.0.0', retagged('v1.0.0'))
  await assert.rejects(run({ tag: 'v1.0.0' }), (err) => err.message === taken)
  assert.equal(gh.commits.length, commits)
  // revoking the records frees nothing: the line holds the name
  gh.push({ [RECORD]: null, [SCRIPT]: null, 'catalog/hello/icon.svg': null, 'history/hello/v9.0.0.json': null }, 'revoke hello')
  await assert.rejects(run(), (err) => err.message === taken)
  // a line a maintainer wrote by hand reserves a name without records
  gh.scope.add('hello-reserved')
  gh.push({ 'ownership.yml': 'hello: {"5": "octolab/other"}\nhello-reserved: {"5": "octolab/other"}\n' }, 'reserve hello-reserved')
  await assert.rejects(run({ name: 'hello-reserved' }), (err) => err.message === 'hello-reserved is held by octolab/other (repository 5) in ownership.yml; choose another name, or a maintainer moves the line')
  // another name is free; the claim keeps the lines sorted
  gh.scope.add('hello-again')
  assert.equal((await run({ name: 'hello-again' })).decision, 'publish')
  assert.equal(gh.file('ownership.yml'), `hello: {"5": "octolab/other"}\nhello-again: {"${SOURCE_ID}": "${SOURCE}"}\nhello-reserved: {"5": "octolab/other"}\n`)
})

test('a showcase whose records and ownership.yml disagree refuses, the file missing or broken too: nothing is written', async () => {
  await publishOther('v9.0.0')
  const commits = () => gh.commits.length
  // the line removed by a maintainer, the records of the other repository left
  gh.push({ 'ownership.yml': '' }, 'the line goes, the records stay')
  let before = commits()
  await assert.rejects(run(), (err) => err instanceof RefusedError && err.message === 'catalog/hello/index.json: repository 5 holds records of hello, and ownership.yml has no line of hello; the showcase is inconsistent: a maintainer adds the line of hello or removes the records, then the job runs again')
  // the line of this repository over a record of another
  gh.push({ 'ownership.yml': `hello: {"${SOURCE_ID}": "${SOURCE}"}\n` }, 'the line moved, the records stay')
  await assert.rejects(run(), (err) => err.message === `catalog/hello/index.json: repository 5 does not hold hello; ownership.yml gives it to ${SOURCE} (${SOURCE_ID}); the showcase is inconsistent: a maintainer fixes the record or the line, then the job runs again`)
  // a record of no repository and no line: refused, never replaced
  gh.push({ 'ownership.yml': '', [RECORD]: '{}\n', 'history/hello/v9.0.0.json': null }, 'a record of no repository')
  await assert.rejects(run(), (err) => err instanceof RefusedError && err.message === unreadable)
  // no file, or one that does not parse
  gh.push({ 'ownership.yml': null }, 'no file')
  await assert.rejects(run(), (err) => err.message === 'ownership.yml is missing; every showcase holds its names in it')
  for (const [text, message] of [
    ['hello: 5\n', 'ownership.yml:1: expected <name>: {"<repository id>": "owner/repo"}'],
    ['zeta: {"5": "octolab/other"}\nalpha: {"5": "octolab/other"}\n', 'ownership.yml:2: alpha is out of order; lines are sorted by name'],
    ['alpha: {"5": "octolab/other"}\nalpha: {"5": "octolab/other"}\n', 'ownership.yml:2: alpha appears twice'],
  ]) {
    gh.push({ 'ownership.yml': text }, 'a broken file')
    await assert.rejects(run(), (err) => err.message === message, text)
  }
  assert.equal(commits(), before + 6)
})

test('the line of this repository: an unreadable record is replaced, and a label that is not its owner/repo now is written again, with a notice', async () => {
  gh.push({ 'ownership.yml': `hello: {"${SOURCE_ID}": "octolab/old-name"}\n`, [RECORD]: '{}\n' }, 'a reserved name, a record of no repository')
  for (const dryRun of [true, false]) {
    logs.length = 0
    const out = await run({ dryRun })
    assert.equal(out.decision, 'publish')
    assert.ok(logs.includes(`notice: ${dryRun ? 'dry run: ' : ''}ownership.yml: the line of hello names octolab/old-name; this publication writes ${SOURCE}, the owner/repo of repository ${SOURCE_ID} now`), logs.join('\n'))
  }
  assert.equal(gh.file('ownership.yml'), `hello: {"${SOURCE_ID}": "${SOURCE}"}\n`)
  assert.equal(record().repository_id, SOURCE_ID)
  // the line as it is: no notice, nothing to write again
  logs.length = 0
  assert.equal((await run()).decision, 'unchanged')
  assert.ok(!logs.some((l) => l.includes('ownership.yml')))
})

test('a label written again alone is a commit with the history of the tag', async () => {
  await run()
  gh.push({ 'ownership.yml': `hello: {"${SOURCE_ID}": "octolab/old-name"}\n` }, 'an old label')
  // an older tag: the record stays, its history file and the line are written
  gh.release(SOURCE, 'v1.0.0', retagged('v1.0.0'))
  logs.length = 0
  const out = await run({ tag: 'v1.0.0' })
  assert.equal(out.decision, 'history')
  assert.equal(gh.file('ownership.yml'), `hello: {"${SOURCE_ID}": "${SOURCE}"}\n`)
  assert.ok(logs.some((l) => l.startsWith('notice: ownership.yml: the line of hello names octolab/old-name')))
})

test('ownership.yml is read again on every attempt: a claim meanwhile refuses', async () => {
  let moved = false
  gh.moveBeforeCommit = 1
  gh.onMove = () => {
    if (moved) return
    moved = true
    gh.push({ 'ownership.yml': 'hello: {"5": "octolab/other"}\n' }, 'another repository claims hello meanwhile')
  }
  await assert.rejects(run(), (err) => err.message === taken)
  assert.equal(gh.file(RECORD), null)
})

test('a renamed or moved repository keeps its directory: the record holds its id', async () => {
  await run()
  const moved = 'octolab/hello'
  gh.release(moved, 'v1.2.4', retagged('v1.2.4'))
  gh.repo(moved)
  const out = await run({ callerRepository: moved, tag: 'v1.2.4', name: 'hello' })
  assert.equal(out.decision, 'publish')
  assert.equal(installer().source, moved)
  assert.equal(record().repository, moved)
  assert.ok(!logs.some((l) => /holds the installer of/.test(l)))
})

test('after a rename on GitHub, the pair stays whole: an older tag goes into the history, the next one keeps since and the new name', async () => {
  await run()
  const moved = 'octolab/hello'
  // GitHub answers the old name with the renamed repository; install.sh keeps the old name
  gh.repo(moved)
  gh.release(moved, 'v1.2.2', retagged('v1.2.2'))
  gh.release(moved, 'v1.2.4', retagged('v1.2.4'))
  logs.length = 0
  const commits = gh.commits.length
  assert.equal((await run({ callerRepository: moved, tag: 'v1.2.2', name: 'hello' })).decision, 'history')
  assert.equal(gh.commits.length, commits + 1, 'the file of v1.2.2')
  assert.equal(record().repository, SOURCE, 'the record stays')
  const out = await run({ callerRepository: moved, tag: 'v1.2.4', name: 'hello' })
  assert.equal(out.decision, 'publish')
  assert.equal(record().since, TAG, 'the layout holds: since stays')
  assert.equal(installer().since, TAG)
  assert.equal(installer().source, moved)
  assert.equal(record().repository, moved)
  // the gate still names the old owner/repo: a warning to update it, the pair has none
  assert.equal(warnings().filter((w) => w.startsWith(`warning: PUB_INSTALL admits repository ${SOURCE_ID} under another owner/repo than ${moved}`)).length, 2)
  assert.deepEqual(warnings().filter((w) => !w.startsWith('warning: PUB_INSTALL')), [])
  assert.deepEqual([...gh.head().files.keys()].filter((f) => f.startsWith('history/')).sort(), ['history/hello/install.' + record().layout + '.sh', 'history/hello/v1.2.2.json', 'history/hello/v1.2.3.json', 'history/hello/v1.2.4.json'])
})

test('a missing installer next to an equal record is written', async () => {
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

test('unchanged only byte for byte: an equal record in other bytes is written again', async () => {
  await run()
  gh.push({ [RECORD]: `${JSON.stringify(record())}\n` }, 'the same record, compact')
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(gh.file(RECORD), canonical(record()))
  assert.equal((await run()).decision, 'unchanged')
})

test('a title written by hand into a record of the action is another record: the next publication writes the one of README.md again', async () => {
  await run()
  const titled = record()
  titled.project.title = 'Hello World'
  gh.push({ [RECORD]: canonical(titled) }, 'a title by hand')
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(record().project.title, 'Hello')
  assert.deepEqual(warnings(), [], 'a whole pair: no repair, just another record')
})

test('a damaged pair of a newer action is written again, with a warning', async () => {
  await run({ writtenBy: 'octomation/install-action@v0.2.0' })
  gh.push({ 'catalog/hello/notes.md': 'x' }, 'a stray file')
  logs.length = 0
  const out = await run({ writtenBy: 'octomation/install-action@v0.1.0' })
  assert.equal(out.decision, 'publish')
  assert.equal(installer().generator, 'octomation/install-action@v0.1.0')
  assert.equal(gh.file('catalog/hello/notes.md'), null)
  assert.ok(warnings().some((w) => /catalog\/hello is not a whole pair: .*notes\.md.*\. This run writes it again, and replaces the work of octomation\/install-action@v0\.2\.0$/.test(w)))
})

test('a damaged pair under a newer tag fails: rerun the release of that tag', async () => {
  gh.release(SOURCE, 'v1.2.4', retagged('v1.2.4'))
  await run({ tag: 'v1.2.4' })
  gh.push({ [SCRIPT]: null }, 'the installer goes')
  const commits = gh.commits.length
  await assert.rejects(run(), (err) => err instanceof RefusedError && /^catalog\/hello holds the record of v1\.2\.4, newer than v1\.2\.3, and the pair is not whole: catalog\/hello: no install\.sh\. This run cannot make the installer of v1\.2\.4: rerun the release of v1\.2\.4$/.test(err.message))
  assert.equal(gh.commits.length, commits)
  // the rerun of v1.2.4 repairs it
  assert.equal((await run({ tag: 'v1.2.4' })).decision, 'publish')
  assert.equal((await run()).decision, 'history')
})

test('the gate is read again at each attempt: one that changes between two refuses', async () => {
  gh.moveBeforeCommit = 1
  gh.onMove = () => (gh.variables = [gateVariable({ 5: OTHER })])
  await assert.rejects(run(), new RegExp(`example/install does not admit octomation/hello \\(repository ${SOURCE_ID}\\)`))
  assert.equal(gh.file(RECORD), null)
  const reads = gh.requests.filter((r) => r.url.startsWith(`/repos/${CATALOG}/actions/organization-variables`))
  assert.equal(reads.length, 2, 'once per attempt')
})

// --- how far back an installer goes ---------------------------------------------

// publishes tag of the given files, then returns the record
async function release(tag, files, o = {}) {
  gh.release(SOURCE, tag, files)
  logs.length = 0
  const out = await run({ tag: tag, ...o })
  return { out, record: record() }
}

test('another checksum algorithm, or another wrapping directory, is another layout', async () => {
  const base = layoutOf(await modelOfFiles(retagged('v1.3.0')))
  for (const o of [{ algorithm: 'sha512' }, { wrap: 'hello' }, { wrap: '' }]) {
    const l = layoutOf(await modelOfFiles(variant('v1.3.0', o)))
    assert.notEqual(l, base, JSON.stringify(o))
  }
  // the version is not in the layout
  assert.equal(layoutOf(await fixtureModel()), base)
})

test('the next release of the same layout keeps since; one of another layout starts it again, with a warning', async () => {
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

test('a release the catalog never saw ends the range', async () => {
  await release('v1.0.0', retagged('v1.0.0'))
  gh.release(SOURCE, 'v1.1.0', retagged('v1.1.0'))
  // a draft and a prerelease are not releases in between
  gh.release(SOURCE, 'v1.1.1', retagged('v1.1.1'), { draft: true })
  gh.release(SOURCE, 'v1.1.2-rc.1', retagged('v1.1.2'), { prerelease: true })
  const r = await release('v1.2.0', retagged('v1.2.0'))
  assert.equal(r.record.since, 'v1.2.0')
  assert.deepEqual(warnings(), ['warning: v1.2.0 installs from v1.2.0, no longer from v1.0.0: the catalog never saw v1.1.0, released after v1.0.0; set the input since to v1.0.0 if they keep the layout of v1.2.0'])
})

test('layouts A, B, A with B never published: the claim, the late B, the correction', async () => {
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
      err.message === 'example/install: the installer of v1.2.0 says it installs from v1.0.0, and v1.1.0 is of another layout: set the input since to v1.2.0, or to a release after v1.1.0 that you vouch for, and publish v1.2.0 again',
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
  // and stays unchanged on the next run; B goes into the history now
  assert.equal((await release('v1.2.0', A2)).out.decision, 'unchanged')
  assert.equal((await release('v1.1.0', B)).out.decision, 'history')
})

test('a name another repository left (its record, history and line removed) starts at its own tag, whatever its layout', async () => {
  await publishOther('v1.0.0')
  gh.push({ ...Object.fromEntries([...gh.head().files.keys()].filter((f) => /^(catalog|history)\/hello\//.test(f)).map((f) => [f, null])), 'ownership.yml': '' }, 'revoke hello, a maintainer frees the name')
  const r = await release('v1.2.0', retagged('v1.2.0'))
  assert.equal(r.record.since, 'v1.2.0')
  assert.deepEqual(warnings(), [])
})

test('a claim is refused later than the tag, with a release in the range that lacks a file, and over a record of another layout', async () => {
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
  await assert.rejects(run({ tag: 'v1.2.0', since: 'v1.0.0' }), (err) => err.message === 'since v1.0.0: the installer of v1.1.0 in catalog/hello is of another layout than v1.2.0, and v1.1.0 is not older than v1.0.0; set since to a release after v1.1.0')
  // a claim after it is the project's word
  const r = await release('v1.2.0', retagged('v1.2.0'), { since: 'v1.2.0' })
  assert.equal(r.record.since, 'v1.2.0')
})

test('the checksums file is read as the installer reads it: the first line of the name, its sum as written', async () => {
  const { sumOf } = await import('../scripts/published.mjs')
  const [a, b] = ['a'.repeat(64), 'b'.repeat(64)]
  assert.equal(sumOf(`${a}  x.tar.gz\n${b}  x.tar.gz\n`, 'x.tar.gz'), a)
  assert.equal(sumOf(`0  x.tar.gz\n${a}  x.tar.gz\n`, 'x.tar.gz'), '0', 'a malformed first line is the one the installer takes')
  assert.equal(sumOf(`${a.toUpperCase()} *x.tar.gz\n`, 'x.tar.gz'), a.toUpperCase(), 'upper case stays: the installer compares it literally')
  assert.equal(sumOf(`${a}  x.tar.gz\r\n`, 'x.tar.gz'), null, 'a carriage return is part of the name for awk')
  assert.equal(sumOf(`${a}  y.tar.gz\n`, 'x.tar.gz'), null)
})

test('series changes refresh the card and preserve tagged guides, script and history', async () => {
  const guides = { human: 'docs/', agent: 'docs/agents/' }
  const topics = ['kind--cli', 'family--lab', 'theme--dev-workflow']
  gh.repo(SOURCE, { topics: [...topics, 'series--tools'] })
  gh.trees.get(`${SOURCE.toLowerCase()}@${TAG}`).set('.github/hugs.json', JSON.stringify({ guides }))
  await run()
  assert.deepEqual(record().project.guides, guides)
  assert.equal(record().project.series, 'tools')
  const script = gh.file(SCRIPT)
  const history = gh.file(`history/hello/${TAG}.json`)
  assert.ok(history && script)
  gh.repo(SOURCE, { topics })
  await run()
  assert.ok(!Object.hasOwn(record().project, 'series'))
  assert.deepEqual(record().project.guides, guides)
  assert.equal(gh.file(SCRIPT), script)
  assert.equal(gh.file(`history/hello/${TAG}.json`), history)
})

test('an invalid declaration in the release commit stops publication before a write', async () => {
  gh.trees.get(`${SOURCE.toLowerCase()}@${TAG}`).set('.github/hugs.json', '{"guides":{"human":"../outside"}}')
  const before = gh.head()
  await assert.rejects(run(), /hugs\.json/)
  assert.equal(gh.head(), before)
})
