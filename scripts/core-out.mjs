#!/usr/bin/env node
// Writes the block of the core of every snapshot, as the install channel
// carries it (no thumb), into a directory, without the network:
//
//   node scripts/core-out.mjs OUT [SNAPSHOTS]
//
// OUT gets <owner>__<name>.json, <owner>__<name>--head.json and
// <owner>__<name>--<tag>.json, one per snapshot, named as the snapshots
// are. SNAPSHOTS is the directory
// of the snapshots, by default $CORE_FIXTURES/snapshots, else
// tests/fixtures/core/snapshots. The diagnostics go to stderr, one line per
// pair.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { coreOf, dump } from './core.mjs'
import { listSnapshots, readSnapshot } from './snapshot.mjs'

const [out, from] = process.argv.slice(2)
if (!out || process.argv.length > 4) {
  process.stderr.write('usage: node scripts/core-out.mjs OUT [SNAPSHOTS]\n')
  process.exit(2)
}
const snapshots = from
  ? resolve(from)
  : process.env.CORE_FIXTURES
    ? join(resolve(process.env.CORE_FIXTURES), 'snapshots')
    : fileURLToPath(new URL('../tests/fixtures/core/snapshots', import.meta.url))

const items = listSnapshots(snapshots)
if (items.length === 0) {
  process.stderr.write(`no snapshots in ${snapshots}\n`)
  process.exit(1)
}
mkdirSync(out, { recursive: true })
for (const { name, directory } of items) {
  const { core, diagnostics } = coreOf(readSnapshot(directory), { channel: 'install' })
  writeFileSync(join(out, `${name}.json`), dump(core))
  for (const d of diagnostics) process.stderr.write(`${name}: ${d.field} ${d.class} ${d.code}${d.detail === undefined ? '' : ` (${d.detail})`}\n`)
}
process.stdout.write(`${items.length} blocks in ${resolve(out)}\n`)
