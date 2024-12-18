// The shared core against its reference data: every set
// of fixtures/rules/ that the install channel runs, by the function it names,
// and the expected core of every snapshot, as install carries it: no thumb
// and no pairs about it. The data is read from CORE_FIXTURES, by default
// tests/fixtures/core (see its REVISION). Diagnostics are compared as pairs
// "field + class", in any order; code and detail are free.

import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { axes, coreOf, decodeReadme, describe, forChannel, homepage, icon, licenseId, readme, releaseFields, slogan } from '../scripts/core.mjs'
import { checkPreview } from '../scripts/preview.mjs'
import { listSnapshots, readSnapshot } from '../scripts/snapshot.mjs'

const CHANNEL = 'install'
const FIXTURES = process.env.CORE_FIXTURES ? resolve(process.env.CORE_FIXTURES) : fileURLToPath(new URL('./fixtures/core', import.meta.url))
const RULES = join(FIXTURES, 'rules')
const SNAPSHOTS = join(FIXTURES, 'snapshots')

const load = (path) => JSON.parse(readFileSync(path, 'utf8'))
const pairs = (diagnostics) => diagnostics.map((d) => `${d.field} + ${d.class}`).sort()

// The value with its diagnostics reduced to sorted pairs; the actual one must
// hold at most one pair for a field and a class.
function comparable(value, actual) {
  if (!value || !Array.isArray(value.diagnostics)) return value
  const list = pairs(value.diagnostics)
  if (actual) assert.equal(new Set(list).size, list.length, `more than one pair for a field and a class: ${list.join(', ')}`)
  return { ...value, diagnostics: list }
}

const groups = []
const skips = []

// Runs the cases of one group and reports every mismatch at once.
function run(group, cases, call) {
  const failures = []
  for (const c of cases) {
    try {
      assert.deepStrictEqual(comparable(call(c), true), comparable(c.expected, false))
    } catch (error) {
      failures.push(`${group}: ${c.name}\n${error.message}`)
    }
  }
  groups.push([group, cases.length])
  assert.equal(failures.length, 0, `${failures.length} of ${cases.length} cases differ\n\n${failures.join('\n\n')}`)
}

// The runners of fixtures/rules/*.json by their field "function".
const RUNNERS = {
  'core.describe(description)': (c) => describe(c.input.description),
  'core.axes(topics, is_template)': (c) => axes(c.input.topics, c.input.is_template),
  'core.slogan(tag, name)': (c) => slogan(c.input.tag, c.input.name),
  'core.release_fields(repository, release)': (c) => releaseFields(c.input.repository, c.input.release),
  'core.homepage(value)': (c) => homepage(c.input.homepage),
  'core.license_id(license)': (c) => ({ license: licenseId(c.input.license) }),
  'core.for_channel({core, diagnostics}, channel)': (c) => forChannel({ core: c.input.core, diagnostics: c.input.diagnostics }, c.input.channel),
  // the preview of check (scripts/preview.mjs, the function behind command:
  // check and install-action preview)
  'core.check_preview(snapshot, channel, name)': (c) => checkPreview(readSnapshot(join(SNAPSHOTS, c.input.snapshot)), c.input.name),
}
// Sets of which only the cases of this channel run: the others are about
// another channel (derived records, thumb), and are skipped.
const CHANNEL_OF = {
  'core.check_preview(snapshot, channel, name)': (c) => c.input.channel,
}
// Sets this action does not run, and why.
const NOT_OURS = {
  'conformance.display(record)': 'the display rules belong to a catalog',
  'core.record_transitions(entities, package)': 'install-action has no describe since v0.3.1: no derived records in the channel',
}
// Sets that are announced: run when the file is there.
const ANNOUNCED = ['describe.json', 'check-preview.json']

const ruleSets = existsSync(RULES) ? readdirSync(RULES).filter((name) => name.endsWith('.json')).sort() : []

