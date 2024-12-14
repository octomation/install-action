// The record of an installer and its place in a catalog: the action's own
// directory catalog/<name>/ holds exactly index.json, the record, and
// install.sh, the installer. schema/install.cue is the contract; this file
// writes it, and tells whether a directory holds a whole pair.

import { layoutOf } from './artifacts.mjs'
import { readInstaller } from './installer.mjs'

export const ROOT = 'catalog'
export const RECORD_FILE = 'index.json'
export const SCRIPT_FILE = 'install.sh'
export const FILES = [RECORD_FILE, SCRIPT_FILE]
export const SCHEMA_VERSION = 1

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

// installRecord builds the record of an installer, every key in the order of
// the schema and every absent value null.
export function installRecord(r) {
  return {
    schema: SCHEMA_VERSION,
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

// canonical is the one byte form of a record: two-space JSON in the key order
// it was built with, every character past ASCII escaped, a final newline. Two
// runs of one release write the same bytes.
export const canonical = (record) =>
  JSON.stringify(record, null, 2).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`) + '\n'

// disagreement compares an installer with its record: null when they agree,
// else one line that names every difference. A record written by hand
// ("manual") keeps the installer of the action that wrote it.
export function disagreement(record, text) {
  const i = readInstaller(text)
  if (!i) return `${SCRIPT_FILE} is not an installer of install-action`
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const diffs = []
  const pair = (key, theirs, ours) => same(theirs, ours) || diffs.push(`${key} is ${JSON.stringify(theirs)} in ${RECORD_FILE}, ${JSON.stringify(ours)} in ${SCRIPT_FILE}`)
  pair('name', record.name, i.name)
  pair('repository', record.repository, i.source)
  pair('repository', record.repository, `${i.owner}/${i.repo}`)
  pair('tag', record.tag, i.version)
  pair('since', record.since, i.since)
  pair('checksum', record.checksum, i.algorithm)
  pair('platforms', record.platforms, i.platforms.map((p) => p.platform).sort())
  pair('binaries', record.binaries, commands(i))
  pair('layout', record.layout, layoutOf(i))
  if (record.publisher !== 'manual') pair('publisher', record.publisher, i.generator)
  return diffs.length ? `${SCRIPT_FILE} does not agree with ${RECORD_FILE}: ${[...new Set(diffs)].join('; ')}` : null
}

// inspectPair tells what keeps the directory of a name from holding a
// whole pair: exactly index.json and install.sh, a record the schema takes
// (vet, which returns cue's problems) of this name, with since no later than
// tag and a URL the parser reads, and an installer that agrees with it.
// files maps every file under the directory, by its path inside it, to its
// bytes (null when they are not known). Each problem is one line; a record
// the schema refuses is one problem, and nothing is compared with it.
// record is the record when the schema takes it, else null.
export async function inspectPair({ name, files, vet }) {
  const dir = recordDir(name)
  const problems = []
  const result = (record = null) => ({ problems, record })
  for (const f of [...files.keys()].sort()) if (!FILES.includes(f)) problems.push(`${dir}/${f}: a file the contract does not name; the directory holds ${FILES.join(' and ')} only`)
  const bytes = files.get(RECORD_FILE)
  const script = files.get(SCRIPT_FILE)
  if (!files.has(SCRIPT_FILE)) problems.push(`${dir}: no ${SCRIPT_FILE}`)
  if (!files.has(RECORD_FILE)) {
    problems.push(`${dir}: no ${RECORD_FILE}`)
    return result()
  }
  if (!bytes) {
    problems.push(`${dir}/${RECORD_FILE}: not readable`)
    return result()
  }
  let record
  try {
    record = JSON.parse(bytes.toString('utf8'))
  } catch {
    problems.push(`${dir}/${RECORD_FILE}: not JSON`)
    return result()
  }
  const refused = await vet(bytes)
  if (refused.length) {
    problems.push(`${dir}/${RECORD_FILE} does not pass schema/install.cue: ${refused.join(' ')}`)
    return result()
  }
  if (record.name !== name) problems.push(`${dir}/${RECORD_FILE}: the record of ${record.name} in the directory of ${name}`)
  if (compareVersions(record.since, record.tag) > 0) problems.push(`${dir}/${RECORD_FILE}: since ${record.since} is later than tag ${record.tag}`)
  if (record.project.url !== null && !urlFits(record.project.url)) problems.push(`${dir}/${RECORD_FILE}: project.url ${JSON.stringify(record.project.url)} is not an https URL with a host`)
  if (files.has(SCRIPT_FILE)) {
    const d = script ? disagreement(record, script.toString('utf8')) : `${SCRIPT_FILE} is not readable`
    if (d) problems.push(`${dir}/${d}`)
  }
  return result(record)
}

// pairProblems is the problems of inspectPair.
export const pairProblems = async (opts) => (await inspectPair(opts)).problems
