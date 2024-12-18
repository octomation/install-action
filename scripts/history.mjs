// The history of an installer in the hub: one
// small file per version, history/<name>/<tag>.json, and the installer of
// every earlier layout of the archives, history/<name>/install.<layout>.sh.
// The file of a version says which release the hub had, on which
// platforms, and which installer installs it: the current one,
// catalog/<name>/install.sh, while the version keeps the layout of the
// record and is no older than its since, else the saved installer of its
// layout. A version once confirmed (publish checked its model against the
// assets and the sums of its release) stays installable through the hub.
//
// The neighbours: the input links of publish, the links the
// publisher's workflow collected from the actions of the other hubs, cut
// down to the neighbours and fields this catalog declares.

import { RefusedError } from './artifacts.mjs'
import { AXIS_VALUE, isLine, isUrl } from './core.mjs'
import { layoutOf } from './artifacts.mjs'
import { readInstaller } from './installer.mjs'
import { canonical, compareVersions, parseVersion, scriptPath } from './record.mjs'

export const HISTORY = 'history'
export const VERSION_SCHEMA = 1
export const historyDir = (name) => `${HISTORY}/${name}`
export const versionFile = (tag) => `${tag}.json`
export const layoutFile = (layout) => `install.${layout}.sh`
export const layoutPath = (name, layout) => `${historyDir(name)}/${layoutFile(layout)}`

const VERSION_NAME = /^(v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*))\.json$/
const LAYOUT_NAME = /^install\.([0-9a-f]{64})\.sh$/

const refuse = (message) => {
  throw new RefusedError(message)
}

// --- the neighbours -----------------------------------------------------------------

// The neighbours this catalog shows and the fields it takes; the facts are
// checked one by one.
const SLOGAN = (s) => isLine(s) && [...s].length <= 48 && !/(^|[^.])\.$/.test(s)
const COMMANDS = (xs) => {
  if (!Array.isArray(xs)) return undefined
  const good = xs.filter((c) => c && typeof c === 'object' && !Array.isArray(c) && typeof c.id === 'string' && AXIS_VALUE.test(c.id) && isLine(c.command) && c.command.length <= 512).map((c) => ({ id: c.id, command: c.command }))
  return good.length ? good : undefined
}
export const DECLARED = {
  brew: { install: COMMANDS, name: (s) => (isLine(s) && [...s].length <= 128 ? s : undefined), service: (b) => (typeof b === 'boolean' ? b : undefined) },
  skills: {},
  vanity: { install: COMMANDS },
  changelog: { slogan: (s) => (SLOGAN(s) ? s : undefined) },
}

// neighborsOf reads the input links: { neighbors, notes }, neighbors null
// when nothing is left. warn names what it drops: a link without a good
// url whole, a bad fact alone; an unknown field and an undeclared
// neighbour, this channel's own link included, go silently.
export function neighborsOf(input, warn = () => {}) {
  if (input === undefined || input === null || input === '') return { neighbors: null, notes: null }
  let links = input
  if (typeof input === 'string') {
    try {
      links = JSON.parse(input)
    } catch (err) {
      warn(`links: not JSON (${err.message}); the record goes without neighbors`)
      return { neighbors: null, notes: null }
    }
  }
  if (!links || typeof links !== 'object' || Array.isArray(links)) {
    warn('links: not a JSON object of hub to link; the record goes without neighbors')
    return { neighbors: null, notes: null }
  }
  const neighbors = {}
  for (const [hub, facts] of Object.entries(DECLARED)) {
    if (!(hub in links)) continue
    const l = links[hub]
    if (!l || typeof l !== 'object' || Array.isArray(l) || !(typeof l.url === 'string' && isUrl(l.url))) {
      warn(`links.${hub}: no https url; the link is dropped`)
      continue
    }
    const out = { url: l.url }
    for (const [fact, read] of Object.entries(facts)) {
      if (!(fact in l)) continue
      const v = read(l[fact])
      if (v === undefined) warn(`links.${hub}.${fact}: not a value the record takes; the fact is dropped`)
      else out[fact] = v
    }
    neighbors[hub] = out
  }
  const notes = neighbors.changelog ? { url: neighbors.changelog.url, ...(neighbors.changelog.slogan && { slogan: neighbors.changelog.slogan }) } : null
  return { neighbors: Object.keys(neighbors).length ? neighbors : null, notes }
}

// --- the file of a version --------------------------------------------------------

// versionRecord builds the file of a version, every key in the order of
// #Version, the optional ones only when they hold something.
export function versionRecord(v) {
  return {
    schema: VERSION_SCHEMA,
    repository_id: v.repositoryId,
    tag: v.tag,
    sha: v.sha,
    published_at: v.publishedAt,
    ...(v.listedAt && { listed_at: v.listedAt }),
    slogan: v.slogan ?? null,
    links: { release: v.release },
    ...(v.notes && { notes: v.notes }),
    profile: v.profile || 'published',
    publisher: v.publisher,
    platforms: [...new Set(v.platforms)].sort(),
    layout: v.layout,
    installer: v.installer,
  }
}

