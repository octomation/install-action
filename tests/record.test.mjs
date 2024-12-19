// The contract a catalog pins: schema/core.cue and schema/install.cue,
// checked with the real cue on records of both forms and on records it must
// refuse, the directory of a name, and the gate's reading of PUB_INSTALL.
// The records of schema 1 are what v0.1.0 to v0.3.0 wrote: a catalog keeps
// reading them until a publication of schema 2 replaces them.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { layoutOf } from '../scripts/artifacts.mjs'
import { ensureCue } from '../scripts/cue.mjs'
import { SCHEMA, vet } from '../scripts/schema.mjs'
import { decide, registration, registryOf, sharing, VARIABLE } from '../scripts/gate.mjs'
import { render } from '../scripts/installer.mjs'
import { canonical, cardOf, commands, compareInstaller, inspectPair, installRecord as installRecordV2, installRecordV1 as installRecord, pairProblems, recordPath, scriptPath, urlFits } from '../scripts/record.mjs'
import { fixtureModel } from './fake.mjs'

const HELLO = await fixtureModel(['hello'])

const cue = await ensureCue()

const good = () =>
  installRecord({
    name: 'hello',
    emoji: '👋',
    about: 'Says hello',
    url: 'https://hello.octolab.org/',
    repository: 'octomation/hello',
    repositoryId: 7,
    tag: 'v1.2.3',
    since: 'v1.0.0',
    sha: 'f'.repeat(40),
    publishedAt: '2026-12-03T10:20:30Z',
    platforms: ['linux/amd64', 'darwin/arm64', 'linux/amd64'],
    binaries: ['hello', 'hello-helper'],
    checksum: 'sha256',
    layout: 'a'.repeat(64),
    publisher: 'octomation/install-action@v0.3.0',
  })
const check = (record) => vet(cue, Buffer.from(canonical(record)))

test('the schema ships with the package and takes what the action writes', () => {
  assert.match(SCHEMA, /schema\/install\.cue$/)
  const r = good()
  assert.deepEqual(r.platforms, ['darwin/arm64', 'linux/amd64'], 'sorted, once each')
  assert.equal(r.script, 'install.sh')
  assert.equal(recordPath('hello'), 'catalog/hello/index.json')
  assert.equal(scriptPath('hello'), 'catalog/hello/install.sh')
  assert.deepEqual(check(r), [])
  assert.deepEqual(check({ ...r, publisher: 'manual' }), [], 'a record written by hand')
  assert.equal(r.project.title, null, 'the action writes no title')
  assert.deepEqual(Object.keys(r.project), ['title', 'emoji', 'about', 'url'], 'in the order of the schema')
  assert.deepEqual(check({ ...r, project: { title: null, emoji: null, about: null, url: null } }), [])
  // a title for people, written by hand
  for (const title of ['Tact Reminders', 'Ж'.repeat(64)]) {
    assert.deepEqual(check({ ...r, publisher: 'manual', project: { ...r.project, title } }), [], title)
  }
  assert.deepEqual(check({ ...r, since: r.tag, checksum: 'sha512' }), [])
  // no name is reserved: which names a catalog serves is its own rule
  for (const name of ['index', 'vendor', 'lookup', '404', 'icons']) assert.deepEqual(check({ ...r, name }), [], name)
  for (const url of ['https://hello.example', 'https://hello.example:8443/a?b=c#d', 'https://a-b.c-d.example/']) assert.deepEqual(check({ ...r, project: { ...r.project, url } }), [], url)
})

