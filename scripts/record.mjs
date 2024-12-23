// The record of an installer and its place in a catalog: the action's own
// directory catalog/<name>/ holds index.json, the record, install.sh, the
// installer, and icon.svg when the record names it.
// schema/core.cue and schema/install.cue are the contract; this file writes
// it, and tells whether a directory holds a whole set of files.

import { linkOf, siteOf } from './address.mjs'
import { layoutOf } from './artifacts.mjs'
import { readInstaller } from './installer.mjs'
import { iconProblem } from './svg.mjs'

export const ROOT = 'catalog'
export const RECORD_FILE = 'index.json'
export const SCRIPT_FILE = 'install.sh'
export const ICON_FILE = 'icon.svg'
// the files of a directory: the record, the installer, the icon
export const FILES = [RECORD_FILE, SCRIPT_FILE, ICON_FILE]
// the schema the action writes and reads, the one number of the card of
// every hub; 2 is the number install-action v0.3.1 to v0.3.2 wrote the
// same card with, which check refuses with the fix
export const SCHEMA_VERSION = 1
export const SCHEMA_OF_V031 = 2
export const PROFILE = 'published'

// nameOf is the name in the hub a record is of: project.name.
export const nameOf = (record) => record?.project?.name

// rewriteCommand is the command that rewrites the cards and the files of the
// history of a catalog in the form of this version, in place.
export const rewriteCommand = (site) => `install-action rewrite --root . --catalog-url ${site || '<the https address of the catalog\'s site>'}`

export const recordDir = (name) => `${ROOT}/${name}`
export const recordPath = (name) => `${recordDir(name)}/${RECORD_FILE}`
export const scriptPath = (name) => `${recordDir(name)}/${SCRIPT_FILE}`

// parseVersion reads a stable vX.Y.Z, or null.
export function parseVersion(tag) {
  const m = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag || '')
  return m ? m.slice(1).map(BigInt) : null
}

// compareVersions compares two stable tags: -1, 0 or 1.
export function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  return 0
}

// versionOf is the version of the action that wrote a record or an
// installer, vX.Y.Z of "owner/repo@vX.Y.Z"; null for anything else.
export const versionOf = (publisher) => /@(v\d+\.\d+\.\d+)$/.exec(publisher || '')?.[1] ?? null

