#!/usr/bin/env node
// The end-to-end run of the hub without the network, and the dry run the
// catalog confirms: publish of the four installers of the hub on their tags
// over a showcase with nothing but its hugs.json (the state target), and
// the state the previous contract left (the same catalog as
// install-action v0.3.3 wrote it), which check refuses. The API answers
// from the snapshots of the core (tests/fixtures/core/snapshots) with the
// topics of the target overlay; what each release published, the assets
// with their digests and the checksums file, is in
// tests/fixtures/publish/<name>; every commit is written to a directory.
//
//   node tests/hub.mjs OUT
//
// writes OUT/target/{hugs.json,catalog,history} (publish), and prints the
// commits and warnings.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { VERSION } from '../scripts/action.mjs'
import { ensureCue } from '../scripts/cue.mjs'
import { offlineClients } from '../scripts/offline.mjs'
import { publish } from '../scripts/publish.mjs'
import { canonical } from '../scripts/record.mjs'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
export const SNAPSHOTS = here('./fixtures/core/snapshots')
export const WITNESSES = here('./fixtures/publish')
export const HUB = here('./fixtures/hub')
export const EXAMPLES = join(HUB, 'examples')
export const OVERLAY = JSON.parse(readFileSync(join(HUB, 'overlay-target.json'), 'utf8'))
export const CATALOG = 'octolab/install'
// hugs.json of the hub: a showcase of the type install
export const HUGS = `${JSON.stringify({ schema: 1, type: 'install', site: 'https://install.octolab.org' }, null, 2)}\n`
export const PUBLISHER = `octomation/install-action@v${VERSION}`
export const PROJECTS = [
  { name: 'maintainer', repository: 'octomation/maintainer', tag: 'v0.6.2' },
  { name: 'indexit', repository: 'octopot/indexit', tag: 'v0.4.2' },
  { name: 'pulse', repository: 'octomation/pulse', tag: 'v0.2.1' },
  { name: 'reminders', repository: 'tact-app/reminders', tag: 'v0.1.0' },
]
const idOf = (repository) => JSON.parse(readFileSync(join(SNAPSHOTS, repository.replace('/', '__'), 'repo.json'), 'utf8')).id
for (const p of PROJECTS) p.id = idOf(p.repository)
// PUB_INSTALL of the hub: the four publishers, repository id to owner/repo
export const GATE = JSON.stringify(Object.fromEntries(PROJECTS.map((p) => [String(p.id), p.repository])))

// the clock of the runs: listed_at of the files of the history
export const NOW = new Date('2026-12-06T12:00:00Z')

const collect = () => {
  const lines = []
  return { lines, deps: { log: (m) => lines.push(m), notice: (m) => lines.push(`notice: ${m}`), warn: (m) => lines.push(`warning: ${m}`), wait: async () => {} } }
}

// publishAll publishes the four installers into the catalog at root (a
// working copy, empty or not; hugs.json is written when it has none) and
// returns the outputs and the lines of the log per name.
export async function publishAll(root, { cue = () => ensureCue(), links = {}, now = NOW } = {}) {
  mkdirSync(root, { recursive: true })
  if (!existsSync(join(root, 'hugs.json'))) writeFileSync(join(root, 'hugs.json'), HUGS)
  // a showcase holds its names in ownership.yml: none yet, each publication claims its own
  if (!existsSync(join(root, 'ownership.yml'))) writeFileSync(join(root, 'ownership.yml'), '')
  const clients = offlineClients({ snapshots: SNAPSHOTS, witnesses: WITNESSES, overlay: OVERLAY, catalog: CATALOG, from: root, out: root, gate: GATE })
  const runs = []
  for (const p of PROJECTS) {
    const { lines, deps } = collect()
    const out = await publish(
      { tag: p.tag, callerRepository: p.repository, repositoryId: String(p.id), catalog: CATALOG, name: p.name, links: links[p.name] || '', writtenBy: PUBLISHER },
      { ...clients, ...deps, cue, now: () => now, runVersion: async () => ({ status: 'no-platform', output: '' }) },
    )
    runs.push({ name: p.name, out, lines })
  }
  return { runs, messages: clients.catalogClient.state.messages }
}

// statePrevious writes at root the catalog of target as install-action
// v0.3.3 left it, the previous contract: each card with publisher for
// written_by, no type and no neighbours, and its link; each file of the
// history with publisher and the commands of its installer; the installers
// and icons as they are.
export function statePrevious(root, target) {
  rmSync(root, { recursive: true, force: true })
  cpSync(target, root, { recursive: true })
  for (const p of PROJECTS) {
    const card = join(root, 'catalog', p.name, 'index.json')
    const { type, written_by: publisher, neighbors, ...r } = JSON.parse(readFileSync(card, 'utf8'))
    writeFileSync(card, canonical({ ...r, publisher, link: { url: `https://install.octolab.org/catalog/${p.name}/`, install: [] } }))
    const dir = join(root, 'history', p.name)
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const { type: _, written_by, ...v } = JSON.parse(readFileSync(join(dir, f), 'utf8'))
      writeFileSync(join(dir, f), canonical({ ...v, publisher: written_by, install: [] }))
    }
  }
}

// dryRun writes OUT/target.
export async function dryRun(out) {
  const target = join(out, 'target')
  rmSync(target, { recursive: true, force: true })
  const published = await publishAll(target)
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
  console.log(`wrote ${join(resolve(out), 'target')}`)
  if (!existsSync(join(resolve(out), 'target', 'catalog'))) process.exit(1)
}
