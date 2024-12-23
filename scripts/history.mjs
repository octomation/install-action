// The history of an installer in the hub: one
// small file per version, history/<name>/<tag>.json, and the installer of
// every earlier layout of the archives, history/<name>/install.<layout>.sh.
// The file of a version says which release the hub had, on which
// platforms, and which installer installs it: the current one,
// catalog/<name>/install.sh, while the version keeps the layout of the
// record and is no older than its since, else the saved installer of its
// layout. A version once confirmed (publish checked its model against the
// assets and the sums of its release) stays installable through the hub,
// and its file carries the commands that install it: that installer at its
// address, with the tag (versionInstallOf of scripts/address.mjs).
//
// The neighbours: the input links of publish, the links the
// publisher's workflow collected from the actions of the other hubs, cut
// down to the neighbours and fields this catalog declares.

import { siteOf, versionInstallOf } from './address.mjs'
import { RefusedError } from './artifacts.mjs'
import { isLine, isUrl } from './core.mjs'
import { layoutOf } from './artifacts.mjs'
import { readInstaller } from './installer.mjs'
import { canonical, compareVersions, parseVersion, rewriteCommand, scriptPath } from './record.mjs'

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

// The rule every hub action applies to the links it is given, the same in
// each: the keys are the neighbours the catalog declares, the rest (this
// channel's own link, an undeclared channel, an unknown field of a link, a
// command of an unknown id) goes silently; a link without a good url goes
// whole, a bad command alone, a bad fact alone, each with a warning; then a
// link is cut to the fields this catalog declares for its neighbour.

// The neighbours this catalog shows and the fields it takes from each.
export const DECLARED = {
  brew: ['install', 'name', 'service'],
  skills: [],
  vanity: ['install'],
  changelog: ['slogan'],
}
// The ids of the open list of install commands; another id is skipped.
export const COMMAND_IDS = ['brew', 'curl', 'wget', 'go-install', 'go-get', 'claude', 'codex', 'skills', 'binary']

const runes = (s) => [...s].length
const STABLE = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const PLATFORM = /^[a-z0-9]+\/[a-z0-9_]+$/
const SKILL = /^[a-z0-9]+(-[a-z0-9]+)*$/
// a skill name stays within the 64 characters the skills hub allows
const SKILL_MAX = 64
const PACKAGE = /^[a-z0-9]+([.@+-][a-z0-9]+)*$/
const list = (re) => (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && re.test(x)) && new Set(v).size === v.length

// The facts a link may carry, each checked alone.
const FACTS = {
  since: (v) => typeof v === 'string' && STABLE.test(v),
  platforms: list(PLATFORM),
  skills: (v) => list(SKILL)(v) && v.every((x) => x.length <= SKILL_MAX),
  name: (v) => typeof v === 'string' && PACKAGE.test(v),
  service: (v) => typeof v === 'boolean',
  service_url: (v) => isLine(v) && runes(v) <= 512,
  slogan: (v) => isLine(v) && runes(v) <= 48 && !/(^|[^.])\.$/.test(v),
}

// a link's url: https, one line, at most 2048 characters
const goodUrl = (v) => typeof v === 'string' && isLine(v) && v.length <= 2048 && isUrl(v)

// commandsOf keeps the commands of known ids whose command is good, in
// their order: the list, or null when none is left or there is no list.
function commandsOf(xs, at, warn) {
  if (!Array.isArray(xs)) {
    warn(`${at}.install: not a list; dropped`)
    return null
  }
  const kept = []
  for (const c of xs) {
    if (!c || typeof c !== 'object' || Array.isArray(c) || typeof c.id !== 'string') {
      warn(`${at}.install: an element without an id; dropped`)
      continue
    }
    if (!COMMAND_IDS.includes(c.id)) continue
    if (!(isLine(c.command) && runes(c.command) <= 512)) {
      warn(`${at}.install: the ${c.id} command is not one line of at most 512 characters; dropped`)
      continue
    }
    kept.push({ id: c.id, command: c.command })
  }
  return kept.length ? kept : null
}

