#!/usr/bin/env node
// The end-to-end run of the hub without the network, and the dry run the
// catalog confirms: publish of the four installers of the hub on their tags
// over an empty catalog (the state target), and the mixed state (three
// records of schema 2 and the record of schema 1 install-action v0.3.0
// wrote for reminders). The API answers from the snapshots of the core
// (tests/fixtures/core/snapshots) with the topics of the target overlay;
// what each release published, the assets with their digests and the
// checksums file, is in tests/fixtures/publish/<name>; every commit is
// written to a directory.
//
//   node tests/hub.mjs OUT
//
// writes OUT/target/{catalog,history}/<name>/ (publish) and
// OUT/mixed/catalog/<name>/, and prints the commits and warnings.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { VERSION } from '../scripts/action.mjs'
import { ensureCue } from '../scripts/cue.mjs'
import { offlineClients } from '../scripts/offline.mjs'
import { publish } from '../scripts/publish.mjs'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
export const SNAPSHOTS = here('./fixtures/core/snapshots')
export const WITNESSES = here('./fixtures/publish')
export const HUB = here('./fixtures/hub')
export const EXAMPLES = join(HUB, 'examples')
export const OVERLAY = JSON.parse(readFileSync(join(HUB, 'overlay-target.json'), 'utf8'))
export const CATALOG = 'octolab/install'
export const PUBLISHER = `octomation/install-action@v${VERSION}`
export const PROJECTS = [
  { name: 'maintainer', repository: 'octomation/maintainer', tag: 'v0.6.2' },
  { name: 'indexit', repository: 'octopot/indexit', tag: 'v0.4.2' },
  { name: 'pulse', repository: 'octomation/pulse', tag: 'v0.2.1' },
  { name: 'reminders', repository: 'tact-app/reminders', tag: 'v0.1.0' },
]
const idOf = (repository) => JSON.parse(readFileSync(join(SNAPSHOTS, repository.replace('/', '__'), 'repo.json'), 'utf8')).id
for (const p of PROJECTS) p.id = idOf(p.repository)
// PUB_INSTALL of the hub: the four names and their repository ids
export const GATE = JSON.stringify(Object.fromEntries(PROJECTS.map((p) => [p.name, p.id])))

// the clock of the runs: listed_at of the files of the history
export const NOW = new Date('2026-12-06T12:00:00Z')

const collect = () => {
  const lines = []
  return { lines, deps: { log: (m) => lines.push(m), notice: (m) => lines.push(`notice: ${m}`), warn: (m) => lines.push(`warning: ${m}`), wait: async () => {} } }
}

// publishAll publishes the four installers into the catalog at root (a
// working copy, empty or not) and returns the outputs and the lines of the
// log per name.
export async function publishAll(root, { cue = () => ensureCue(), links = {}, now = NOW } = {}) {
  mkdirSync(root, { recursive: true })
  const clients = offlineClients({ snapshots: SNAPSHOTS, witnesses: WITNESSES, overlay: OVERLAY, catalog: CATALOG, from: root, out: root, gate: GATE })
  const runs = []
  for (const p of PROJECTS) {
    const { lines, deps } = collect()
    const out = await publish(
      { sourceTag: p.tag, callerRepository: p.repository, repositoryId: String(p.id), catalog: CATALOG, name: p.name, links: links[p.name] || '', publisher: PUBLISHER },
      { ...clients, ...deps, cue, now: () => now, runVersion: async () => ({ status: 'no-platform', output: '' }) },
    )
    runs.push({ name: p.name, out, lines })
  }
  return { runs, messages: clients.catalogClient.state.messages }
}

// mixedState writes the mixed state at root: the records of
// examples/mixed, the installers the action published (target, the
// directory of publishAll) for the records of schema 2, and the installer
// install-action v0.3.0 rendered for the record of schema 1 of reminders.
export function mixedState(root, target) {
  rmSync(root, { recursive: true, force: true })
  cpSync(join(EXAMPLES, 'mixed'), root, { recursive: true })
  for (const p of PROJECTS) {
    const dir = join(root, 'catalog', p.name)
    const record = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))
    const script = record.schema === 1 ? join(HUB, 'reminders-v0.3.0.install.sh') : join(target, 'catalog', p.name, 'install.sh')
    writeFileSync(join(dir, 'install.sh'), readFileSync(script))
  }
}

// dryRun writes OUT/target and OUT/mixed.
export async function dryRun(out) {
  const target = join(out, 'target')
  const mixed = join(out, 'mixed')
  rmSync(target, { recursive: true, force: true })
  const published = await publishAll(target)
  mixedState(mixed, target)
  return { published }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [out] = process.argv.slice(2)
  if (!out) {
    process.stderr.write('usage: node tests/hub.mjs OUT\n')
    process.exit(2)
  }
  const r = await dryRun(resolve(out))
  for (const run of r.published.runs) {
    console.log(`publish ${run.name}: ${run.out.decision}, ${run.out.changed ? 'committed' : 'no commit'}`)
    for (const l of run.lines) if (/^(warning|notice):/.test(l)) console.log(`  ${l}`)
  }
  for (const m of r.published.messages) console.log(`commit:\n  ${m.split('\n').join('\n  ')}`)
  console.log(`wrote ${join(resolve(out), 'target')} and ${join(resolve(out), 'mixed')}`)
  if (!existsSync(join(resolve(out), 'target', 'catalog'))) process.exit(1)
}
