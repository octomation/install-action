// The links of the other hubs become the neighbors of a record by the rule
// every hub action applies the same way: the cases below are the shared
// table, one valid link of every channel, then each kind of bad input.

import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { COMMAND_IDS, neighborsOf } from '../scripts/history.mjs'
import { hubLinks, mainOf } from '../scripts/link.mjs'
import { scratch } from './fake.mjs'

const read = (input) => {
  const warnings = []
  const r = neighborsOf(input, (m) => warnings.push(m))
  return { ...r, warnings }
}

// one valid link of every channel, with every fact its own hub gives
const VALID = {
  brew: {
    url: 'https://brew.octolab.org/maintainer/',
    install: [{ id: 'brew', command: 'brew install octolab/tap/maintainer' }],
    name: 'maintainer',
    service: true,
    service_url: 'http://maintainer.localhost:17841/',
  },
  install: {
    url: 'https://install.octolab.org/catalog/maintainer/',
    install: [
      { id: 'curl', command: 'curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin' },
      { id: 'wget', command: 'wget -qO- https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin' },
    ],
    since: 'v0.6.1',
    platforms: ['darwin/amd64', 'linux/arm64'],
  },
  skills: { url: 'https://skills.octolab.org/maintainer/', skills: ['maintainer', 'maintainer-review'] },
  vanity: { url: 'https://go.octolab.org/toolset/maintainer/', install: [{ id: 'go-install', command: 'go install go.octolab.org/toolset/maintainer@latest' }] },
  changelog: { url: 'https://kamil.samigullin.info/changelog/2026-11-27-maintainer-v0.6.2/', slogan: 'Room to breathe' },
}
// what this catalog keeps of them: its own link goes, each link is cut to
// the fields declared for its neighbour
const KEPT = {
  brew: { url: VALID.brew.url, install: VALID.brew.install, name: 'maintainer', service: true },
  skills: { url: VALID.skills.url },
  vanity: VALID.vanity,
  changelog: VALID.changelog,
}
const with_ = (hub, link) => JSON.stringify({ ...VALID, [hub]: link })

test('one valid link of every channel: the declared neighbours, cut to their fields, the own link gone, no warning', () => {
  const r = read(JSON.stringify(VALID))
  assert.deepStrictEqual(r.neighbors, KEPT)
  assert.deepStrictEqual(r.notes, { url: VALID.changelog.url, slogan: 'Room to breathe' })
  assert.deepEqual(r.warnings, [])
  // an object is taken as well as its JSON
  assert.deepStrictEqual(read(VALID).neighbors, KEPT)
})

test('an unknown key and an unknown field go silently', () => {
  const r = read(JSON.stringify({ ...VALID, pages: { url: 'https://example.org/' }, brew: { ...VALID.brew, color: 'red' } }))
  assert.deepStrictEqual(r.neighbors, KEPT)
  assert.deepEqual(r.warnings, [])
})

test('a command of an unknown id is skipped silently; a bad command of a known id is dropped with a warning; the rest stay', () => {
  const install = [{ id: 'apt', command: 'apt install maintainer' }, { id: 'brew', command: 'brew install\nrm -rf /' }, ...VALID.brew.install, { id: 'binary', command: 'x'.repeat(513) }]
  const r = read(with_('brew', { ...VALID.brew, install }))
  assert.deepStrictEqual(r.neighbors.brew.install, VALID.brew.install)
  assert.deepEqual(r.warnings, ['links.brew.install: the brew command is not one line of at most 512 characters; dropped', 'links.brew.install: the binary command is not one line of at most 512 characters; dropped'])
  // nothing left: no install, the link stays
  const none = read(with_('vanity', { ...VALID.vanity, install: [{ id: 'go-install', command: '' }, { id: 'nix', command: 'nix run' }] }))
  assert.deepStrictEqual(none.neighbors.vanity, { url: VALID.vanity.url })
  assert.deepEqual(none.warnings, ['links.vanity.install: the go-install command is not one line of at most 512 characters; dropped'])
  // not a list: install goes with a warning; an element without an id too
  assert.deepEqual(read(with_('vanity', { ...VALID.vanity, install: 'go install' })).warnings, ['links.vanity.install: not a list; dropped'])
  assert.deepEqual(read(with_('vanity', { ...VALID.vanity, install: [{ command: 'go install x' }, ...VALID.vanity.install] })).warnings, ['links.vanity.install: an element without an id; dropped'])
})

