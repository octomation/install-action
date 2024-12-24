// The links of the other channels of a release become the neighbors of a
// record: the input links is the JSON array the link steps wrote, each a
// #Neighbor of the contract, checked with the real cue against
// schema/hugs/. The links are those of the made-up family of the contract.

import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { RefusedError } from '../scripts/artifacts.mjs'
import { neighborsOf, notesOf } from '../scripts/history.mjs'
import { hubLinks, mainOf } from '../scripts/link.mjs'
import { NEIGHBOR, REF, vet } from '../scripts/schema.mjs'
import { cue, scratch } from './fake.mjs'

const SHOWCASE = 'example/install'
const vetLink = async (bytes) => vet(await cue(), bytes, NEIGHBOR)

// one link of every type, the facts each gives, as the link steps write them
const VALID = [
  { type: 'install', showcase: SHOWCASE, name: 'rocket', tag: 'v1.2.0', since: 'v1.0.0', platforms: ['darwin/arm64', 'linux/amd64'] },
  { type: 'brew', showcase: 'example/homebrew-tap', name: 'rocket', tag: 'v1.2.0', package: 'formula', service: true },
  { type: 'brew', showcase: 'acme/homebrew-tap', name: 'rocket', tag: 'v1.2.0', package: 'formula', service: true },
  { type: 'vanity', showcase: 'example/vanity', name: 'rocket', tag: 'v1.2.0', module: 'go.example.org/rocket', main_packages: ['go.example.org/rocket/cmd/rocket'] },
  { type: 'skills', showcase: 'example/skills', name: 'rocket', tag: 'v1.2.0', skills: ['rocket'] },
  { type: 'changelog', showcase: 'example/changelog', name: 'rocket', tag: 'v1.2.0', notes: 'https://rocket.acme.example/changelog/v1.2.0/', slogan: 'Launch from anywhere' },
]

const read = async (input) => {
  const notes = []
  const neighbors = await neighborsOf(input, { showcase: SHOWCASE, vetLink, note: (m) => notes.push(m) })
  return { neighbors, notes }
}
const refused = (input, want) => assert.rejects(read(input), (err) => err instanceof RefusedError && want.test(err.message))

test('one link of every type: kept in their order, two of one type into two showcases too; the link to the own showcase is dropped with a note', async () => {
  const r = await read(JSON.stringify(VALID))
  assert.deepStrictEqual(r.neighbors, VALID.slice(1))
  assert.deepEqual(r.notes, ['links[0]: the link to example/install, the showcase of this run; dropped'])
  // the array itself is taken as well as its JSON
  assert.deepStrictEqual((await read(VALID)).neighbors, VALID.slice(1))
})

test('no links: no neighbors', async () => {
  for (const input of ['', undefined, null, '[]']) assert.deepStrictEqual((await read(input)).neighbors, [], String(input))
})

test('links that are not a JSON array are refused', async () => {
  await refused('{', /^links: not JSON \(.*\); links is the JSON array of the link steps of the release/)
  for (const input of ['{}', '"brew"', 'null', JSON.stringify({ brew: VALID[1] })]) await refused(input, /^links: not a JSON array/)
})

test('a link of an unknown form is refused, naming it', async () => {
  const { showcase, ...noShowcase } = VALID[1]
  for (const [i, bad] of [
    [0, { ...VALID[1], url: 'https://brew.example.org/catalog/rocket/' }],
    [0, { ...VALID[1], install: [{ id: 'brew', command: 'brew install example/tap/rocket' }] }],
    [0, noShowcase],
    [0, { ...VALID[1], type: 'pages' }],
    [0, { ...VALID[1], package: 'bottle' }],
    [0, { ...VALID[5], notes: 'http://rocket.acme.example/' }],
    [1, 'https://brew.example.org/catalog/rocket/'],
  ]) {
    const input = i ? [VALID[1], bad] : [bad]
    await refused(JSON.stringify(input), new RegExp(`^links\\[${i}\\]: not a link of the contract \\(#Neighbor of schema/hugs\\): `))
  }
})

test('two links of one type into one showcase are refused', async () => {
  await refused(JSON.stringify([VALID[1], { ...VALID[1], name: 'rocket-next' }]), /^links\[1\]: a second link of type brew into example\/homebrew-tap; one channel of a type per showcase$/)
  // the showcase is told apart case aside, as GitHub does
  await refused(JSON.stringify([VALID[1], { ...VALID[1], showcase: 'Example/Homebrew-Tap' }]), /^links\[1\]: a second link of type brew/)
})

test('the release note of a version is the note of the first changelog link that has one', () => {
  assert.deepEqual(notesOf(VALID), { url: 'https://rocket.acme.example/changelog/v1.2.0/', slogan: 'Launch from anywhere' })
  assert.equal(notesOf([]), null)
  assert.equal(notesOf([{ ...VALID[5], notes: null }]), null)
  assert.deepEqual(notesOf([{ ...VALID[5], notes: null }, { ...VALID[5], showcase: 'acme/changelog', slogan: null }]), { url: VALID[5].notes, slogan: null })
})

test('link --hub: the main entity of a repository is the name of the repository, else the newest tag, a tie by the order of the names', async () => {
  const e = (name, tag, repository = 'acme/rocket') => ({ name, tag, repository })
  assert.equal(mainOf([e('rk', 'v2.0.0'), e('rocket', 'v1.0.0')]).name, 'rocket')
  assert.equal(mainOf([e('rk', 'v2.0.0'), e('rocket', 'v1.0.0', 'acme/Rocket')]).name, 'rocket')
  assert.equal(mainOf([e('a', 'v1.0.0'), e('b', 'v1.10.0'), e('c', 'v1.9.0')]).name, 'b')
  assert.equal(mainOf([e('c', 'v1.0.0'), e('b', 'v1.0.0')]).name, 'b')

  const root = scratch('hub-links-')
  const put = (name, tag) => {
    mkdirSync(join(root, 'catalog', name), { recursive: true })
    const record = { schema: 1, project: { name }, repository_id: 7, repository: 'acme/Rocket', tag, since: tag, platforms: ['linux/amd64'] }
    writeFileSync(join(root, 'catalog', name, 'index.json'), JSON.stringify(record))
  }
  put('rocket', 'v1.2.0')
  put('rocket-next', 'v1.3.0')
  // a directory of no catalog name makes no link, and stops nothing
  put('Rocket_Old', 'v0.5.0')
  const r = hubLinks(root, SHOWCASE)
  assert.deepEqual(r.skipped, [`${join(root, 'catalog/Rocket_Old/index.json')}: not a record of Rocket_Old`])
  assert.deepStrictEqual(r.links['7'], { type: 'install', showcase: SHOWCASE, name: 'rocket', tag: 'v1.2.0', since: 'v1.2.0', platforms: ['linux/amd64'] })
  assert.deepEqual(vet(await cue(), Buffer.from(JSON.stringify(r.links['7'])), REF), [], 'a link of the contract')
  assert.deepEqual(r.notices, ['acme/Rocket (repository 7) has 2 names in the hub: the link is of rocket, the main one; not of rocket-next'])
  assert.throws(() => hubLinks(root, ''), /catalog-repository is required/)
})