// neighborsOf reads the input links: { neighbors, notes }, neighbors null
// when nothing is left. Empty, not JSON or not an object: no neighbors and
// a warning.
export function neighborsOf(input, warn = () => {}) {
  const none = { neighbors: null, notes: null }
  if (input === undefined || input === null || input === '') {
    warn('links: none given; the record goes without neighbors')
    return none
  }
  let links = input
  if (typeof input === 'string') {
    try {
      links = JSON.parse(input)
    } catch (err) {
      warn(`links: not JSON (${err.message}); the record goes without neighbors`)
      return none
    }
  }
  if (!links || typeof links !== 'object' || Array.isArray(links)) {
    warn('links: not a JSON object of hub to link; the record goes without neighbors')
    return none
  }
  const neighbors = {}
  for (const [hub, fields] of Object.entries(DECLARED)) {
    const l = links[hub]
    if (l === undefined) continue
    const at = `links.${hub}`
    if (!l || typeof l !== 'object' || Array.isArray(l) || !goodUrl(l.url)) {
      warn(`${at}: no https url of one line and at most 2048 characters; the link is dropped`)
      continue
    }
    const good = { url: l.url }
    if (l.install !== undefined) {
      const install = commandsOf(l.install, at, warn)
      if (install) good.install = install
    }
    for (const [fact, ok] of Object.entries(FACTS)) {
      if (l[fact] === undefined) continue
      if (ok(l[fact])) good[fact] = l[fact]
      else warn(`${at}.${fact}: not a value a link takes; the fact is dropped`)
    }
    // cut down to the fields this catalog declares for the neighbour
    const out = { url: good.url }
    for (const f of fields) if (good[f] !== undefined) out[f] = good[f]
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
    install: v.install,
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
//   site                       the catalog's site: the commands of every
//                              file run its installer at its address
// A file of another repository_id is dropped, with the installers only it
// used. Every file gets the commands of its installer, a file written
// before they existed too.
// Returns { files, changed: [names of version files it rewrote or added] }.
export function planHistory(opts) {
  const { name, tag, layout, record, now, site } = opts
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
    const bytes = Buffer.from(canonical({ ...v, install: versionInstallOf(site, v.installer, t) }))
    if (!current.get(versionFile(t))?.equals(bytes)) changed.push(t)
    files.set(versionFile(t), bytes)
  }
  return { files, changed }
}

// --- the check --------------------------------------------------------------------

// COMMON are the fields the file of the record's tag shares with the
// record: [name, of the file, of the record]; notes of the file is the
// changelog neighbour of the record, { url, slogan }.
const same = (get) => [get, get]
const COMMON = [
  ['repository_id', ...same((r) => r.repository_id)],
  ['tag', ...same((r) => r.tag)],
  ['sha', ...same((r) => r.sha)],
  ['published_at', ...same((r) => r.published_at)],
  ['slogan', ...same((r) => r.slogan ?? null)],
  ['links.release', ...same((r) => r.links?.release)],
  [
    'notes',
    (v) => (v.notes ? { url: v.notes.url, ...(v.notes.slogan !== undefined && { slogan: v.notes.slogan }) } : null),
    (r) => (r.neighbors?.changelog ? { url: r.neighbors.changelog.url, ...(r.neighbors.changelog.slogan !== undefined && { slogan: r.neighbors.changelog.slogan }) } : null),
  ],
  ['profile', ...same((r) => r.profile)],
  ['publisher', ...same((r) => r.publisher)],
  ['platforms', ...same((r) => r.platforms)],
  ['layout', ...same((r) => r.layout)],
]

// inspectHistory checks history/<name>/: { problems, warnings }. files maps
// every file of the directory by its path inside it to its bytes; record is
// the record of the name when the schema takes it, null else; script the
// bytes of catalog/<name>/install.sh; vet(bytes) returns cue's problems of
// #Version. With a record, install of every file is held to the rule of
// addresses at the site of the record's link; site, when given, is the
// catalog's, which a refusal names when the record has no link to read.
export async function inspectHistory({ name, files, record, script, vet, resolveId = null, site: given = null }) {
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
  const site = (record ? siteOf(record.link?.url, name) : null) || given
  for (const [tag, f] of versions) {
    const bytes = files.get(f)
    const v = bytes ? parse(bytes) : null
    if (!v) {
      problems.push(`${dir}/${f}: not JSON`)
      continue
    }
    if (v.schema === 1 && v.install === undefined) {
      problems.push(`${dir}/${f}: no install, the commands that install ${tag}, which the file of a version carries since install-action v0.3.3: publish ${tag} again, or rewrite the files: ${rewriteCommand(site)}`)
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
    if (site) {
      const want = versionInstallOf(site, v.installer, v.tag)
      if (JSON.stringify(v.install) !== JSON.stringify(want)) problems.push(`${dir}/${f}: install is not what the rule of addresses gives for ${v.installer} and ${v.tag} at ${site}, ${JSON.stringify(want)}; publish ${v.tag} again, or rewrite the files: ${rewriteCommand(site)}`)
    }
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
  if (record) {
    const f = versions.get(record.tag)
    if (!f) warnings.push(`${dir}: no file of ${record.tag}, the version of the record: the record was written without its version file (a run on an older pin, or before the history was filled); publish ${record.tag} again`)
    else {
      const v = parse(files.get(f))
      if (v) {
        const differ = COMMON.filter(([, ofFile, ofRecord]) => JSON.stringify(ofFile(v)) !== JSON.stringify(ofRecord(record))).map(([k]) => k)
        if (differ.length) problems.push(`${dir}/${f} does not agree with the record: ${differ.join(', ')}`)
      }
    }
  }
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
