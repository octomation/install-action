// The contract: #InstallRecord of schema/hugs/, the copy of the package of
// Hugs, checked with the real cue on the card the action writes and on
// cards it must refuse, the directory of a name, and the gate's reading of
// PUB_INSTALL. A card of the previous contract is refused with the fix.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readFileSync } from 'node:fs'

import { layoutOf } from '../scripts/artifacts.mjs'
import { ensureCue } from '../scripts/cue.mjs'
import { PACKAGE, SCHEMAS, vet } from '../scripts/schema.mjs'
import { decide, registration, registryOf, sharing, VARIABLE } from '../scripts/gate.mjs'
import { render } from '../scripts/installer.mjs'
import { canonical, cardOf, commands, compareInstaller, inspectPair, installRecord, pairProblems, recordPath, scriptPath, urlFits } from '../scripts/record.mjs'
import { fixtureModel } from './fake.mjs'

const HELLO = await fixtureModel(['hello'])

const cue = await ensureCue()

test('cardOf reads the emoji and the text of a description', () => {
  assert.deepEqual(cardOf('📦 Publishes the curl installer of a release.'), { emoji: '📦', about: 'Publishes the curl installer of a release.' })
  assert.deepEqual(cardOf('No emoji here'), { emoji: null, about: 'No emoji here' })
  assert.deepEqual(cardOf(null), { emoji: null, about: null })
  assert.deepEqual(cardOf('👋'), { emoji: '👋', about: null })
  assert.deepEqual(cardOf('#️⃣ Hash'), { emoji: null, about: '#️⃣ Hash' }, 'a keycap is not a pictograph')
  assert.deepEqual(cardOf('ℹ️ Info'), { emoji: null, about: 'Info', dropped: 'ℹ️' }, 'a letter to Unicode is dropped')
})

test('PUB_INSTALL is a JSON object of name to repository id', () => {
  assert.equal(VARIABLE, 'PUB_INSTALL')
  assert.deepEqual(registryOf('{"hello": 7}'), { registry: { hello: 7 } })
  for (const value of ['', '{', 'null', '[]', '"x"', '{"hello": "7"}', '{"hello": 0}', '{"hello": 1.5}']) assert.ok(registryOf(value).error, value)
  assert.deepEqual(decide({ hello: 7 }, { name: 'hello', repositoryId: 7 }), { admitted: true })
  assert.deepEqual(decide({ hello: 7 }, { name: 'hello', repositoryId: 8 }), { admitted: false, why: 'taken' })
  assert.deepEqual(decide({ hello: 7 }, { name: 'other', repositoryId: 7 }), { admitted: false, why: 'unknown' })
  assert.deepEqual(decide({}, { name: 'toString', repositoryId: 7 }), { admitted: false, why: 'unknown' }, 'only own keys')
})

test('the registration reads, adds, writes the value back and reads it again, and never narrows the sharing', () => {
  const cmd = registration({ catalog: 'octolab/install', name: 'hello', repository: 'octomation/hello' })
  assert.equal(
    cmd,
    `id="$(gh api repos/octomation/hello -q .id)" && v="$(gh variable get PUB_INSTALL --org octolab)" ` +
      `&& v="$(printf '%s' "$v" | jq -ce --arg p hello --argjson id "$id" '. + {($p): $id}')" ` +
      `&& gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL -f value="$v" ` +
      `&& gh variable get PUB_INSTALL --org octolab | jq -e --arg p hello --argjson id "$id" '.[$p] == $id'`,
  )
  // the first one creates the variable, which POST refuses when it exists
  assert.equal(
    registration({ catalog: 'octolab/install', name: 'hello', repository: 'octomation/hello', first: true }),
    `id="$(gh api repos/octomation/hello -q .id)" && cid="$(gh api repos/octolab/install -q .id)" ` +
      `&& v="$(jq -cn --arg p hello --argjson id "$id" '{($p): $id}')" ` +
      `&& gh api -X POST orgs/octolab/actions/variables -f name=PUB_INSTALL -f value="$v" -f visibility=selected -F "selected_repository_ids[]=$cid" ` +
      `&& gh variable get PUB_INSTALL --org octolab | jq -e --arg p hello --argjson id "$id" '.[$p] == $id'`,
  )
  assert.equal(sharing('octolab/install'), 'gh api -X PUT orgs/octolab/actions/variables/PUB_INSTALL/repositories/$(gh api repos/octolab/install -q .id)')
})