for (const name of ruleSets) {
  const set = load(join(RULES, name))
  const group = name.replace(/\.json$/, '')
  const notOurs = NOT_OURS[set.function] ?? Object.entries(NOT_OURS).find(([k]) => k.split('(')[0] === set.function.split('(')[0])?.[1]
  if (notOurs) {
    skips.push(`${name}: ${notOurs}`)
    test(`rules/${name}`, { skip: notOurs }, () => {})
    continue
  }
  test(`rules/${name}`, () => {
    // by the whole signature, else by the name of the function: the text
    // after the name may say more about the arguments
    const byName = (table) => table[set.function] ?? Object.entries(table).find(([k]) => k.split('(')[0] === set.function.split('(')[0])?.[1]
    const runner = byName(RUNNERS)
    assert.ok(runner, `${name}: no runner for the function ${set.function}; add one to tests/core.test.mjs`)
    let cases = set.cases
    const channelOf = byName(CHANNEL_OF)
    if (channelOf) {
      cases = set.cases.filter((c) => channelOf(c) === CHANNEL)
      const other = set.cases.filter((c) => channelOf(c) !== CHANNEL)
      if (other.length) skips.push(`${name}: ${other.length} case(s) of another channel (${other.map((c) => c.name).join(', ')})`)
      assert.ok(cases.length > 0, `${name}: no case of ${CHANNEL}`)
    }
    run(group, cases, runner)
  })
}

for (const name of ANNOUNCED) {
  if (!ruleSets.includes(name)) {
    skips.push(`${name}: not in the reference data yet`)
    test(`rules/${name}`, { skip: 'not in the reference data yet' }, () => {})
  }
}

test('rules/readme/', () => {
  const directory = join(RULES, 'readme')
  const { cases } = load(join(directory, 'expected.json'))
  const listed = cases.filter((c) => c.file).map((c) => c.file).sort()
  const onDisk = readdirSync(directory).filter((f) => f.endsWith('.md')).sort()
  assert.deepStrictEqual(onDisk, listed, 'the files of readme/ and its cases')
  run('readme', cases, (c) => readme(c.file ? decodeReadme(readFileSync(join(directory, c.file))) : null))
})

test('rules/media/ icon', () => {
  const directory = join(RULES, 'media')
  const expected = load(join(directory, 'expected.json'))
  const listed = expected.icon.filter((c) => c.file).map((c) => c.file)
  const onDisk = readdirSync(directory).filter((f) => f.endsWith('.svg'))
  assert.deepStrictEqual([...new Set(onDisk)].sort(), [...new Set(listed)].sort(), 'the icons of media/ and their cases')
  run('media icon', expected.icon, (c) => {
    if (!c.file) return icon(null)
    let data = readFileSync(join(directory, c.file))
    // pad_to: spaces after the root element up to this size
    if (c.pad_to) data = Buffer.concat([data, Buffer.alloc(c.pad_to - data.length, ' ')])
    return icon(data)
  })
  skips.push(`media/ thumb (${expected.thumb.length} cases): ${CHANNEL} does not carry thumb`)
})

test('snapshots: expected.json', () => {
  const items = listSnapshots(SNAPSHOTS)
  assert.ok(items.length > 0, `no snapshots in ${SNAPSHOTS}`)
  const cases = items.map(({ name, directory }) => {
    const { core, diagnostics } = load(join(directory, 'expected.json'))
    return { name, directory, expected: forChannel({ core, diagnostics }, CHANNEL) }
  })
  run('snapshot expected', cases, (c) => coreOf(readSnapshot(c.directory), { channel: CHANNEL }))
  // the order of the keys is the order of the specification
  for (const c of cases) assert.deepStrictEqual(Object.keys(coreOf(readSnapshot(c.directory), { channel: CHANNEL }).core), Object.keys(c.expected.core), c.name)
})

after(() => {
  const total = groups.reduce((sum, [, n]) => sum + n, 0)
  const lines = [`core reference data: ${FIXTURES}`, ...groups.map(([group, n]) => `${group.padEnd(18)} ${n}`)]
  for (const skip of skips) lines.push(`SKIP ${skip}`)
  lines.push(`${total} cases`)
  console.log(lines.join('\n'))
})
