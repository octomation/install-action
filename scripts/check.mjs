// The check a catalog runs on its records, and publish runs on the
// directory it is about to commit: the same functions, so that what a
// catalog refuses at its deploy the action has refused before its push.
//
//   install-action check [--root DIR] [--gate required]
//
// Every directory catalog/<name>/ under the root holds exactly index.json
// and install.sh; the record passes schema/install.cue with the pinned cue,
// is of its directory's name, has since no later than tag and a URL the
// parser reads; the installer agrees with the record. With PUB_INSTALL in
// the environment, every record not written by hand ("manual") is admitted
// for its repository_id; --gate required fails without it. The check reads
// nothing else of the catalog and nothing of the network but the pinned cue.

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { ensureCue, vet } from './cue.mjs'
import { decide, registryOf, VARIABLE } from './gate.mjs'
import { inspectPair, recordDir, ROOT } from './record.mjs'

// admission tells why a registry does not admit a record: null when it
// does, or when the record was written by hand.
export function admission(registry, record) {
  if (record.publisher === 'manual') return null
  const d = decide(registry, { name: record.name, repositoryId: record.repository_id })
  if (d.admitted) return null
  // never a value of the variable: the record's own id only
  if (d.why === 'taken') return `${recordDir(record.name)}: ${VARIABLE} admits ${record.name} for another repository; the record is of ${record.repository} (repository ${record.repository_id})`
  return `${recordDir(record.name)}: ${VARIABLE} does not admit ${record.name}`
}

// checkDirectory checks the directory of one name: the pair, and its
// admission when a registry is given. files maps every file of the
// directory, by its path inside it, to its bytes.
export async function checkDirectory({ name, files, vet, registry = null }) {
  const { problems, record } = await inspectPair({ name, files, vet })
  if (record && registry) {
    const refused = admission(registry, record)
    if (refused) problems.push(refused)
  }
  return problems
}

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

// checkCatalog checks every record directory of a catalog at root:
// { records, problems }. gate: 'required' fails without PUB_INSTALL in env;
// cue: a function that returns the path of cue.
export async function checkCatalog({ root = '.', gate = '', env = process.env, cue = () => ensureCue() } = {}) {
  const problems = []
  let registry = null
  if (env[VARIABLE] !== undefined && env[VARIABLE] !== '') {
    const parsed = registryOf(env[VARIABLE])
    if (parsed.error) problems.push(parsed.error)
    else registry = parsed.registry
  } else if (gate === 'required') {
    problems.push(`${VARIABLE} is not set: --gate required checks every record against it`)
  }
  const base = join(root, ROOT)
  if (!existsSync(base)) return { records: 0, problems }
  if (!lstatSync(base).isDirectory()) return { records: 0, problems: [...problems, `${ROOT}: not a directory`] }
  const bin = await cue()
  const vetter = async (bytes) => vet(bin, bytes)
  let records = 0
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (!entry.isDirectory()) {
      problems.push(`${ROOT}/${entry.name}: not a directory; ${ROOT}/ holds one directory per name`)
      continue
    }
    records++
    problems.push(...(await checkDirectory({ name: entry.name, files: readTree(join(base, entry.name)), vet: vetter, registry })))
  }
  return { records, problems }
}