test('the open list of ids: wget is one of them, next to curl', () => {
  assert.deepEqual(COMMAND_IDS, ['brew', 'curl', 'wget', 'go-install', 'go-get', 'claude', 'codex', 'skills', 'binary'])
  const install = [...VALID.brew.install, { id: 'wget', command: 'wget -qO- https://example.org/maintainer | sh' }]
  const r = read(with_('brew', { ...VALID.brew, install }))
  assert.deepStrictEqual(r.neighbors.brew.install, install)
  assert.deepEqual(r.warnings, [])
})

test('a bad url drops the whole link with a warning', () => {
  for (const url of [undefined, 'http://brew.octolab.org/maintainer/', 'https://brew.octolab.org/a b', `https://brew.octolab.org/${'a'.repeat(2048)}`, 'https://brew.octolab.org/\n', 42]) {
    const r = read(with_('brew', { ...VALID.brew, url }))
    assert.equal('brew' in r.neighbors, false, String(url))
    assert.deepEqual(r.warnings, ['links.brew: no https url of one line and at most 2048 characters; the link is dropped'], String(url))
  }
  assert.deepEqual(read(with_('skills', 'https://skills.octolab.org/maintainer/')).warnings, ['links.skills: no https url of one line and at most 2048 characters; the link is dropped'])
})

test('each bad fact is dropped alone with a warning, the link stays', () => {
  const bad = {
    since: ['v1.2', 'v1.2.3-rc.1', 'latest'],
    platforms: [[], ['linux'], ['linux/amd64', 'linux/amd64'], 'linux/amd64'],
    skills: [[], ['Maintainer'], ['a', 'a']],
    name: ['', 'Maintainer', 'octolab/tap/maintainer', 'a..b'],
    service: ['yes', 1],
    service_url: ['', 'a\nb', 'x'.repeat(513)],
    slogan: ['', 'Room to breathe.', 'x'.repeat(49), ' Room'],
  }
  for (const [fact, values] of Object.entries(bad)) {
    for (const v of values) {
      const r = read(with_('brew', { ...VALID.brew, [fact]: v }))
      assert.deepEqual(r.warnings, [`links.brew.${fact}: not a value a link takes; the fact is dropped`], `${fact} ${JSON.stringify(v)}`)
      assert.equal(r.neighbors.brew.url, VALID.brew.url)
      assert.equal(fact in r.neighbors.brew, false, `${fact} ${JSON.stringify(v)}`)
    }
  }
  // the good values of the facts pass
  const good = read(with_('brew', { ...VALID.brew, name: 'python@3.12', service_url: 'http://localhost:8080/', slogan: 'Fast enough...' }))
  assert.deepEqual(good.warnings, [])
  assert.equal(good.neighbors.brew.name, 'python@3.12')
  // a changelog slogan that ends in one dot goes, the link stays
  const notes = read(with_('changelog', { ...VALID.changelog, slogan: 'Room to breathe.' }))
  assert.deepStrictEqual(notes.notes, { url: VALID.changelog.url })
})

test('empty input, input that is not JSON or not an object: no neighbors and one warning', () => {
  for (const [input, warning] of [
    ['', 'links: none given; the record goes without neighbors'],
    [undefined, 'links: none given; the record goes without neighbors'],
    ['{', /^links: not JSON \(.*\); the record goes without neighbors$/],
    ['[]', 'links: not a JSON object of hub to link; the record goes without neighbors'],
    ['"brew"', 'links: not a JSON object of hub to link; the record goes without neighbors'],
    ['null', 'links: not a JSON object of hub to link; the record goes without neighbors'],
  ]) {
    const r = read(input)
    assert.equal(r.neighbors, null)
    assert.equal(r.notes, null)
    assert.equal(r.warnings.length, 1, JSON.stringify(input))
    if (typeof warning === 'string') assert.equal(r.warnings[0], warning)
    else assert.match(r.warnings[0], warning)
  }
  // an object without a declared neighbour: no neighbors, no warning
  assert.deepEqual(read('{}'), { neighbors: null, notes: null, warnings: [] })
})

