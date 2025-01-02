// The check a catalog runs on its records, and publish runs on the
// directory it is about to commit: the same functions, so that what a
// catalog refuses at its deploy the action has refused before its push.
//
//   install-action check [--root DIR]
//
// Every directory catalog/<name>/ under the root holds index.json and
// install.sh, and icon.svg exactly when the record names it; the record
// passes #InstallRecord of schema/hugs/ with the pinned cue (a card of the
// previous contract is refused with the fix), is of its directory's name,
// has since no later than tag; the installer agrees with the record, and
// the icon is fit (scripts/svg.mjs). The history, history/<name>/
// (scripts/history.mjs): each <tag>.json passes #InstallVersion, is of the
// record's repository, its installer exists and installs it; the file of
// the record's tag agrees with the record; a record without one is a
// problem. A history without a record is a problem.
//
// An installer name belongs to one repository, the one its line of
// ownership.yml at the root gives (scripts/ownership.mjs): the file is there
// and parses, every name with records (catalog/<name>/, history/<name>/)
// has a line, and the record and every file of the history name the id of
// that line; a line without records reserves the name. That is the rule of
// the showcase; the check reads no organization variable: the gate
// PUB_INSTALL admits publishers, and only publish reads it
// (scripts/gate.mjs). The check reads nothing else of the catalog and
// nothing of the network but the pinned cue and GitHub's word on a renamed
// repository; the pages, the addresses and the commands are Hugs's.

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { ensureCue } from '@octolab/hugs/cue'
import { VERSION, vet } from './schema.mjs'
import { HISTORY, inspectHistory } from './history.mjs'
import { client } from './github.mjs'
import { fromEnv } from './offline.mjs'
import { FILE as OWNERSHIP, MISSING, parse as parseOwnership, recordProblem } from './ownership.mjs'
import { inspectPair, recordDir, resolverOf, RECORD_FILE, ROOT } from './record.mjs'

// inspectDirectory checks the directory of one name: { problems, warnings }.
// files maps every file of the directory, by its path inside it, to its
// bytes. history, when given, is the map of the files of history/<name>/,
// and vetVersion vets one of them against #InstallVersion: each of them is
// of the repository of the record (one name, one repository). Returns the
// record too, when the schema takes it.
export async function inspectDirectory({ name, files, vet, resolveId = null, history = null, vetVersion = null }) {
  const { problems, warnings, record } = await inspectPair({ name, files, vet, resolveId })
  if (history && vetVersion && (record || history.size)) {
    const h = await inspectHistory({ name, files: history, record, script: files.get('install.sh'), vet: vetVersion, resolveId })
    problems.push(...h.problems)
    warnings.push(...h.warnings)
  }
  return { problems, warnings, record }
}

// checkDirectory is the problems of inspectDirectory.
export const checkDirectory = async (opts) => (await inspectDirectory(opts)).problems

// readTree reads every file under a directory: a map of its path inside
// the directory to its bytes. A link is a file whose bytes are not read.
function readTree(dir) {
  const files = new Map()
  const walk = (rel) => {
    for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(path)
      else files.set(path, entry.isFile() ? readFileSync(join(dir, path)) : null)
    }
  }
  walk('')
  return files
}

// readCatalogTree reads catalog/<name>/ of every name under root: a map of
// name to the map of its files, and the problems of what is not a directory.
export function readCatalogTree(root) {
  const base = join(root, ROOT)
  const out = { names: new Map(), problems: [] }
  if (!existsSync(base)) return out
  if (!lstatSync(base).isDirectory()) return { ...out, problems: [`${ROOT}: not a directory`] }
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (!entry.isDirectory()) out.problems.push(`${ROOT}/${entry.name}: not a directory; ${ROOT}/ holds one directory per name`)
    else out.names.set(entry.name, readTree(join(base, entry.name)))
  }
  return out
}

// readHistoryTree reads history/<name>/ of every name under root: a map of
// name to the map of its files; what is not a directory is a problem.
export function readHistoryTree(root, problems = []) {
  const base = join(root, HISTORY)
  const out = new Map()
  if (!existsSync(base)) return out
  if (!lstatSync(base).isDirectory()) {
    problems.push(`${HISTORY}: not a directory`)
    return out
  }
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (!entry.isDirectory()) problems.push(`${HISTORY}/${entry.name}: not a directory; ${HISTORY}/ holds one directory per name`)
    else out.set(entry.name, readTree(join(base, entry.name)))
  }
  return out
}

