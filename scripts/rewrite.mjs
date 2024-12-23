// install-action rewrite: the cards and the files of the history of a
// catalog in the form of this version, in place, without the network. A
// card of schema 2, the form install-action v0.3.1 to v0.3.2 wrote, becomes
// schema 1 with its link, by the rule of addresses of --catalog-url; a card
// of schema 1 gets its link again; each history/<name>/<tag>.json gets the
// commands that install its version, from its installer. Every other field
// and every other file stay as they are: the installers byte for byte, the
// publisher of a card too, which its installer's generator line repeats.
//
//   install-action rewrite --root DIR --catalog-url URL
//
// A record of the form of v0.1.0 to v0.3.0 has no core to keep: it is left
// as it is, named in the problems; publish it again, or revoke it. So is a
// card of another name than its directory, a directory that is not a
// catalog name, and anything that is not a regular file or a directory:
// rewrite follows no symbolic link, so it writes nothing outside --root. Run
// install-action check after it: rewrite writes the form, the check judges
// the catalog.

import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { catalogSite, linkOf, versionInstallOf } from './address.mjs'
import { HISTORY } from './history.mjs'
import { NAME } from './installer.mjs'
import { canonical, RECORD_FILE, recordDir, ROOT, SCHEMA_OF_V031, SCHEMA_VERSION, withLink } from './record.mjs'

const VERSION_NAME = /^(v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*))\.json$/

const readJson = (file) => {
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

// what a path of the catalog is, never following a link: 'file', 'dir',
// 'none', or 'other' (a symbolic link, a device…)
const kind = (file) => {
  if (!existsSync(file) && !isLink(file)) return 'none'
  const st = lstatSync(file)
  return st.isFile() ? 'file' : st.isDirectory() ? 'dir' : 'other'
}
const isLink = (file) => {
  try {
    return lstatSync(file).isSymbolicLink()
  } catch {
    return false
  }
}
const validName = (name) => NAME.test(name) && name.length <= 64

// rewriteCatalog rewrites the catalog at root: { rewritten, problems },
// the paths it wrote from the root, and one line for each file it left.
export function rewriteCatalog({ root = '.', catalogUrl }) {
  const site = catalogSite(catalogUrl)
  const rewritten = []
  const problems = []
  const write = (rel, value) => {
    const file = join(root, rel)
    const bytes = canonical(value)
    if (readFileSync(file, 'utf8') === bytes) return
    writeFileSync(file, bytes)
    rewritten.push(rel)
  }
  // the directories of names under base, each a real directory of a
  // catalog name; anything else is named and left
  const dirs = (base) => {
    const k = kind(join(root, base))
    if (k === 'none') return []
    if (k !== 'dir') {
      problems.push(`${base}: not a directory; left as it is`)
      return []
    }
    const out = []
    for (const e of readdirSync(join(root, base)).sort()) {
      const k = kind(join(root, base, e))
      if (k !== 'dir') problems.push(`${base}/${e}: not a directory; left as it is`)
      else if (!validName(e)) problems.push(`${base}/${e}/: not a catalog name; left as it is`)
      else out.push(e)
    }
    return out
  }
  // a file to rewrite: a regular file, or a problem when it is anything else
  const regular = (rel) => {
    const k = kind(join(root, rel))
    if (k === 'file') return true
    if (k !== 'none') problems.push(`${rel}: not a regular file; left as it is`)
    return false
  }
  for (const name of dirs(ROOT)) {
    const rel = `${recordDir(name)}/${RECORD_FILE}`
    if (!regular(rel)) continue
    const record = readJson(join(root, rel))
    if (!record) problems.push(`${rel}: not a JSON object; left as it is`)
    else if (typeof record.name === 'string' && record.profile === undefined) problems.push(`${rel}: a record of the form install-action v0.1.0 to v0.3.0 wrote, with no core to keep; left as it is: publish ${name} again, or revoke it`)
    else if (record.schema !== SCHEMA_VERSION && record.schema !== SCHEMA_OF_V031) problems.push(`${rel}: schema ${JSON.stringify(record.schema)}, neither ${SCHEMA_VERSION} nor ${SCHEMA_OF_V031}; left as it is`)
    else if (record.project?.name !== name) problems.push(`${rel}: the card of ${JSON.stringify(record.project?.name ?? null)} in the directory of ${name}; left as it is`)
    else write(rel, withLink(record, linkOf(site, name)))
  }
  for (const name of dirs(HISTORY)) {
    for (const f of readdirSync(join(root, HISTORY, name)).sort()) {
      const m = VERSION_NAME.exec(f)
      if (!m) continue
      const rel = `${HISTORY}/${name}/${f}`
      if (!regular(rel)) continue
      const v = readJson(join(root, rel))
      const install = v && versionInstallOf(site, v.installer, m[1])
      if (!install) {
        problems.push(`${rel}: not the file of a version with an installer of the catalog; left as it is`)
        continue
      }
      write(rel, { ...v, install })
    }
  }
  return { rewritten, problems }
}