test('the edges every hub action decides the same way', () => {
  const one = (hub, link) => read(JSON.stringify({ [hub]: link }))
  // an unknown channel alone: no neighbors, without a word
  assert.deepEqual(read(JSON.stringify({ pages: { url: 'https://example.org/' } })), { neighbors: null, notes: null, warnings: [] })
  // an http url: the link is dropped, with exactly one warning
  const http = one('changelog', { url: 'http://kamil.samigullin.info/changelog/x/', slogan: 'Room to breathe' })
  assert.equal(http.neighbors, null)
  assert.equal(http.warnings.length, 1)
  // an element of install[] without an id: dropped, with one warning
  assert.deepEqual(one('vanity', { url: VALID.vanity.url, install: [{ command: 'go get x' }] }), { neighbors: { vanity: { url: VALID.vanity.url } }, notes: null, warnings: ['links.vanity.install: an element without an id; dropped'] })
  // since with a leading zero is no stable tag: dropped, with a warning
  assert.deepEqual(one('brew', { url: VALID.brew.url, since: 'v01.6.2' }), { neighbors: { brew: { url: VALID.brew.url } }, notes: null, warnings: ['links.brew.since: not a value a link takes; the fact is dropped'] })
  // a skill name over 64 characters: dropped, with a warning
  assert.deepEqual(one('skills', { url: VALID.skills.url, skills: ['a'.repeat(70)] }), { neighbors: { skills: { url: VALID.skills.url } }, notes: null, warnings: ['links.skills.skills: not a value a link takes; the fact is dropped'] })
  assert.deepEqual(one('skills', { url: VALID.skills.url, skills: ['a'.repeat(64)] }).warnings, [])
})

test('link --hub: the main entity of a repository is the name of the repository, else the newest tag, a tie by the order of the names', () => {
  const e = (name, tag, repository = 'octomation/maintainer') => ({ name, tag, repository })
  assert.equal(mainOf([e('mt', 'v2.0.0'), e('maintainer', 'v1.0.0')]).name, 'maintainer')
  assert.equal(mainOf([e('mt', 'v2.0.0'), e('Maintainer'.toLowerCase(), 'v1.0.0', 'octomation/Maintainer')]).name, 'maintainer')
  assert.equal(mainOf([e('a', 'v1.0.0'), e('b', 'v1.10.0'), e('c', 'v1.9.0')]).name, 'b')
  assert.equal(mainOf([e('c', 'v1.0.0'), e('b', 'v1.0.0')]).name, 'b')

  const root = scratch('hub-links-')
  const put = (name, tag) => {
    mkdirSync(join(root, 'catalog', name), { recursive: true })
    const record = { schema: 1, project: { name }, repository_id: 7, repository: 'octomation/Maintainer', tag, since: tag, platforms: ['linux/amd64'] }
    writeFileSync(join(root, 'catalog', name, 'index.json'), JSON.stringify(record))
  }
  put('maintainer', 'v0.6.1')
  put('maintainer-next', 'v0.7.0')
  // a directory of no catalog name makes no link, and stops nothing
  put('Maintainer_Old', 'v0.5.0')
  const r = hubLinks(root, 'https://install.octolab.org')
  assert.deepEqual(r.skipped, [`${join(root, 'catalog/Maintainer_Old/index.json')}: not a record of Maintainer_Old`])
  assert.equal(r.links['7'].url, 'https://install.octolab.org/catalog/maintainer/')
  assert.deepEqual(r.notices, ['octomation/Maintainer (repository 7) has 2 names in the hub: the link is of maintainer, the main one; not of maintainer-next'])
})
