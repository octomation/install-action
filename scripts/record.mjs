// The record of an installer and its place in a catalog:
// catalog/<name>/index.json next to dist/<name>. schema/install.cue is the
// contract; this file only writes it.

export const ROOT = 'catalog'
export const RECORD_FILE = 'index.json'
export const SCHEMA_VERSION = 1

export const recordDir = (name) => `${ROOT}/${name}`
export const recordPath = (name) => `${recordDir(name)}/${RECORD_FILE}`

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

// URL is a URL the schema takes: https, with no quotes, angle brackets,
// backslashes, spaces or controls. It may still hold & ; $ ( ): escape it
// in HTML, and never put it unquoted on a shell line.
export const URL = /^https:\/\/[A-Za-z0-9._~:/?#@!$&()*+,;=%-]+$/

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
      emoji: r.emoji ?? null,
      about: r.about ?? null,
      url: r.url ?? null,
    },
    repository: r.repository,
    repository_id: r.repositoryId,
    tag: r.tag,
    sha: r.sha,
    published_at: r.publishedAt,
    platforms: sorted(new Set(r.platforms)),
    binaries: sorted(new Set(r.binaries)),
    script: `dist/${r.name}`,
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