// idOf is the repository_id of a file of a record: null when it is not
// read, not JSON or names none (its own check tells that).
function idOf(bytes) {
  if (!bytes) return null
  try {
    const v = JSON.parse(bytes.toString('utf8'))
    return Number.isSafeInteger(v?.repository_id) ? v.repository_id : null
  } catch {
    return null
  }
}

// checkOwnership checks ownership.yml at root against the records: the
// problems. records maps every name with catalog/<name>/ or history/<name>/
// to { current, history }, the maps of their files.
export function checkOwnership(root, records) {
  const path = join(root, OWNERSHIP)
  if (!existsSync(path) || !lstatSync(path).isFile()) return [MISSING]
  const { names, error } = parseOwnership(readFileSync(path, 'utf8'))
  if (error) return [error]
  const problems = []
  for (const [name, { current, history }] of [...records].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!names.has(name)) {
      problems.push(recordProblem(names, name, null))
      continue
    }
    const files = [[`${recordDir(name)}/${RECORD_FILE}`, current.get(RECORD_FILE)], ...[...history].filter(([f]) => f.endsWith('.json')).sort(([a], [b]) => (a < b ? -1 : 1)).map(([f, b]) => [`${HISTORY}/${name}/${f}`, b])]
    for (const [rel, bytes] of files) {
      const id = idOf(bytes)
      if (id === null) continue
      const wrong = recordProblem(names, name, id)
      if (wrong) problems.push(`${rel}: ${wrong}`)
    }
  }
  return problems
}

// resolverFromEnv is the resolveId of the check of a catalog: GitHub's API
// with GITHUB_TOKEN or GH_TOKEN when set (GITHUB_API_URL for another host),
// else without a token; the snapshots of INSTALL_ACTION_OFFLINE in the mode
// without the network.
export function resolverFromEnv(env = process.env) {
  const offline = fromEnv(env)
  if (offline) return resolverOf(offline.sourceClient.rest)
  return resolverOf(client(env.GITHUB_TOKEN || env.GH_TOKEN || '', { env }).rest)
}

// checkCatalog checks every record directory of a catalog at root:
// { records, problems, warnings }. cue: a function that returns the path of cue; resolveId: confirms the
// repository an installer downloads from, GitHub by default
// (resolverFromEnv), asked only for an installer whose OWNER/REPO is not
// the record's repository.
export async function checkCatalog({ root = '.', env = process.env, cue = () => ensureCue(), resolveId = resolverFromEnv(env) } = {}) {
  const problems = []
  const warnings = []
  const tree = readCatalogTree(root)
  const histories = readHistoryTree(root, problems)
  for (const name of histories.keys()) if (!tree.names.has(name)) problems.push(`${HISTORY}/${name}: a history without a record ${recordDir(name)}; revoke removes both`)
  // the names the showcase holds, by ownership.yml
  const held = new Map()
  for (const name of new Set([...tree.names.keys(), ...histories.keys()])) held.set(name, { current: tree.names.get(name) || new Map(), history: histories.get(name) || new Map() })
  problems.push(...checkOwnership(root, held))
  if (!existsSync(join(root, ROOT))) return { records: 0, problems, warnings }
  if (!lstatSync(join(root, ROOT)).isDirectory()) return { records: 0, problems: [...problems, ...tree.problems], warnings }
  const bin = await cue()
  const vetter = async (bytes) => vet(bin, bytes)
  const vetVersion = async (bytes) => vet(bin, bytes, VERSION)
  let records = 0
  const all = [...tree.names].map(([name, files]) => ({ name, files }))
  const stray = tree.problems
  // the problems in the order of the names, a stray file where it sorts
  const items = [...all.map((x) => ({ key: x.name, x })), ...stray.map((p) => ({ key: p.slice(ROOT.length + 1).split(':')[0], p }))].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  for (const item of items) {
    if (item.p) {
      problems.push(item.p)
      continue
    }
    records++
    const r = await inspectDirectory({ name: item.x.name, files: item.x.files, vet: vetter, resolveId, history: histories.get(item.x.name) || new Map(), vetVersion })
    problems.push(...r.problems)
    warnings.push(...r.warnings)
  }
  return { records, problems, warnings }
}
