// ownership.yml, the names a catalog of installers holds: one line per
// installer name, the repository it belongs to, by id, and its owner/repo
// for the people who read it:
//
//   maintainer: {"325270885": "octomation/maintainer"}
//
// The file is at the root of the showcase, in git history, like CODEOWNERS:
// the first publication of a name adds its line, a maintainer may add one by
// hand to reserve a name, and only removing the line frees it. One
// repository may hold several installers; an installer name belongs to one
// repository.
// The id decides; the label decides nothing.
//
// The grammar is the same in every action of the line: one line per name,
// sorted bytewise by name, each name once; nothing else, no comments, blank
// lines or indentation; LF line ends and a final newline. An empty file
// holds no names. It is valid YAML, but it is read by this line grammar,
// with no YAML dependency. The gate PUB_INSTALL never reads it.

import { NAME } from './installer.mjs'

export const FILE = 'ownership.yml'

// isName is the rule of an installer name, the one checkName enforces:
// kebab-case, at most 64 characters.
const isName = (s) => NAME.test(s) && s.length <= 64

// LABEL is the shape of the owner/repo of a line, the gate's.
export const LABEL = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const ID = /^[1-9][0-9]*$/
const LINE = /^([^:\s"'{}]+): \{"([^"]*)": "([^"]*)"\}$/

export const EXPECTED = `expected <name>: {"<repository id>": "owner/repo"}`
export const MISSING = `${FILE} is missing; every showcase holds its names in it`

const isId = (s) => ID.test(s) && Number.isSafeInteger(Number(s))
const before = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) < 0

// parse reads the text of ownership.yml: { names } with names a Map of name
// to { id, label } in the order of the file, or { error } naming the line.
export function parse(text) {
  const names = new Map()
  if (text === '') return { names }
  const lines = text.split('\n')
  // the text after the last newline: empty when the file ends with one
  const tail = lines.pop()
  if (tail !== '') lines.push(null)
  let last = null
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1
    // a last line without its newline is not a line of the form
    const m = lines[i] === null ? null : LINE.exec(lines[i])
    if (!m || !isName(m[1]) || !isId(m[2]) || !LABEL.test(m[3])) return { error: `${FILE}:${n}: ${EXPECTED}` }
    const [, name, id, label] = m
    if (names.has(name)) return { error: `${FILE}:${n}: ${name} appears twice` }
    if (last !== null && !before(last, name)) return { error: `${FILE}:${n}: ${name} is out of order; lines are sorted by name` }
    names.set(name, { id: Number(id), label })
    last = name
  }
  return { names }
}

// line writes one line, without its newline.
export const line = (name, { id, label }) => `${name}: {${JSON.stringify(String(id))}: ${JSON.stringify(label)}}`

// serialize writes names, a Map of name to { id, label }, in the form parse
// reads: sorted bytewise, a final newline, empty for none.
export function serialize(names) {
  const sorted = [...names].sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
  return sorted.map(([name, v]) => `${line(name, v)}\n`).join('')
}

// heldBy is the message of a name another repository holds.
export const heldBy = (name, { id, label }) => `${name} is held by ${label} (repository ${id}) in ${FILE}; choose another name, or a maintainer moves the line`

// recordProblem tells whether a record agrees with the file: null, or the
// message without the record's path (and without its name when the name
// has no line: then the message is the name's).
export function recordProblem(names, name, id) {
  const owner = names.get(name)
  if (!owner) return `${name} has records but no line in ${FILE}`
  if (owner.id !== id) return `repository ${id} does not hold ${name}; ${FILE} gives it to ${owner.label} (${owner.id})`
  return null
}

// standing tells where a name stands in the file for the repository id:
// { status, message } with status yours, free or held.
export function standing(names, { name, id }) {
  const owner = names.get(name)
  if (!owner) return { status: 'free', message: `${name}: free, claimed by the first publication; a maintainer can reserve it now` }
  if (owner.id === id) return { status: 'yours', message: `${name}: yours` }
  return { status: 'held', message: `${name}: held by ${owner.label} (repository ${owner.id})` }
}

// --- publish: the file on the head the commit is built on ---------------------------

