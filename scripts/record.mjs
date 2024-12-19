// The record of an installer and its place in a catalog: the action's own
// directory catalog/<name>/ holds index.json, the record, install.sh, the
// installer, and icon.svg when a record of schema 2 names it.
// schema/core.cue and schema/install.cue are the contract; this file writes
// it, and tells whether a directory holds a whole set of files.

import { layoutOf } from './artifacts.mjs'
import { readInstaller } from './installer.mjs'
import { iconProblem } from './svg.mjs'

export const ROOT = 'catalog'
export const RECORD_FILE = 'index.json'
export const SCRIPT_FILE = 'install.sh'
export const ICON_FILE = 'icon.svg'
// the files of a directory: the record, the installer, the icon
export const FILES = [RECORD_FILE, SCRIPT_FILE, ICON_FILE]
// the schema the action writes, and the newest it reads: 1 is the record of
// v0.1.0 to v0.3.0, which a catalog keeps until a publication replaces it
export const SCHEMA_VERSION = 2
export const SCHEMA_V1 = 1
export const PROFILE = 'published'

// nameOf is the name in the hub a record is of: project.name in schema 2,
// name in schema 1.
export const nameOf = (record) => (record?.schema === SCHEMA_V1 ? record.name : record?.project?.name)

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
// installer, vX.Y.Z of "owner/repo@vX.Y.Z"; null for "manual" or anything
// else.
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

// installRecordV1 builds a record of schema 1, as v0.1.0 to v0.3.0 wrote
// it: every key in the order of that schema and every absent value null.
// The action no longer publishes it; tests and examples write one, the form
// a catalog keeps reading.
export function installRecordV1(r) {
  return {
    schema: SCHEMA_V1,
    name: r.name,
    project: {
      // a title for people; the action has none to give yet
      title: null,
      emoji: r.emoji ?? null,
      about: r.about ?? null,
      url: r.url ?? null,
    },
    repository: r.repository,
    repository_id: r.repositoryId,
    tag: r.tag,
    since: r.since,
    sha: r.sha,
    published_at: r.publishedAt,
    platforms: sorted(new Set(r.platforms)),
    binaries: sorted(new Set(r.binaries)),
    checksum: r.checksum,
    layout: r.layout,
    script: SCRIPT_FILE,
    links: {
      release: `https://github.com/${r.repository}/releases/tag/${r.tag}`,
    },
    publisher: r.publisher,
  }
}

// installRecord builds the record of schema 2 an installer is published
// with: the core of the hub (core: the block of coreOf, without thumb) and
// the fields of the channel, every key in the order of the schema and every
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
    // what the publisher passed about the neighbouring hubs: absent when
    // nothing is left of the input links
    ...(r.neighbors && { neighbors: r.neighbors }),
  }
}

// canonical is the one byte form of a record: two-space JSON in the key order
// it was built with, every character past ASCII escaped, a final newline. Two
// runs of one release write the same bytes.
export const canonical = (record) =>
  JSON.stringify(record, null, 2).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`) + '\n'

// compareInstaller compares an installer with its record: { problem,
// warning }, each null or one line that names every difference. A record of
// schema 1 is compared as v0.3.0 did, the repository by its name; a record
// written by hand ("manual") keeps the installer of the action that wrote
// it. A record of schema 2 is compared by its repository_id: the installer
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
  const v2 = record.schema !== SCHEMA_V1
  const from = `${i.owner}/${i.repo}`
  pair('name', nameOf(record), i.name)
  if (!v2) pair('repository', record.repository, i.source)
  if (!v2) pair('repository', record.repository, from)
  pair('tag', record.tag, i.version)
  pair('since', record.since, i.since)
  pair('checksum', record.checksum, i.algorithm)
  pair('platforms', record.platforms, i.platforms.map((p) => p.platform).sort())
  pair('binaries', record.binaries, commands(i))
  pair('layout', record.layout, layoutOf(i))
  if (record.publisher !== 'manual') pair('publisher', record.publisher, i.generator)
  let warning = null
  if (v2 && from.toLowerCase() !== String(record.repository).toLowerCase()) {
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

// inspectPair tells what keeps the directory of a name from holding a
// whole set: index.json and install.sh, and icon.svg exactly when a record
// of schema 2 names it; a record the schema takes (vet, which returns cue's
// problems) of this name, with since no later than tag, an installer that
// agrees with it and a fit icon (scripts/svg.mjs). files maps every file under the
// directory, by its path inside it, to its bytes (null when they are not
// known); resolveId, when given, confirms that the repository an installer
// of schema 2 downloads from is the record's (compareInstaller). Each problem is one line; a record the schema
// refuses is one problem, and nothing is compared with it. record is the
// record when the schema takes it, else null.
export async function inspectPair({ name, files, vet, resolveId = null }) {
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
  const iconNamed = parsed && record?.schema !== SCHEMA_V1 && record?.icon === ICON_FILE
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
  const refused = await vet(bytes)
  if (refused.length) {
    problems.push(`${dir}/${RECORD_FILE} does not pass schema/install.cue: ${refused.join(' ')}`)
    return result()
  }
  const own = nameOf(record)
  if (own !== name) problems.push(`${dir}/${RECORD_FILE}: the record of ${own} in the directory of ${name}`)
  if (compareVersions(record.since, record.tag) > 0) problems.push(`${dir}/${RECORD_FILE}: since ${record.since} is later than tag ${record.tag}`)
  // schema 1 had its own URL; schema 2 takes the #URL of the core, which
  // the schema has checked
  if (record.schema === SCHEMA_V1 && record.project.url !== null && !urlFits(record.project.url)) problems.push(`${dir}/${RECORD_FILE}: project.url ${JSON.stringify(record.project.url)} is not an https URL with a host`)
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