const parse = (bytes) => {
  try {
    const v = JSON.parse(bytes.toString('utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

// coverage reads what an installer installs: { layout, since, name } or null.
export function coverage(bytes) {
  const i = bytes ? readInstaller(bytes.toString('utf8')) : null
  return i ? { layout: layoutOf(i), since: i.since, name: i.name } : null
}

const covers = (c, layout, tag) => Boolean(c && c.layout === layout && parseVersion(c.since) && compareVersions(c.since, tag) <= 0)

// planHistory decides the files of history/<name>/ after a publication:
// a map of the file name inside the directory to its bytes, the whole set.
// opts:
//   name, tag, sha, layout     the version this run publishes
//   fields                     the rest of its file: repositoryId,
//                              publishedAt, slogan, release, notes,
//                              publisher, platforms
//   current                    the files of history/<name>/ at head
//   record                     { layout, since, tag } of the record after
//                              this run: the current installer
//   priorScript                the bytes of catalog/<name>/install.sh at
//                              head, when the pair there is whole
//   script                     the installer of this version's layout,
//                              rendered for it: used when the version is
//                              not the record's and no saved installer of
//                              its layout installs it
//   now                        the time a new file is listed at
// A file of another repository_id is dropped, with the installers only it
// used.
// Returns { files, changed: [names of version files it rewrote or added] }.
export function planHistory(opts) {
  const { name, tag, layout, record, now } = opts
  const current = opts.current || new Map()
  const files = new Map()
  const versions = new Map()
  for (const [f, bytes] of current) {
    const m = VERSION_NAME.exec(f)
    if (m && bytes) {
      const v = parse(bytes)
      // the history of another repository goes with its record: the gate
      // gave the name to this one
      if (v && v.repository_id === opts.fields.repositoryId) versions.set(m[1], v)
    } else if (LAYOUT_NAME.test(f) && bytes) files.set(f, bytes)
    // anything else in the directory is not the contract's: dropped
  }
  const currentPath = scriptPath(name)
  const isCurrent = (v) => v.layout === record.layout && compareVersions(record.since, v.tag) <= 0

  // the file of this version
  const before = versions.get(tag)
  if (before && before.sha !== opts.sha) refuse(`${historyDir(name)}/${versionFile(tag)} is of the commit ${before.sha}, and ${tag} points at ${opts.sha} now: a tag is never moved; delete the file only if the release is really another one`)
  // the artifact of a version never changes: the same tag again keeps
  // its layout and platforms
  if (before) {
    const was = [...new Set(before.platforms || [])].sort().join(' ')
    const now = [...new Set(opts.fields.platforms)].sort().join(' ')
    if (before.layout !== layout || was !== now) refuse(`${historyDir(name)}/${versionFile(tag)}: ${tag} was published with layout ${before.layout} for ${was}, and this run makes layout ${layout} for ${now}: the artifact of a version never changes; publish it with the inputs of its first publication (ids, config)`)
  }
  const mine = { tag, layout, platforms: opts.fields.platforms }
  let installer = currentPath
  if (!isCurrent(mine)) {
    const lf = layoutFile(layout)
    if (!covers(coverage(files.get(lf)), layout, tag)) {
      if (!covers(coverage(opts.script), layout, tag)) refuse(`the installer rendered for ${tag} does not install ${tag}: a bug of the action`)
      files.set(lf, opts.script)
    }
    installer = `${historyDir(name)}/${lf}`
  }
  versions.set(
    tag,
    versionRecord({
      ...opts.fields,
      tag,
      sha: opts.sha,
      layout,
      // listed_at is when the version came into the hub: never changed
      listedAt: before ? before.listed_at : now,
      profile: 'published',
      installer,
    }),
  )

  // every other version on the current installer that the new record's
  // installer does not install moves to the saved installer of its layout:
  // the installer at head, which installed it
  const prior = coverage(opts.priorScript)
  for (const [t, v] of versions) {
    if (t === tag || v.installer !== currentPath || isCurrent(v)) continue
    const lf = layoutFile(v.layout)
    if (!covers(coverage(files.get(lf)), v.layout, t)) {
      if (!covers(prior, v.layout, t)) refuse(`${historyDir(name)}/${versionFile(t)} is installed by ${currentPath}, which this run replaces, and no installer of its layout is left to install it; publish ${t} again first`)
      files.set(lf, opts.priorScript)
    }
    versions.set(t, { ...v, installer: `${historyDir(name)}/${lf}` })
  }

  // the saved installers no version uses any more go
  const used = new Set([...versions.values()].map((v) => v.installer))
  for (const f of [...files.keys()]) if (!used.has(`${historyDir(name)}/${f}`)) files.delete(f)
  const changed = []
  for (const [t, v] of [...versions].sort((a, b) => compareVersions(a[0], b[0]))) {
    const bytes = Buffer.from(canonical(v))
    if (!current.get(versionFile(t))?.equals(bytes)) changed.push(t)
    files.set(versionFile(t), bytes)
  }
  return { files, changed }
}

// --- the check --------------------------------------------------------------------

// COMMON are the fields the file of the record's tag shares with the record.
const COMMON = [
  ['repository_id', (r) => r.repository_id],
  ['tag', (r) => r.tag],
  ['sha', (r) => r.sha],
  ['published_at', (r) => r.published_at],
  ['slogan', (r) => r.slogan ?? null],
  ['links.release', (r) => r.links?.release],
  ['publisher', (r) => r.publisher],
  ['platforms', (r) => r.platforms],
  ['layout', (r) => r.layout],
]

// inspectHistory checks history/<name>/: { problems, warnings }. files maps
// every file of the directory by its path inside it to its bytes; record is
// the record of the name when the schema takes it, null else; script the
// bytes of catalog/<name>/install.sh; vet(bytes) returns cue's problems of
// #Version.
export async function inspectHistory({ name, files, record, script, vet, resolveId = null }) {
  const checked = new Map()
  const dir = historyDir(name)
  const problems = []
  const warnings = []
  const versions = new Map()
  for (const f of [...files.keys()].sort()) {
    const m = VERSION_NAME.exec(f)
    if (m) versions.set(m[1], f)
    else if (!LAYOUT_NAME.test(f)) problems.push(`${dir}/${f}: a file the contract does not name; ${dir}/ holds <tag>.json and install.<layout>.sh`)
  }
  const used = new Set()
  for (const [tag, f] of versions) {
    const bytes = files.get(f)
    const v = bytes ? parse(bytes) : null
    if (!v) {
      problems.push(`${dir}/${f}: not JSON`)
      continue
    }
    const refused = await vet(bytes)
    if (refused.length) {
      problems.push(`${dir}/${f} does not pass #Version of schema/install.cue: ${refused.join(' ')}`)
      continue
    }
    if (v.tag !== tag) problems.push(`${dir}/${f}: the file of ${v.tag}`)
    if (record && v.repository_id !== record.repository_id) problems.push(`${dir}/${f}: repository ${v.repository_id}, the record is of repository ${record.repository_id}`)
    const own = v.installer === scriptPath(name)
    if (!own && !v.installer.startsWith(`${dir}/`)) {
      problems.push(`${dir}/${f}: installer ${v.installer} is neither ${scriptPath(name)} nor a file of ${dir}/`)
      continue
    }
    used.add(v.installer)
    const bytesOf = own ? script : files.get(v.installer.slice(dir.length + 1))
    if (!bytesOf) {
      // a directory without its install.sh is told by the directory's check
      if (!own) problems.push(`${dir}/${f}: installer ${v.installer} does not exist`)
      continue
    }
    const c = coverage(bytesOf)
    // install.sh that disagrees with its record is told by the check of the
    // pair, once
    if (own && record && c && (c.name !== name || c.layout !== record.layout || c.since !== record.since || compareVersions(record.since, record.tag) > 0)) continue
    if (!c) problems.push(`${dir}/${f}: ${v.installer} is not an installer of install-action`)
    else if (c.name !== name) problems.push(`${dir}/${f}: ${v.installer} is the installer of ${c.name}`)
    else if (!own && record && !(await sameSource(bytesOf, record, resolveId, checked))) problems.push(`${dir}/${f}: ${v.installer} downloads from ${readInstaller(bytesOf.toString('utf8')).owner}/${readInstaller(bytesOf.toString('utf8')).repo}, which GitHub does not confirm as repository ${record.repository_id}`)
    else if (!covers(c, v.layout, v.tag)) problems.push(`${dir}/${f}: ${v.installer} does not install ${v.tag}: ${c.layout !== v.layout ? `layout ${c.layout}, the version has ${v.layout}` : `it installs from ${c.since}`}`)
  }
  for (const f of files.keys()) if (LAYOUT_NAME.test(f) && !used.has(`${dir}/${f}`)) warnings.push(`${dir}/${f}: no version uses it`)
  if (record && record.schema !== 1) {
    const f = versions.get(record.tag)
    if (!f) warnings.push(`${dir}: no file of ${record.tag}, the version of the record: the record was written without its version file (a run on an older pin, or before the history was filled); publish ${record.tag} again`)
    else {
      const v = parse(files.get(f))
      if (v) {
        const differ = COMMON.filter(([, get]) => JSON.stringify(get(v)) !== JSON.stringify(get(record))).map(([k]) => k)
        if (differ.length) problems.push(`${dir}/${f} does not agree with the record: ${differ.join(', ')}`)
      }
    }
  }
  // a record of schema 1 (install-action v0.3.0, or by hand) predates the
  // history: its next publication writes the file of its tag
  return { problems, warnings }
}

// sameSource: the repository a saved installer downloads from is the one of
// the record, by its name or, after a rename, by GitHub's answer for the old
// name with the record's id; no way to confirm is no (once per source).
async function sameSource(bytes, record, resolveId, cache) {
  const i = readInstaller(bytes.toString('utf8'))
  const from = `${i.owner}/${i.repo}`
  if (from.toLowerCase() === String(record.repository).toLowerCase()) return true
  if (!resolveId) return false
  if (!cache.has(from)) {
    let id
    try {
      id = await resolveId(from)
    } catch {
      id = undefined
    }
    cache.set(from, id === record.repository_id)
  }
  return cache.get(from)
}