const idOf = (bytes) => {
  if (!bytes) return null
  try {
    const v = JSON.parse(bytes.toString('utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) && Number.isSafeInteger(v.repository_id) && v.repository_id > 0 ? v.repository_id : null
  } catch {
    return null
  }
}

// ownershipFor decides what a publication of the installer `name` by the
// repository { id, full_name } does with ownership.yml, bytes the file at
// the head it builds on (null: none); current and history are the files of
// catalog/<name>/ and history/<name>/ at that head. { problem } refuses;
// otherwise { change, notice }, change the bytes of the file to write in
// the same commit as the record (null: as it is).
//   - a line of another id: the name is held, refused;
//   - a line of this id: on; a label that is not the current owner/repo is
//     written again (it fixes itself, a notice);
//   - no line: claimed, unless a record of the name names another
//     repository, or the directories hold files and none of them gives this
//     repository's id (fail closed: the showcase is inconsistent, a
//     maintainer fixes it).
// A record of another repository under this repository's line is refused
// too: a publication never replaces another repository's record or history.
export function ownershipFor({ bytes, name, repo, current, history }) {
  if (!bytes) return { problem: MISSING }
  const { names, error } = parse(bytes.toString('utf8'))
  if (error) return { problem: error }
  const own = names.get(name)
  if (own && own.id !== repo.id) return { problem: heldBy(name, own) }
  const files = [[`catalog/${name}/index.json`, current.get('index.json')], ...[...history].filter(([f]) => f.endsWith('.json')).map(([f, b]) => [`history/${name}/${f}`, b])]
  const ids = files.map(([p, b]) => [p, idOf(b)]).filter(([, id]) => id !== null)
  if (own) {
    for (const [p, id] of ids) {
      const wrong = recordProblem(names, name, id)
      if (wrong) return { problem: `${p}: ${wrong}; the showcase is inconsistent: a maintainer fixes the record or the line, then the job runs again` }
    }
    if (own.label === repo.full_name) return { change: null, notice: null }
    names.set(name, { id: repo.id, label: repo.full_name })
    return { change: Buffer.from(serialize(names)), notice: `${FILE}: the line of ${name} names ${own.label}; this publication writes ${repo.full_name}, the owner/repo of repository ${repo.id} now` }
  }
  const other = ids.find(([, id]) => id !== repo.id)
  if (other) return { problem: `${other[0]}: repository ${other[1]} holds records of ${name}, and ${FILE} has no line of ${name}; the showcase is inconsistent: a maintainer adds the line of ${name} or removes the records, then the job runs again` }
  if (!ids.length && (current.size || history.size)) {
    return { problem: `${name} has records but no line in ${FILE}, and no record of ${name} gives its repository id; the showcase is inconsistent: a maintainer adds the line of ${name} or removes the records, then the job runs again` }
  }
  names.set(name, { id: repo.id, label: repo.full_name })
  return { change: Buffer.from(serialize(names)), notice: `${FILE}: ${name} is claimed for ${repo.full_name} (repository ${repo.id}) by this publication` }
}

// --- the early check: what preview tells before the release -------------------------

// readShowcaseFile reads ownership.yml of a showcase without a clone: the
// public file first, without a token, then the contents API with the token
// the command has. { text }, { missing: message } when the showcase is
// readable and has no file, or { unreadable: message }: the early check
// never passes silently.
export async function readShowcaseFile(showcase, { fetch = globalThis.fetch, rest } = {}) {
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${showcase}/HEAD/${FILE}`, { signal: AbortSignal.timeout(30_000) })
    if (res.ok) return { text: await res.text() }
  } catch {
    // a private showcase, or no network: the API below
  }
  if (rest) {
    try {
      const res = await rest('GET', `/repos/${showcase}/contents/${FILE}`)
      if (res && res.type === 'file' && typeof res.content === 'string') return { text: Buffer.from(res.content, 'base64').toString('utf8') }
      // no such file: missing when the showcase itself is readable, since a
      // repository the token cannot see answers 404 too
      if (res === null && (await rest('GET', `/repos/${showcase}`))) return { missing: `${showcase}: ${MISSING}` }
    } catch {
      // not readable with this token
    }
  }
  return { unreadable: `not checked: ${FILE} of ${showcase} is not readable` }
}

// earlyCheck is what the preview says of the installer name before the
// release: { note } (yours or free, a plain line), { warning } (no file, or
// a file that cannot be read: never a silent pass) or { refusal } (held, or
// a file that does not parse).
export function earlyCheck(read, name, id) {
  if (read.missing) return { warning: read.missing }
  if (read.unreadable) return { warning: read.unreadable }
  const { names, error } = parse(read.text)
  if (error) return { refusal: error }
  const s = standing(names, { name, id: Number(id) })
  return s.status === 'held' ? { refusal: s.message } : { note: s.message }
}