test('urlFits: a URL of the schema that the URL parser reads with a host', () => {
  for (const u of ['https://hello.example', 'https://hello.example/', 'https://h:443/x?y#z']) assert.ok(urlFits(u), u)
  for (const u of [null, '', 'http://a.b/', 'https:///x', 'https://', 'https://:80/', 'https://a.b:99999/', 'https://u@a.b/', 'https://a b/', 'https://a.b/"']) assert.ok(!urlFits(u), String(u))
})

// --- the card -------------------------------------------------------------------

const CORE = {
  repository_id: 7,
  repository: 'octomation/hello',
  tag: 'v1.2.3',
  sha: 'f'.repeat(40),
  published_at: '2026-12-03T10:20:30Z',
  slogan: 'Says hello',
  links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3' },
  project: { title: 'Hello', about: 'Says hello', description: null, emoji: '👋', url: 'https://hello.octolab.org/', kind: 'cli', theme: null, family: null, status: 'active', archived: false, fork: false, upstream: null, license: 'MIT' },
  icon: 'icon.svg',
}
const ICON = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
const card = (o = {}) =>
  installRecord({
    name: 'hello',
    core: { ...CORE, ...o.core },
    since: 'v1.0.0',
    platforms: HELLO.platforms.map((p) => p.platform),
    binaries: commands(HELLO),
    checksum: HELLO.algorithm,
    layout: layoutOf(HELLO),
    writtenBy: 'octomation/install-action@v0.3.3',
    ...o.record,
  })
function set(o = {}) {
  const rec = card(o)
  const script = render(HELLO, { repository: 'octomation/hello', name: 'hello', generator: 'octomation/install-action@v0.3.3', since: 'v1.0.0', ...o.render })
  const files = new Map([
    ['index.json', Buffer.from(canonical(rec))],
    ['install.sh', Buffer.from(script)],
  ])
  if (rec.icon) files.set('icon.svg', ICON)
  return files
}
const vetCard = async (b) => vet(cue, b)
const check = (record) => vet(cue, Buffer.from(canonical(record)))