test('the schema refuses what a catalog must not hold', () => {
  const r = good()
  for (const [what, bad] of [
    ['an unknown key', { ...r, hub: {} }],
    ['a missing key', (({ links, ...rest }) => rest)(r)],
    ['another schema', { ...r, schema: 2 }],
    ['a name that is not kebab-case', { ...r, name: 'Hello' }],
    ['a script elsewhere', { ...r, script: 'dist/hello' }],
    ['no since', (({ since, ...rest }) => rest)(r)],
    ['a since that is no tag', { ...r, since: 'v1.0' }],
    ['no checksum', (({ checksum, ...rest }) => rest)(r)],
    ['an algorithm the installer does not verify', { ...r, checksum: 'md5' }],
    ['no layout', (({ layout, ...rest }) => rest)(r)],
    ['a layout that is no sha256', { ...r, layout: 'sha256:'.concat('a'.repeat(64)) }],
    ['a URL without a host', { ...r, project: { ...r.project, url: 'https:///hello' } }],
    ['a URL of nothing', { ...r, project: { ...r.project, url: 'https://' } }],
    ['a URL with credentials', { ...r, project: { ...r.project, url: 'https://u:p@hello.example/' } }],
    ['a URL with an empty label', { ...r, project: { ...r.project, url: 'https://hello..example/' } }],
    ['a release link of another tag', { ...r, links: { release: 'https://github.com/octomation/hello/releases/tag/v9.9.9' } }],
    ['a prerelease', { ...r, tag: 'v1.2.3-rc.1', links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3-rc.1' } }],
    ['a short sha', { ...r, sha: 'f'.repeat(7) }],
    ['a time with fractions', { ...r, published_at: '2026-12-03T10:20:30.123Z' }],
    ['a time not in UTC', { ...r, published_at: '2026-12-03T10:20:30+03:00' }],
    ['no platforms', { ...r, platforms: [] }],
    ['unsorted platforms', { ...r, platforms: ['linux/amd64', 'darwin/arm64'] }],
    ['a platform that is not os/arch', { ...r, platforms: ['linux'] }],
    ['a binary with a space', { ...r, binaries: ['hello world'] }],
    ['a repository id of zero', { ...r, repository_id: 0 }],
    ['an http homepage', { ...r, project: { ...r.project, url: 'http://hello.octolab.org/' } }],
    ['a word for an emoji', { ...r, project: { ...r.project, emoji: 'hi' } }],
    ['no title', { ...r, project: (({ title, ...rest }) => rest)(r.project) }],
    ['an empty title', { ...r, project: { ...r.project, title: '' } }],
    ['a title of two lines', { ...r, project: { ...r.project, title: 'Tact\nReminders' } }],
    ['a title of 65 runes', { ...r, project: { ...r.project, title: 'Ж'.repeat(65) } }],
    ['an about of two lines', { ...r, project: { ...r.project, about: 'Says\nhello' } }],
    ['a publisher of no version', { ...r, publisher: 'octomation/install-action' }],
    ['a binary that is a path', { ...r, binaries: ['..'] }],
    ['a binary that is a dot', { ...r, binaries: ['.'] }],
    ['a URL that leaves its quotes', { ...r, project: { ...r.project, url: 'https://"><script>alert(1)</script>' } }],
    ['a URL with a control', { ...r, project: { ...r.project, url: 'https://a.b/\u0001' } }],
    ['ASCII for an emoji', { ...r, project: { ...r.project, emoji: '"><!--' } }],
    ['a repository that is a path', { ...r, repository: 'octomation/..', links: { release: 'https://github.com/octomation/../releases/tag/v1.2.3' } }],
  ]) {
    assert.notDeepEqual(check(bad), [], what)
  }
})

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

// a whole pair of the fixture, as publish writes it
function pair(o = {}) {
  const m = HELLO
  const rec = installRecord({
    name: 'hello',
    repository: 'octomation/hello',
    repositoryId: 7,
    tag: 'v1.2.3',
    since: 'v1.0.0',
    sha: 'f'.repeat(40),
    publishedAt: '2026-12-03T10:20:30Z',
    platforms: m.platforms.map((p) => p.platform),
    binaries: commands(m),
    checksum: m.algorithm,
    layout: layoutOf(m),
    publisher: 'octomation/install-action@v0.3.0',
    ...o.record,
  })
  const script = render(m, { repository: 'octomation/hello', name: 'hello', generator: 'octomation/install-action@v0.3.0', since: 'v1.0.0', ...o.render })
  return new Map([
    ['index.json', Buffer.from(canonical(rec))],
    ['install.sh', Buffer.from(script)],
  ])
}
const problems = (files, name = 'hello') => pairProblems({ name, files, vet: async (b) => vet(cue, b) })

test('pairProblems: a whole pair has none; each break is one line', async () => {
  assert.deepEqual(await problems(pair()), [])
  const one = async (files, re, name) => {
    const p = await problems(files, name)
    assert.equal(p.length, 1, p.join('\n'))
    assert.match(p[0], re)
  }
  await one(new Map([...pair(), ['icon.svg', null]]), /^catalog\/hello\/icon\.svg: a file the contract does not name; the directory holds index\.json and install\.sh, and icon\.svg when the record names it$/)
  await one(new Map([...pair()].filter(([f]) => f !== 'install.sh')), /^catalog\/hello: no install\.sh$/)
  await one(new Map([...pair()].filter(([f]) => f !== 'index.json')), /^catalog\/hello: no index\.json$/)
  await one(new Map([...pair(), ['index.json', Buffer.from('{')]]), /^catalog\/hello\/index\.json: not JSON$/)
  await one(new Map([...pair(), ['index.json', Buffer.from('{"schema": 1}\n')]]), /^catalog\/hello\/index\.json does not pass schema\/install\.cue: /)
  await one(pair({ record: { tag: 'v1.2.4' } }), /^catalog\/hello\/install\.sh does not agree with index\.json: tag is "v1\.2\.4" in index\.json, "v1\.2\.3" in install\.sh$/)
  await one(pair({ render: { since: 'v1.1.0' } }), /since is "v1\.0\.0" in index\.json, "v1\.1\.0" in install\.sh$/)
  await one(pair({ record: { layout: 'b'.repeat(64) } }), /layout is "b{64}" in index\.json/)
  await one(pair({ record: { checksum: 'sha512' } }), /checksum is "sha512" in index\.json, "sha256" in install\.sh/)
  await one(pair({ render: { generator: 'octomation/install-action@v0.3.1' } }), /publisher is "octomation\/install-action@v0\.3\.0" in index\.json/)
  await one(new Map([...pair(), ['install.sh', Buffer.from('#!/bin/sh\necho hi\n')]]), /^catalog\/hello\/install\.sh is not an installer of install-action$/)
  await one(pair(), /^catalog\/hi\/index\.json: the record of hello in the directory of hi$/, 'hi')
  // since later than tag: the schema cannot see it
  await one(pair({ record: { since: 'v1.2.4' }, render: { since: 'v1.2.4' } }), /^catalog\/hello\/index\.json: since v1\.2\.4 is later than tag v1\.2\.3$/)
  // a record by hand keeps the installer of the action that wrote it
  assert.deepEqual(await problems(pair({ record: { publisher: 'manual' } })), [])
})

// --- schema 2 ---------------------------------------------------------------------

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
function set2(o = {}) {
  const m = HELLO
  const rec = installRecordV2({
    name: 'hello',
    core: { ...CORE, ...o.core },
    since: 'v1.0.0',
    platforms: m.platforms.map((p) => p.platform),
    binaries: commands(m),
    checksum: m.algorithm,
    layout: layoutOf(m),
    publisher: 'octomation/install-action@v0.3.1',
    ...o.record,
  })
  const script = render(m, { repository: 'octomation/hello', name: 'hello', generator: 'octomation/install-action@v0.3.1', since: 'v1.0.0', ...o.render })
  const files = new Map([
    ['index.json', Buffer.from(canonical(rec))],
    ['install.sh', Buffer.from(script)],
  ])
  if (rec.icon) files.set('icon.svg', ICON)
  return files
}
const vet2 = async (b) => vet(cue, b)

test('schema 2: the record of the core and the channel passes #Record and #RecordV2, not #RecordV1', () => {
  const bytes = set2().get('index.json')
  const r = JSON.parse(bytes)
  assert.deepEqual(Object.keys(r), ['schema', 'profile', 'repository_id', 'repository', 'tag', 'sha', 'published_at', 'slogan', 'links', 'publisher', 'project', 'icon', 'since', 'platforms', 'binaries', 'checksum', 'layout', 'script', 'version_command', 'notice'])
  assert.deepEqual(Object.keys(r.project), ['name', 'title', 'about', 'description', 'emoji', 'url', 'kind', 'theme', 'family', 'status', 'archived', 'fork', 'upstream', 'license'])
  assert.deepEqual(vet(cue, bytes), [])
  assert.deepEqual(vet(cue, bytes, '#RecordV2'), [])
  assert.notDeepEqual(vet(cue, bytes, '#RecordV1'), [])
  const with2 = (o) => vet(cue, Buffer.from(canonical({ ...r, ...o })))
  assert.deepEqual(with2({ version_command: 'hello --version', notice: 'Needs a terminal.' }), [])
  assert.notDeepEqual(with2({ version_command: 'sh -c id' }), [], 'not one of the binaries')
  assert.notDeepEqual(with2({ published_at: null }), [], 'install requires the release')
  assert.notDeepEqual(with2({ publisher: 'manual' }), [], 'schema 2 is written by the action only')
  assert.notDeepEqual(with2({ thumb: null }), [], 'install carries no thumb')
})

test('schema 2: the directory holds icon.svg exactly when the record names it, and the icon of 2.6', async () => {
  const p2 = (files, name = 'hello') => pairProblems({ name, files, vet: vet2 })
  assert.deepEqual(await p2(set2()), [])
  assert.deepEqual(await p2(set2({ core: { icon: null } })), [])
  const one = async (files, re) => {
    const p = await p2(files)
    assert.equal(p.length, 1, p.join('\n'))
    assert.match(p[0], re)
  }
  await one(new Map([...set2()].filter(([f]) => f !== 'icon.svg')), /^catalog\/hello: no icon\.svg, which index\.json names$/)
  await one(new Map([...set2({ core: { icon: null } }), ['icon.svg', ICON]]), /^catalog\/hello\/icon\.svg: a file the contract does not name/)
  await one(new Map([...set2(), ['icon.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')]]), /^catalog\/hello\/icon\.svg: not an icon a hub takes \(https:\/\/install-action\.octolab\.org\/hubs\/\): /)
})

test('schema 2: an installer that downloads from another name is a warning only when GitHub confirms it is the repository of the record', async () => {
  const renamed = set2({ core: { repository: 'octolab/hello', links: { release: 'https://github.com/octolab/hello/releases/tag/v1.2.3' } } })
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
  assert.deepEqual(await compareInstaller(JSON.parse(set2().get('index.json')), set2().get('install.sh').toString('utf8'), { resolveId: ids(8) }), { problem: null, warning: null })
  assert.deepEqual(asked, [])
  const r = await inspectPair({ name: 'hello', files: renamed, vet: vet2, resolveId: ids(7) })
  assert.deepEqual(r.problems, [])
  assert.equal(r.warnings.length, 1)
  // schema 1 compares the name, as v0.3.0 did
  const v1 = pair({ record: { repository: 'octolab/hello' } })
  assert.match((await inspectPair({ name: 'hello', files: v1, vet: vet2, resolveId: ids(7) })).problems.join('\n'), /repository is "octolab\/hello"/)
})
