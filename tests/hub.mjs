#!/usr/bin/env node
// The end-to-end run of the hub without the network, and the dry run the
// catalog confirms: publish of the four installers of the hub on their tags
// over an empty catalog (the state target), and the state v0.3.2 left (the
// same catalog with cards of schema 2 and files of the history without
// install), which rewrite takes back to target. The API answers from the snapshots of the core
// (tests/fixtures/core/snapshots) with the topics of the target overlay;
// what each release published, the assets with their digests and the
// checksums file, is in tests/fixtures/publish/<name>; every commit is
// written to a directory.
//
//   node tests/hub.mjs OUT
//
// writes OUT/target/{catalog,history}/<name>/ (publish) and
// OUT/v0.3.2/{catalog,history}/<name>/, and prints the commits and warnings.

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
export const SITE = 'https://install.octolab.org'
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
      { tag: p.tag, callerRepository: p.repository, repositoryId: String(p.id), catalog: CATALOG, catalogUrl: SITE, name: p.name, links: links[p.name] || '', publisher: PUBLISHER },
      { ...clients, ...deps, cue, now: () => now, runVersion: async () => ({ status: 'no-platform', output: '' }) },
    )
    runs.push({ name: p.name, out, lines })
  }
  return { runs, messages: clients.catalogClient.state.messages }
}

// stateOfV032 writes at root the catalog of target as install-action
// v0.3.1 to v0.3.2 left it: each card schema 2 without its link, each file
// of the history without install; the installers and icons as they are.
export function stateOfV032(root, target) {
  rmSync(root, { recursive: true, force: true })
  cpSync(target, root, { recursive: true })
  for (const p of PROJECTS) {
    const card = join(root, 'catalog', p.name, 'index.json')
    const { link, ...r } = JSON.parse(readFileSync(card, 'utf8'))
    writeFileSync(card, canonical({ ...r, schema: 2 }))
    const dir = join(root, 'history', p.name)
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const { install, ...v } = JSON.parse(readFileSync(join(dir, f), 'utf8'))
      writeFileSync(join(dir, f), canonical(v))
    }
  }
}

// dryRun writes OUT/target and OUT/v0.3.2.
export async function dryRun(out) {
  const target = join(out, 'target')
  rmSync(target, { recursive: true, force: true })
  const published = await publishAll(target)
  stateOfV032(join(out, 'v0.3.2'), target)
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
  console.log(`wrote ${join(resolve(out), 'target')} and ${join(resolve(out), 'v0.3.2')}`)
  if (!existsSync(join(resolve(out), 'target', 'catalog'))) process.exit(1)
}