test('the schema ships with the package and takes the card the action writes: contract 1, facts and neighbours', () => {
  assert.match(PACKAGE, /schema\/hugs$/)
  assert.deepEqual(SCHEMAS.map((f) => f.slice(PACKAGE.length + 1)), ['brew.cue', 'changelog.cue', 'core.cue', 'install.cue', 'schema.cue', 'skills.cue', 'vanity.cue'], 'the whole package, one directory')
  assert.match(readFileSync(SCHEMAS[3], 'utf8'), /^#InstallRecord: \{$/m)
  assert.equal(recordPath('hello'), 'catalog/hello/index.json')
  assert.equal(scriptPath('hello'), 'catalog/hello/install.sh')
  const r = card()
  assert.equal(r.schema, 1)
  assert.deepEqual(r.platforms, [...new Set(r.platforms)].sort(), 'sorted, once each')
  assert.equal(r.script, 'install.sh')
  assert.deepEqual([r.type, r.written_by, r.neighbors], ['install', 'octomation/install-action@v0.3.3', []])
  assert.deepEqual(Object.keys(r), ['schema', 'type', 'profile', 'repository_id', 'repository', 'tag', 'sha', 'published_at', 'slogan', 'links', 'written_by', 'project', 'neighbors', 'icon', 'since', 'platforms', 'binaries', 'checksum', 'layout', 'script', 'version_command', 'notice'])
  assert.deepEqual(Object.keys(r.project), ['name', 'title', 'about', 'description', 'emoji', 'url', 'kind', 'theme', 'family', 'status', 'archived', 'fork', 'upstream', 'license'])
  assert.deepEqual(check(r), [])
  const neighbors = [{ type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: 'v1.2.3', notes: null, slogan: 'Says hello' }]
  assert.deepEqual(card({ record: { neighbors } }).neighbors, neighbors)
  assert.deepEqual(check({ ...r, neighbors }), [])
  assert.deepEqual(check({ ...r, version_command: 'hello --version', notice: 'Needs a terminal.' }), [])
  assert.deepEqual(check({ ...r, since: r.tag, checksum: 'sha512' }), [])
  // no name is reserved: which names a catalog serves is its own rule
  for (const name of ['index', 'vendor', 'lookup', '404', 'icons']) assert.deepEqual(check({ ...r, project: { ...r.project, name } }), [], name)
  for (const url of ['https://hello.example', 'https://hello.example:8443/a?b=c#d', 'https://a-b.c-d.example/']) assert.deepEqual(check({ ...r, project: { ...r.project, url } }), [], url)
})

test('the schema refuses what a catalog must not hold', () => {
  const r = card()
  const project = (o) => ({ ...r, project: { ...r.project, ...o } })
  const link = { type: 'brew', showcase: 'example/homebrew-tap', name: 'hello', tag: 'v1.2.3', package: 'formula', service: false }
  for (const [what, bad] of [
    ['an unknown key', { ...r, hub: {} }],
    ['a missing key', (({ links, ...rest }) => rest)(r)],
    ['schema 2', { ...r, schema: 2 }],
    ['another type', { ...r, type: 'brew' }],
    ['no type', (({ type, ...rest }) => rest)(r)],
    ['no neighbors', (({ neighbors, ...rest }) => rest)(r)],
    ['a link of the previous contract', { ...r, link: { url: 'https://install.example.org/catalog/hello/', install: [] } }],
    ['a publisher for written_by', (({ written_by, ...rest }) => ({ ...rest, publisher: written_by }))(r)],
    ['neighbours of the previous contract', { ...r, neighbors: { brew: { url: 'https://brew.example.org/catalog/hello/' } } }],
    ['a neighbour with its url', { ...r, neighbors: [{ ...link, url: 'https://brew.example.org/catalog/hello/' }] }],
    ['a neighbour with its commands', { ...r, neighbors: [{ ...link, install: [{ id: 'brew', command: 'brew install example/tap/hello' }] }] }],
    ['a neighbour without its showcase', { ...r, neighbors: [(({ showcase, ...rest }) => rest)(link)] }],
    ['two neighbours of one type into one showcase', { ...r, neighbors: [link, { ...link, name: 'hello-next' }] }],
    ['a name that is not kebab-case', project({ name: 'Hello' })],
    ['a script elsewhere', { ...r, script: 'dist/hello' }],
    ['no since', (({ since, ...rest }) => rest)(r)],
    ['a since that is no tag', { ...r, since: 'v1.0' }],
    ['no checksum', (({ checksum, ...rest }) => rest)(r)],
    ['an algorithm the installer does not verify', { ...r, checksum: 'md5' }],
    ['no layout', (({ layout, ...rest }) => rest)(r)],
    ['a layout that is no sha256', { ...r, layout: 'sha256:'.concat('a'.repeat(64)) }],
    ['a URL without a host', project({ url: 'https:///hello' })],
    ['a URL of nothing', project({ url: 'https://' })],
    ['a URL with credentials', project({ url: 'https://u:p@hello.example/' })],
    ['a release link of another tag', { ...r, links: { release: 'https://github.com/octomation/hello/releases/tag/v9.9.9' } }],
    ['a prerelease', { ...r, tag: 'v1.2.3-rc.1', links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3-rc.1' } }],
    ['a short sha', { ...r, sha: 'f'.repeat(7) }],
    ['a time with fractions', { ...r, published_at: '2026-12-03T10:20:30.123Z' }],
    ['a time not in UTC', { ...r, published_at: '2026-12-03T10:20:30+03:00' }],
    ['no platforms', { ...r, platforms: [] }],
    ['unsorted platforms', { ...r, platforms: [...r.platforms].reverse() }],
    ['a platform that is not os/arch', { ...r, platforms: ['linux'] }],
    ['a binary with a space', { ...r, binaries: ['hello world'] }],
    ['a repository id of zero', { ...r, repository_id: 0 }],
    ['an http homepage', project({ url: 'http://hello.octolab.org/' })],
    ['a word for an emoji', project({ emoji: 'hi' })],
    ['no title', { ...r, project: (({ title, ...rest }) => rest)(r.project) }],
    ['an empty title', project({ title: '' })],
    ['a title of two lines', project({ title: 'Tact\nReminders' })],
    ['an about of two lines', project({ about: 'Says\nhello' })],
    ['a writer of no version', { ...r, written_by: 'octomation/install-action' }],
    ['a binary that is a path', { ...r, binaries: ['..'] }],
    ['a binary that is a dot', { ...r, binaries: ['.'] }],
    ['a URL that leaves its quotes', project({ url: 'https://"><script>alert(1)</script>' })],
    ['a URL with a control', project({ url: 'https://a.b/\u0001' })],
    ['ASCII for an emoji', project({ emoji: '"><!--' })],
    ['a version command of no binary', { ...r, version_command: 'sh -c id' }],
    ['no release', { ...r, published_at: null }],
    ['a thumb', { ...r, thumb: null }],
  ]) {
    assert.notDeepEqual(check(bad), [], what)
  }
})

const problems = (files, name = 'hello') => pairProblems({ name, files, vet: vetCard })
const one = async (files, re, name) => {
  const p = await problems(files, name)
  assert.equal(p.length, 1, p.join('\n'))
  assert.match(p[0], re)
}

test('pairProblems: a whole pair has none; each break is one line', async () => {
  assert.deepEqual(await problems(set()), [])
  assert.deepEqual(await problems(set({ core: { icon: null } })), [])
  const noIcon = () => set({ core: { icon: null } })
  await one(new Map([...noIcon(), ['icon.svg', null]]), /^catalog\/hello\/icon\.svg: a file the contract does not name; the directory holds index\.json and install\.sh, and icon\.svg when the record names it$/)
  await one(new Map([...set()].filter(([f]) => f !== 'install.sh')), /^catalog\/hello: no install\.sh$/)
  await one(new Map([...noIcon()].filter(([f]) => f !== 'index.json')), /^catalog\/hello: no index\.json$/)
  await one(new Map([...noIcon(), ['index.json', Buffer.from('{')]]), /^catalog\/hello\/index\.json: not JSON$/)
  await one(new Map([...noIcon(), ['index.json', Buffer.from('{"schema": 1, "type": "install"}\n')]]), /^catalog\/hello\/index\.json does not pass #InstallRecord of schema\/hugs: /)
  await one(set({ core: { tag: 'v1.2.4', links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.4' } } }), /^catalog\/hello\/install\.sh does not agree with index\.json: tag is "v1\.2\.4" in index\.json, "v1\.2\.3" in install\.sh$/)
  await one(set({ render: { since: 'v1.1.0' } }), /since is "v1\.0\.0" in index\.json, "v1\.1\.0" in install\.sh$/)
  await one(set({ record: { layout: 'b'.repeat(64) } }), /layout is "b{64}" in index\.json/)
  await one(set({ record: { checksum: 'sha512' } }), /checksum is "sha512" in index\.json, "sha256" in install\.sh/)
  await one(set({ render: { generator: 'octomation/install-action@v0.4.1' } }), /written_by is "octomation\/install-action@v0\.3\.3" in index\.json/)
  await one(new Map([...set(), ['install.sh', Buffer.from('#!/bin/sh\necho hi\n')]]), /^catalog\/hello\/install\.sh is not an installer of install-action$/)
  // the record of hello in the directory of hi
  const elsewhere = await problems(set(), 'hi')
  assert.match(elsewhere[0], /^catalog\/hi\/index\.json: the record of hello in the directory of hi$/)
  // since later than tag: the schema cannot see it
  await one(set({ record: { since: 'v1.2.4' }, render: { since: 'v1.2.4' } }), /^catalog\/hello\/index\.json: since v1\.2\.4 is later than tag v1\.2\.3$/)
})

test('check refuses a card of the previous contract, or of the form of v0.1.0 to v0.3.0, naming the fix', async () => {
  const of = (record) => new Map([...set(), ['index.json', Buffer.from(canonical(record))]])
  const { type, written_by: publisher, neighbors, ...rest } = card()
  const fix = /^catalog\/hello\/index\.json: data of the previous contract: publish it again with an action of the new contract \(install-action v0\.3\.4 or later\), once the showcase has moved to it$/
  // as v0.3.3 wrote it: publisher, its link; as v0.3.1 to v0.3.2: schema 2
  await one(of({ ...rest, publisher, link: { url: 'https://install.example.org/catalog/hello/', install: [] } }), fix)
  await one(of({ ...rest, schema: 2, publisher }), fix)
  // a card of this contract that kept one field of the previous one
  await one(of({ ...card(), link: { url: 'https://install.example.org/catalog/hello/' } }), fix)
  const old = { schema: 1, name: 'hello', project: { title: null, emoji: null, about: null, url: null }, repository: 'octomation/hello', repository_id: 7, tag: 'v1.2.3' }
  await one(new Map([...set({ core: { icon: null } }), ['index.json', Buffer.from(canonical(old))]]), /^catalog\/hello\/index\.json: a record of the form install-action v0\.1\.0 to v0\.3\.0 wrote, which no version reads any more: publish hello again, or remove catalog\/hello\/ \(revoke\)$/)
})

test('the directory holds icon.svg exactly when the record names it, and the icon of 2.6', async () => {
  await one(new Map([...set()].filter(([f]) => f !== 'icon.svg')), /^catalog\/hello: no icon\.svg, which index\.json names$/)
  await one(new Map([...set({ core: { icon: null } }), ['icon.svg', ICON]]), /^catalog\/hello\/icon\.svg: a file the contract does not name/)
  await one(new Map([...set(), ['icon.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')]]), /^catalog\/hello\/icon\.svg: not an icon a hub takes \(https:\/\/install-action\.octolab\.org\/hubs\/\): /)
})

test('an installer that downloads from another name is a warning only when GitHub confirms it is the repository of the record', async () => {
  const renamed = set({ core: { repository: 'octolab/hello', links: { release: 'https://github.com/octolab/hello/releases/tag/v1.2.3' } } })
  const record = JSON.parse(renamed.get('index.json'))
  const script = renamed.get('install.sh').toString('utf8')
  const asked = []
  const ids = (id) => async (n) => (asked.push(n), id)
  let c = await compareInstaller(record, script, { resolveId: ids(7) })
  assert.equal(c.problem, null)
  assert.match(c.warning, /^install\.sh downloads from octomation\/hello, the name of repository 7 at its publication, now octolab\/hello/)
  assert.deepEqual(asked, ['octomation/hello'], 'OWNER/REPO of the installer, what it downloads from')
  for (const [resolveId, why] of [
    [null, 'nothing here can confirm they are one repository'],
    [ids(8), 'octomation/hello is another repository on GitHub'],
    [ids(null), 'GitHub has no repository octomation/hello'],
    [async () => { throw new Error('fetch failed') }, 'GitHub could not confirm they are one repository: fetch failed'],
  ]) {
    c = await compareInstaller(record, script, { resolveId })
    assert.equal(c.warning, null)
    assert.equal(c.problem, `install.sh does not agree with index.json: install.sh downloads from octomation/hello, index.json is of octolab/hello (repository 7), and ${why}`)
  }
  // the same name: nothing is asked
  asked.length = 0
  assert.deepEqual(await compareInstaller(JSON.parse(set().get('index.json')), set().get('install.sh').toString('utf8'), { resolveId: ids(8) }), { problem: null, warning: null })
  assert.deepEqual(asked, [])
  const r = await inspectPair({ name: 'hello', files: renamed, vet: vetCard, resolveId: ids(7) })
  assert.deepEqual(r.problems, [])
  assert.equal(r.warnings.length, 1)
})
