// The contract a catalog pins: schema/install.cue, checked with the real cue
// on records the action builds and on records it must refuse, and the gate's
// reading of PUB_INSTALL.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ensureCue, SCHEMA, vet } from '../scripts/cue.mjs'
import { decide, registration, registryOf, sharing, VARIABLE } from '../scripts/gate.mjs'
import { canonical, cardOf, installRecord, recordPath } from '../scripts/record.mjs'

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
    sha: 'f'.repeat(40),
    publishedAt: '2026-12-03T10:20:30Z',
    platforms: ['linux/amd64', 'darwin/arm64', 'linux/amd64'],
    binaries: ['hello', 'hello-helper'],
    publisher: 'octomation/install-action@v0.3.0',
  })
const check = (record) => vet(cue, Buffer.from(canonical(record)))

test('the schema ships with the package and takes what the action writes', () => {
  assert.match(SCHEMA, /schema\/install\.cue$/)
  const r = good()
  assert.deepEqual(r.platforms, ['darwin/arm64', 'linux/amd64'], 'sorted, once each')
  assert.equal(r.script, 'dist/hello')
  assert.equal(recordPath('hello'), 'catalog/hello/index.json')
  assert.deepEqual(check(r), [])
  assert.deepEqual(check({ ...r, publisher: 'manual' }), [], 'a record written by hand')
  assert.deepEqual(check({ ...r, project: { emoji: null, about: null, url: null } }), [])
})

test('the schema refuses what a catalog must not hold', () => {
  const r = good()
  for (const [what, bad] of [
    ['an unknown key', { ...r, hub: {} }],
    ['a missing key', (({ links, ...rest }) => rest)(r)],
    ['another schema', { ...r, schema: 2 }],
    ['a name that is not kebab-case', { ...r, name: 'Hello', script: 'dist/Hello' }],
    ['a script elsewhere', { ...r, script: 'dist/other' }],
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
    ['an about of two lines', { ...r, project: { ...r.project, about: 'Says\nhello' } }],
    ['a publisher of no version', { ...r, publisher: 'octomation/install-action' }],
    ['a binary that is a path', { ...r, binaries: ['..'] }],
    ['a binary that is a dot', { ...r, binaries: ['.'] }],
    ['a URL that leaves its quotes', { ...r, project: { ...r.project, url: 'https://"><script>alert(1)</script>' } }],
    ['a URL with a control', { ...r, project: { ...r.project, url: 'https://a.b/\u0001' } }],
    ['ASCII for an emoji', { ...r, project: { ...r.project, emoji: '"><!--' } }],
    ['a name the catalog keeps for itself', { ...r, name: 'index', script: 'dist/index' }],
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