// toSecond drops fractions: the schema keeps timestamps to the second in UTC.
export function toSecond(timestamp) {
  const t = new Date(timestamp)
  if (Number.isNaN(t.getTime())) throw new Error(`not a timestamp: ${timestamp}`)
  return t.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

// oneLine collapses every run of whitespace to one space: the schema keeps
// one-line texts with single spaces.
export const oneLine = (s) => s.replace(/\s+/g, ' ').trim()

// emojiFits tells whether the schema takes an emoji: at most 8 code points,
// no ASCII, letters, digits, spaces or controls (ℹ️ is a letter to Unicode,
// #️⃣ starts with ASCII).
export const emojiFits = (e) => [...e].length <= 8 && !/[\x00-\x7f\p{L}\p{N}\p{Z}\p{Cc}]/u.test(e)

// URL is a URL the schema takes: https, a host of plain labels and an
// optional port, then a path, a query or a fragment with no quotes, angle
// brackets, backslashes, spaces or controls. It may still hold & ; $ ( ):
// escape it in HTML, and never put it unquoted on a shell line.
export const URL = /^https:\/\/[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*(:[0-9]{1,5})?([/?#][A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?$/

// urlFits tells whether a URL is one the schema takes and the URL parser
// reads as https with a host, the way a catalog's page reads it.
export function urlFits(u) {
  if (typeof u !== 'string' || !URL.test(u)) return false
  try {
    const parsed = new globalThis.URL(u)
    return parsed.protocol === 'https:' && parsed.hostname !== '' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

// cardOf reads the card of a project from the description of its repository,
// "<emoji> <text>": the emoji is the first grapheme when it is a pictograph.
// dropped is an emoji the schema would refuse, left out of the card.
export function cardOf(description) {
  const text = oneLine(description ?? '')
  if (!text) return { emoji: null, about: null }
  const [first] = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)
  const grapheme = first.segment
  if (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(grapheme)) {
    const about = text.slice(grapheme.length).trim() || null
    return emojiFits(grapheme) ? { emoji: grapheme, about } : { emoji: null, about, dropped: grapheme }
  }
  return { emoji: null, about: text }
}

// commands are the names the installer puts into the installation directory:
// the base names of the binaries, without .exe.
export const commands = (model) =>
  [...new Set(model.platforms.flatMap((p) => p.binaries.map((b) => b.split('/').pop().replace(/\.exe$/, ''))))].sort()

const sorted = (xs) => [...xs].sort()

// installRecord builds the record of schema 1 an installer is published
// with: the core of the hub (core: the block of coreOf, without thumb), the
// fields of the channel and its own link (link: linkOf of
// scripts/address.mjs), every key in the order of the schema and every
// absent value null.
export function installRecord(r) {
  const c = r.core
  const p = c.project
  return {
    schema: SCHEMA_VERSION,
    profile: PROFILE,
    repository_id: c.repository_id,
    repository: c.repository,
    tag: c.tag,
    sha: c.sha,
    published_at: c.published_at,
    slogan: c.slogan,
    links: { release: c.links.release },
    publisher: r.publisher,
    project: {
      name: r.name,
      title: p.title,
      about: p.about,
      description: p.description,
      emoji: p.emoji,
      url: p.url,
      kind: p.kind,
      theme: p.theme,
      family: p.family,
      status: p.status,
      archived: p.archived,
      fork: p.fork,
      upstream: p.upstream,
      license: p.license,
    },
    icon: c.icon ?? null,
    since: r.since,
    platforms: sorted(new Set(r.platforms)),
    binaries: sorted(new Set(r.binaries)),
    checksum: r.checksum,
    layout: r.layout,
    script: SCRIPT_FILE,
    version_command: r.versionCommand ?? null,
    notice: r.notice ?? null,
    link: r.link,
    // what the publisher passed about the neighbouring hubs: absent when
    // nothing is left of the input links
    ...(r.neighbors && { neighbors: r.neighbors }),
  }
}

// withLink is a card with its link: schema 1, link in its place before
// neighbors, every other key as it was. rewrite takes a card of schema 2 to
// schema 1 with it; the bytes are then those publish writes.
export function withLink(record, link) {
  const out = {}
  for (const [k, v] of Object.entries(record)) if (k !== 'link' && k !== 'neighbors') out[k] = k === 'schema' ? SCHEMA_VERSION : v
  out.link = link
  if (record.neighbors !== undefined) out.neighbors = record.neighbors
  return out
}

// canonical is the one byte form of a record: two-space JSON in the key order
// it was built with, every character past ASCII escaped, a final newline. Two
// runs of one release write the same bytes.
export const canonical = (record) =>
  JSON.stringify(record, null, 2).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`) + '\n'

// compareInstaller compares an installer with its record: { problem,
// warning }, each null or one line that names every difference. A record
// is compared by its repository_id: the installer
// downloads from its OWNER/REPO, the name at its publication, and the next
// publication follows a rename in the record. OWNER/REPO that differs from repository
// is a warning only when resolveId confirms it is the same repository:
// GitHub answers GET /repos/OWNER/REPO of a renamed repository by its old
// name, with its id. resolveId(owner/name) returns that id, null when
// GitHub has no such repository, and throws when it cannot tell; anything
// but the record's repository_id, and no resolveId, is a problem: an
// installer that downloads from another repository is never whole.
export async function compareInstaller(record, text, { resolveId = null } = {}) {
  const i = readInstaller(text)
  if (!i) return { problem: `${SCRIPT_FILE} is not an installer of install-action`, warning: null }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const diffs = []
  const pair = (key, theirs, ours) => same(theirs, ours) || diffs.push(`${key} is ${JSON.stringify(theirs)} in ${RECORD_FILE}, ${JSON.stringify(ours)} in ${SCRIPT_FILE}`)
  const from = `${i.owner}/${i.repo}`
  pair('name', nameOf(record), i.name)
  pair('tag', record.tag, i.version)
  pair('since', record.since, i.since)
  pair('checksum', record.checksum, i.algorithm)
  pair('platforms', record.platforms, i.platforms.map((p) => p.platform).sort())
  pair('binaries', record.binaries, commands(i))
  pair('layout', record.layout, layoutOf(i))
  pair('publisher', record.publisher, i.generator)
  let warning = null
  if (from.toLowerCase() !== String(record.repository).toLowerCase()) {
    const unconfirmed = (why) => diffs.push(`${SCRIPT_FILE} downloads from ${from}, ${RECORD_FILE} is of ${record.repository} (repository ${record.repository_id}), and ${why}`)
    if (!resolveId) unconfirmed('nothing here can confirm they are one repository')
    else {
      let id
      try {
        id = await resolveId(from)
      } catch (err) {
        id = undefined
        unconfirmed(`GitHub could not confirm they are one repository: ${err.message}`)
      }
      if (id === null) unconfirmed(`GitHub has no repository ${from}`)
      else if (id !== undefined && id !== record.repository_id) unconfirmed(`${from} is another repository on GitHub`)
      else if (id === record.repository_id) {
        warning = `${SCRIPT_FILE} downloads from ${from}, the name of repository ${record.repository_id} at its publication, now ${record.repository}; GitHub confirms they are one repository, and the next publication writes the new name`
      }
    }
  }
  const problem = diffs.length ? `${SCRIPT_FILE} does not agree with ${RECORD_FILE}: ${[...new Set(diffs)].join('; ')}` : null
  return { problem, warning }
}

// resolverOf is the resolveId of compareInstaller on an API client's rest:
// the id GitHub gives for owner/name, null for a 404, an error otherwise.
// Each name is asked once.
export function resolverOf(rest) {
  const seen = new Map()
  return (fullName) => {
    if (!seen.has(fullName)) {
      seen.set(
        fullName,
        (async () => {
          const [owner, name] = fullName.split('/')
          const r = await rest('GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
          if (r === null) return null
          if (!Number.isSafeInteger(r?.id)) throw new Error(`GitHub gave no id for ${fullName}`)
          return r.id
        })(),
      )
    }
    return seen.get(fullName)
  }
}

// linkProblem tells why the link of a card is not the one the rule of
// addresses gives for its name (linkOf of scripts/address.mjs), at the
// site of its own url, or at site when given: one line that names the fix,
// or null.
export function linkProblem(record, name, site = null) {
  const at = `${recordDir(name)}/${RECORD_FILE}`
  const own = siteOf(record.link?.url, name)
  const fix = `publish ${name} again, or rewrite the cards: ${rewriteCommand(site || own)}`
  if (!own) return `${at}: link.url ${JSON.stringify(record.link?.url)} is not <catalog-url>/catalog/${name}/, the page of ${name} by the rule of addresses; ${fix}`
  if (site && own !== site) return `${at}: link.url is of ${own}, and the catalog is served at ${site}; ${fix}`
  const want = linkOf(own, name)
  const differ = Object.keys(want).filter((k) => JSON.stringify(record.link[k]) !== JSON.stringify(want[k]))
  if (differ.length) return `${at}: link.${differ.join(', link.')} is not what the rule of addresses gives for ${name} at ${own}, ${differ.map((k) => JSON.stringify(want[k])).join(', ')}; ${fix}`
  return null
}

// formProblem tells why a parsed index.json is no card of this version
// before the schema looks at it, naming the fix: a card of schema 2 (v0.3.1
// to v0.3.2), a record of the form of v0.1.0 to v0.3.0, a card of schema 1
// without its link; null otherwise.
function formProblem(record, name, site) {
  const at = `${recordDir(name)}/${RECORD_FILE}`
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null
  if (record.schema === SCHEMA_OF_V031) {
    return `${at}: a card of schema ${SCHEMA_OF_V031}, which install-action v0.3.1 to v0.3.2 wrote; the card is schema ${SCHEMA_VERSION} now, with its link: publish ${name} again, or rewrite the cards: ${rewriteCommand(site)}`
  }
  if (record.schema === SCHEMA_VERSION && typeof record.name === 'string' && record.profile === undefined) {
    return `${at}: a record of the form install-action v0.1.0 to v0.3.0 wrote, which no version reads any more: publish ${name} again, or remove ${recordDir(name)}/ (revoke)`
  }
  if (record.schema === SCHEMA_VERSION && record.link === undefined) {
    return `${at}: a card of schema ${SCHEMA_VERSION} without its link: publish ${name} again, or rewrite the cards: ${rewriteCommand(site)}`
  }
  return null
}

// inspectPair tells what keeps the directory of a name from holding a
// whole set: index.json and install.sh, and icon.svg exactly when the
// record names it; a record the schema takes (vet, which returns cue's
// problems) of this name, with since no later than tag, the link the rule
// of addresses gives (at site when given, else at the site of its own
// url), an installer that agrees with it and a fit icon (scripts/svg.mjs).
// files maps every file under the
// directory, by its path inside it, to its bytes (null when they are not
// known); resolveId, when given, confirms that the repository an installer
// downloads from is the record's (compareInstaller). Each problem is one line; a record the schema
// refuses is one problem, and nothing is compared with it. record is the
// record when the schema takes it, else null.
export async function inspectPair({ name, files, vet, resolveId = null, site = null }) {
  const dir = recordDir(name)
  const problems = []
  const warnings = []
  const result = (record = null) => ({ problems, warnings, record })
  const bytes = files.get(RECORD_FILE)
  const script = files.get(SCRIPT_FILE)
  let record = null
  let parsed = false
  if (bytes) {
    try {
      record = JSON.parse(bytes.toString('utf8'))
      parsed = true
    } catch {}
  }
  const iconNamed = parsed && record?.icon === ICON_FILE
  const named = iconNamed ? FILES : [RECORD_FILE, SCRIPT_FILE]
  for (const f of [...files.keys()].sort()) if (!named.includes(f)) problems.push(`${dir}/${f}: a file the contract does not name; the directory holds ${RECORD_FILE} and ${SCRIPT_FILE}, and ${ICON_FILE} when the record names it`)
  if (!files.has(SCRIPT_FILE)) problems.push(`${dir}: no ${SCRIPT_FILE}`)
  if (!files.has(RECORD_FILE)) {
    problems.push(`${dir}: no ${RECORD_FILE}`)
    return result()
  }
  if (!bytes) {
    problems.push(`${dir}/${RECORD_FILE}: not readable`)
    return result()
  }
  if (!parsed) {
    problems.push(`${dir}/${RECORD_FILE}: not JSON`)
    return result()
  }
  const form = formProblem(record, name, site)
  if (form) {
    problems.push(form)
    return result()
  }
  const refused = await vet(bytes)
  if (refused.length) {
    problems.push(`${dir}/${RECORD_FILE} does not pass schema/install.cue: ${refused.join(' ')}`)
    return result()
  }
  const own = nameOf(record)
  if (own !== name) problems.push(`${dir}/${RECORD_FILE}: the record of ${own} in the directory of ${name}`)
  if (compareVersions(record.since, record.tag) > 0) problems.push(`${dir}/${RECORD_FILE}: since ${record.since} is later than tag ${record.tag}`)
  // the link of a record of another name is told by its name, once
  const link = own === name ? linkProblem(record, name, site) : null
  if (link) problems.push(link)
  if (iconNamed) {
    if (!files.has(ICON_FILE)) problems.push(`${dir}: no ${ICON_FILE}, which ${RECORD_FILE} names`)
    else {
      const icon = files.get(ICON_FILE)
      const why = icon ? iconProblem(icon) : { code: 'not readable' }
      if (why) problems.push(`${dir}/${ICON_FILE}: not an icon a hub takes (https://install-action.octolab.org/hubs/): ${why.code}${why.detail === undefined ? '' : ` (${why.detail})`}`)
    }
  }
  if (files.has(SCRIPT_FILE)) {
    const c = script ? await compareInstaller(record, script.toString('utf8'), { resolveId }) : { problem: `${SCRIPT_FILE} is not readable`, warning: null }
    if (c.problem) problems.push(`${dir}/${c.problem}`)
    if (c.warning) warnings.push(`${dir}/${c.warning}`)
  }
  return result(record)
}

// pairProblems is the problems of inspectPair.
export const pairProblems = async (opts) => (await inspectPair(opts)).problems
