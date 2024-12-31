import { cardFields } from './project.mjs'
// The shared core of a record, the card every OctoLab hub writes with the
// same names and meaning: a pure function of a snapshot of a repository, its
// release and its files at the tag, to the block of the core and its
// diagnostics, the pairs "field + class". tests/fixtures/core holds its
// reference data, which this code reproduces.
//
// The definitions, as JavaScript needs them spelled out:
//   - a character is a code point: lengths count code points, never UTF-16
//     units, and neighbours are code points;
//   - the white space is the Unicode White_Space set below, not \s or trim();
//   - in the expressions \s is exactly [\t\n\f\r ] and . any character but
//     U+000A: JavaScript's are wider and are written out;
//   - "case-insensitive" folds only the ASCII letters A-Z, so no regular
//     expression here uses the i flag: names are classes like [sS].

import { icon } from './svg.mjs'

export { icon }

// White space: the characters with the Unicode property White_Space.
const WS = '\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const RE_WS = new RegExp(`[${WS}]`, 'u')
const RE_WS_RUN = new RegExp(`[${WS}]+`, 'gu')
const RE_EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, 'gu')
const RE_LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u
const RE_ANY_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u
const RE_CC = /\p{Cc}/u
const RE_NOT_EMOJI = /[\u0000-\u007f\p{L}\p{N}\p{Z}\p{Cc}]/u

// https-URL: the expression #URL of the reference schema, character for character.
const RE_URL = /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]+)?(?:[/?#][A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?$/

export const KINDS = ['cli', 'app', 'action', 'service', 'library', 'research', 'catalog', 'template', 'site']
export const THEMES = ['agents', 'dev-workflow', 'knowledge', 'productivity', 'go-toolkit', 'platform']
export const FAMILIES = ['octolab', 'tact', 'sparkle', 'hugs', 'lifeos']
export const STATUSES = ['active', 'experimental', 'legacy']
// the form of an axis value: the rules of GitHub for a topic, one dash
// inside a value
export const AXIS_VALUE = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const DICTIONARIES = { kind: KINDS, theme: THEMES, family: FAMILIES, status: STATUSES }

// axisLines are what check prints of the axes it read: one line per axis,
// and a note for a value outside the dictionary of the values in use,
// neither a refusal nor a warning (a typo such as kind--clii shows there).
export function axisLines(project) {
  const lines = []
  for (const [axis, dictionary] of Object.entries(DICTIONARIES)) {
    const value = project?.[axis] ?? null
    lines.push(`axis ${axis}: ${value === null ? '—' : value}`)
    if (value !== null && !dictionary.includes(value)) lines.push(`note: ${axis} ${value} is not one of the values in use (${dictionary.join(', ')}); a new value is fine, a typo is not`)
  }
  return lines
}
const GENERIC_TITLES = ['tool', 'service', 'module', 'library', 'template', 'project']
const DESCRIPTION_MAX = 400
const SLOGAN_MAX = 48

// The fields of the diagnostics in their order: the diagnostics are listed in it.
const FIELD_ORDER = [
  'project.kind', 'project.theme', 'project.family', 'project.status',
  'project.emoji', 'project.about', 'project.url', 'project.license',
  'project.title', 'project.description', 'thumb', 'icon', 'slogan',
  'published_at',
]

// Which channels carry the picture and the icon. Only these channels give
// the pairs about thumb and icon, warnings and form
// errors alike.
export const CHANNELS = ['vanity', 'skills', 'homebrew-tap', 'install']
const CARRIERS = { thumb: ['vanity', 'skills', 'homebrew-tap'], icon: ['homebrew-tap', 'install'] }

// ---------------------------------------------------------------------------
// The common definitions
// ---------------------------------------------------------------------------

export const trim = (text) => text.replace(RE_EDGES, '')
export const collapse = (text) => trim(text.replace(RE_WS_RUN, ' '))
export const isWhiteSpace = (ch) => RE_WS.test(ch) && ch.length === 1
export const isLetterOrDigit = (ch) => RE_LETTER_OR_DIGIT.test(ch)
export const codePoints = (text) => [...text]
export const length = (text) => codePoints(text).length
export const asciiLower = (text) => text.replace(/[A-Z]/g, (ch) => ch.toLowerCase())

// A line: not empty, no white space at the edges, no two spaces in a row, no
// white space but U+0020, no character of the category Cc.
export function isLine(text) {
  if (typeof text !== 'string' || text === '') return false
  if (text.includes('  ')) return false
  for (const ch of text) if ((isWhiteSpace(ch) && ch !== ' ') || RE_CC.test(ch)) return false
  return !isWhiteSpace(text[0]) && !isWhiteSpace(text[text.length - 1])
}

export const isUrl = (text) => RE_URL.test(text)

// A pair of the diagnostics. Implementations compare field and class; code and detail are
// this file's own words, for people.
function note(field, klass, code, detail) {
  const item = { field, class: klass, code }
  if (detail !== undefined) item.detail = detail
  return item
}
export const warning = (field, code, detail) => note(field, 'warning', code, detail)
export const formError = (field, code, detail) => note(field, 'form-error', code, detail)

// One pair at most for a field and a class, whatever the number of
// reasons; the first one found stays. Then the order of FIELD_ORDER.
export function ordered(items) {
  const seen = new Set()
  const out = []
  for (const item of items) {
    const key = `${item.field}\u0000${item.class}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
    .map((item, i) => [FIELD_ORDER.indexOf(item.field), i, item])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([, , item]) => item)
}

// ---------------------------------------------------------------------------
// The release: published_at, links.release and slogan
// ---------------------------------------------------------------------------

// published_at of the release: UTC, YYYY-MM-DDTHH:MM:SSZ, fractions dropped.
export function normalizeTime(value) {
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|[+-]\d\d:\d\d)$/.exec(value)
  if (!match) throw new Error(`published_at is not an RFC 3339 time: ${JSON.stringify(value)}`)
  const [, y, mo, d, h, mi, s, zone] = match
  let ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)
  if (zone !== 'Z') ms -= (zone[0] === '-' ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6))) * 60000
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

// links.release: every byte of the tag in UTF-8 but A-Z, a-z, 0-9 and . _ ~ - /
// becomes % and two upper-case hexadecimal digits.
export function releaseLink(repository, tag) {
  let escaped = ''
  for (const byte of Buffer.from(tag, 'utf8')) {
    const ch = String.fromCharCode(byte)
    escaped += /[A-Za-z0-9._~\-/]/.test(ch) ? ch : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
  }
  return `https://github.com/${repository}/releases/tag/${escaped}`
}

// The tag and the name of a release that exists → { slogan, diagnostics }.
export function slogan(tag, name) {
  const missing = { slogan: null, diagnostics: [warning('slogan', 'no-slogan')] }
  if (name === null || name === undefined) return missing
  const prefix = `${tag} \u2014 `
  const trimmed = trim(name)
  if (!trimmed.startsWith(prefix)) return missing
  let text = trimmed.slice(prefix.length) // all that follows, not trimmed
  // A closing period goes when no other period stands before it, a text of a
  // single period included; an ellipsis of periods stays whole.
  if (text.endsWith('.') && !text.endsWith('..')) text = text.slice(0, -1)
  const n = length(text)
  if (!isLine(text) || n < 1 || n > SLOGAN_MAX) return missing
  return { slogan: text, diagnostics: [] }
}

// The release fields by the state of the release → { tag, sha, published_at, slogan,
// links, diagnostics }. release: null when there is no version; published_at
// null for a tag without a GitHub release.
export function releaseFields(repository, release) {
  const fields = { tag: null, sha: null, published_at: null, slogan: null, links: { release: null } }
  if (release === null || release === undefined) return { ...fields, diagnostics: [] }
  fields.tag = release.tag_name
  fields.sha = release.sha
  if (release.published_at === null || release.published_at === undefined) {
    // "the tag has no GitHub release" is one pair, the field published_at.
    return { ...fields, diagnostics: [warning('published_at', 'no-release')] }
  }
  fields.published_at = normalizeTime(release.published_at)
  fields.links.release = releaseLink(repository, fields.tag)
  const named = slogan(fields.tag, release.name)
  fields.slogan = named.slogan
  return { ...fields, diagnostics: named.diagnostics }
}

// ---------------------------------------------------------------------------
// The description of the repository: emoji and about
// ---------------------------------------------------------------------------

// From 1 to 8 code points, none of them ASCII or of the categories L, N, Z, Cc.
export function isEmoji(token) {
  const n = length(token)
  return n >= 1 && n <= 8 && !RE_NOT_EMOJI.test(token)
}

// The characters before the first white space, and where the token ends.
function firstToken(text) {
  const found = RE_WS.exec(text)
  return found === null ? [text, text.length] : [text.slice(0, found.index), found.index]
}

// description of the repository → { emoji, about, diagnostics }.
export function describe(description) {
  const text = trim(description ?? '')
  if (text === '') {
    return { emoji: null, about: null, diagnostics: [warning('project.emoji', 'no-emoji'), warning('project.about', 'no-description')] }
  }
  const diagnostics = []
  const [token, end] = firstToken(text)
  let emoji = null
  let rest = text
  if (isEmoji(token) && end < text.length) {
    emoji = token
    rest = text.slice(end)
  } else {
    // the warning comes with any null, a description of one emoji too.
    diagnostics.push(warning('project.emoji', 'no-emoji'))
  }
  let about = collapse(rest)
  if (!isLine(about)) {
    about = null
    diagnostics.push(warning('project.about', 'not-a-line'))
  }
  return { emoji, about, diagnostics }
}

// ---------------------------------------------------------------------------
// The site, the license
// ---------------------------------------------------------------------------

// homepage of the repository → { url, diagnostics }.
export function homepage(value) {
  const text = trim(value ?? '')
  if (text === '') return { url: null, diagnostics: [] }
  if (isUrl(text)) return { url: text, diagnostics: [] }
  return { url: null, diagnostics: [warning('project.url', 'invalid-homepage')] }
}

// license of the repository → the SPDX id, or null. No diagnostics.
export function licenseId(license) {
  const spdx = license?.spdx_id
  return spdx === undefined || spdx === null || spdx === 'NOASSERTION' ? null : spdx
}

// ---------------------------------------------------------------------------
// The axes from topics
// ---------------------------------------------------------------------------

// topics and is_template → { kind, theme, family, status, diagnostics }.
// A topic of an axis is <axis>--<value>, such as kind--cli; the
// values are open, of the form AXIS_VALUE. The dictionaries of the values
// in use are information only: axisNotes names a value outside them.
export function axes(topics, isTemplate) {
  const diagnostics = []
  const one = (axis) => {
    const start = `${axis}--`
    const values = (topics ?? []).filter((topic) => topic.startsWith(start)).map((topic) => topic.slice(start.length))
    const field = `project.${axis}`
    if (values.length > 1) {
      diagnostics.push(formError(field, 'multiple-values', values.join(', ')))
      return [null, values.length]
    }
    if (values.length === 1) {
      const value = values[0]
      if (value === '') {
        diagnostics.push(formError(field, 'empty-value'))
        return [null, 1]
      }
      if (!AXIS_VALUE.test(value)) {
        diagnostics.push(formError(field, 'invalid-value', value))
        return [null, 1]
      }
      if (axis === 'status' && value === 'archived') {
        diagnostics.push(formError(field, 'archived-is-a-flag'))
        return [null, 1]
      }
    }
    return [values.length ? values[0] : null, values.length]
  }

  let [kind, count] = one('kind')
  if (count === 0) {
    if (isTemplate) kind = 'template'
    else diagnostics.push(warning('project.kind', 'no-declaration'))
  } else if (kind === 'template' && !isTemplate) {
    diagnostics.push(formError('project.kind', 'template-without-flag'))
    kind = null
  } else if (kind !== null && kind !== 'template' && isTemplate) {
    diagnostics.push(formError('project.kind', 'kind-against-template-flag', kind))
    kind = null
  }

  const [theme, themes] = one('theme')
  if (themes === 0) diagnostics.push(warning('project.theme', 'no-declaration'))
  const [family] = one('family')
  let [status, statuses] = one('status')
  if (statuses === 0) status = 'active'
  return { kind, theme, family, status, diagnostics }
}

// ---------------------------------------------------------------------------
// README: title and description
// ---------------------------------------------------------------------------

// \s and \S of the expressions, RE2's: exactly [\t\n\f\r ] and its complement.
const S = '[\\t\\n\\f\\r ]'
const NS = '[^\\t\\n\\f\\r ]'

// Names joined by |, case-insensitive for ASCII letters only. loneLower: a
// name of one letter matches in lower case only (the HTML step of clean).
function names(list, loneLower = false) {
  return list
    .map((name) => (loneLower && name.length === 1 ? name : name.replace(/[a-z]/g, (ch) => `[${ch}${ch.toUpperCase()}]`)))
    .join('|')
}

const RE_FENCE = /^(`{3,})[^`]*$|^(~{3,})/ // ^(`{3,})[^`]*$ or ^(~{3,}).*$
const RE_HEADING = /^#[ \t]+([^\n]*)$/
const RE_ONLY_HASHES = /^#+$/
const RE_CLOSING_HASHES = /[ \t]#+$/
const RE_SCOPE_END = /^#{1,6}(?:[ \t]|$)/
const RE_SETEXT = /^(?:=+|-+)[ \t]*$/

const RE_IMAGE = /!\[[^\]]*\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])?/g
const RE_FOOTNOTE = /\[\^[^\]]*\]/g
const RE_LINK = /\[([^[\]]*)\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])/g
const RE_LINK_ANY = new RegExp(RE_LINK.source)
const RE_AUTOLINK = /<(https?:\/\/[^\t\n\f\r <>]*)>/g
const RE_COMMENT = /<!--[^]*?-->/g

const REMOVED_NAMES = ['sup', 'sub', 'picture', 'svg', 'style', 'script']
const BLOCK_NAMES = [
  'address', 'article', 'aside', 'blockquote', 'center', 'details', 'dialog', 'div', 'dl',
  'fieldset', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr',
  'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'ul',
]
const INLINE_NAMES = [
  'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'del', 'dfn', 'em', 'font', 'i', 'img',
  'ins', 'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'tt', 'u', 'var', 'wbr',
]
// (?is)<(NAMES)(\s[^>]*)?>.*?</(NAMES)\s*>
const RE_ELEMENT = new RegExp(`<(?:${names(REMOVED_NAMES)})(?:${S}[^>]*)?>[^]*?</(?:${names(REMOVED_NAMES)})${S}*>`, 'g')
// (?i)</?(NAME)(\s[^<>]*)?/?>
const RE_TAG = new RegExp(`</?(?:${names([...BLOCK_NAMES, ...INLINE_NAMES], true)})(?:${S}[^<>]*)?/?>`, 'g')
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', copy: '\u00a9', reg: '\u00ae', trade: '\u2122',
}
const RE_ENTITY = new RegExp(`&(${Object.keys(ENTITIES).join('|')}|#[0-9]+|#[xX][0-9A-Fa-f]+);`, 'g')

// (?i)^</?(NAME)([\s/>]|$), NAME a block name
const RE_BLOCK_HTML = new RegExp(`^</?(?:${names(BLOCK_NAMES)})(?:${S}|[/>]|$)`)
const RE_BLOCK_LIST = /^(?:[-*+]|[0-9]{1,9}[.)])(?:[ \t]|$)/
const RE_BLOCK_TABLE = /^[-|: \t]+$/
const RE_BLOCK_DEFINITION = new RegExp(`^\\[[^\\]]+\\]:[ \\t]*${NS}`)

// Without the leading spaces U+0020, three at most.
const s3 = (text) => text.replace(/^ {0,3}/, '')

// A quote line.
const isQuote = (line) => s3(line).startsWith('>')

// The unwrapped form. Of a quote, the markers go while the line
// starts with one, `>` and one space U+0020 after it if there is one, and s3
// applies once more.
function unwrap(line) {
  let text = s3(line)
  if (!text.startsWith('>')) return text
  while (text.startsWith('>')) {
    text = text.slice(1)
    if (text.startsWith(' ')) text = text.slice(1)
  }
  return s3(text)
}

// An indented line.
const isIndented = (line) => !isQuote(line) && (line.startsWith('    ') || line.startsWith('\t'))

// An empty line.
const isEmpty = (line) => trim(line) === ''

// Code blocks and comments in one pass with one state: they do not nest,
// whichever opened first holds.
function codeAndComments(lines, plain) {
  const code = lines.map(() => false)
  const comment = lines.map(() => false)
  let i = 0
  while (i < lines.length) {
    const fence = RE_FENCE.exec(plain[i])
    if (fence) {
      const mark = fence[1] ?? fence[2]
      const closing = new RegExp(`^${mark[0]}{${mark.length},}[${WS}]*$`, 'u')
      code[i++] = true
      while (i < lines.length) {
        code[i++] = true
        if (closing.test(plain[i - 1])) break
      }
    } else if (s3(lines[i]).startsWith('<!--')) {
      while (i < lines.length) {
        comment[i++] = true
        if (lines[i - 1].includes('-->')) break
      }
    } else {
      i++
    }
  }
  return { code, comment }
}

function entity(match, body) {
  if (body[0] !== '#') return ENTITIES[body]
  const hex = body[1] === 'x' || body[1] === 'X'
  const n = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
  if (!(n <= 0x10ffff) || (n >= 0xd800 && n <= 0xdfff)) return match
  return String.fromCodePoint(n)
}

// The emphasis step of clean, its second part: a `*` with a neighbour that
// is not white space, a `_` with a neighbour that is not a letter or a digit.
// Neighbours are code points, looked at before removal; the edge counts as
// white space.
function emphasis(text) {
  const chars = codePoints(text)
  let out = ''
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    if (ch === '*' || ch === '_') {
      const before = i > 0 ? chars[i - 1] : ' '
      const after = i + 1 < chars.length ? chars[i + 1] : ' '
      if (ch === '*' && (!isWhiteSpace(before) || !isWhiteSpace(after))) continue
      if (ch === '_' && !(isLetterOrDigit(before) && isLetterOrDigit(after))) continue
    }
    out += ch
  }
  return out
}

// The steps of clean, in order.
export function clean(input) {
  let text = input.replace(RE_IMAGE, '') // 6. images
  text = text.replace(RE_FOOTNOTE, '') // 7. footnote references
  while (RE_LINK_ANY.test(text)) text = text.replace(RE_LINK, '$1') // 8. links, while there are matches
  text = text.replace(RE_AUTOLINK, '$1') // 9. autolinks
  text = text.replace(RE_COMMENT, '') // 10. HTML: comments,
  text = text.replace(RE_ELEMENT, '') //     six elements with their content,
  text = text.replace(RE_TAG, '') //     the tags of known elements
  text = text.replace(RE_ENTITY, entity) // 11. entities, one pass
  text = text.replaceAll('`', '').replaceAll('~~', '') // 12. emphasis
  text = emphasis(text)
  return collapse(text) // 13.
}

// The block is set in emphasis as a whole.
function emphasized(glue) {
  for (const marker of ['**', '__', '*', '_']) {
    if (glue.startsWith(marker) && glue.endsWith(marker)) {
      return length(glue) > 2 * marker.length && !glue.slice(marker.length, -marker.length).includes(marker)
    }
  }
  return false
}

// A line but the first whose s3 is an underline: a setext heading.
const underlined = (block) => block.slice(1).some((line) => RE_SETEXT.test(s3(line)))

// The block is skipped. Indentation is looked at on the original
// first line, the other signs of the first line after s3.
function skipped(block) {
  const first = s3(block[0])
  const glue = trim(block.join(' '))
  return isIndented(block[0]) ||
    RE_BLOCK_HTML.test(first) ||
    RE_BLOCK_LIST.test(first) ||
    first.startsWith('|') ||
    (block.length > 1 && RE_BLOCK_TABLE.test(s3(block[1]))) ||
    block.every((line) => RE_BLOCK_DEFINITION.test(s3(line))) ||
    emphasized(glue) ||
    !RE_ANY_LETTER_OR_DIGIT.test(clean(glue))
}

// The bytes of README.md → the text: UTF-8 with U+FFFD for each maximal
// invalid sequence (WHATWG), U+FEFF at the start dropped, \r\n and \r turned
// into \n. No other line separators.
export function decodeReadme(data) {
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(data)
  return (text.startsWith('\ufeff') ? text.slice(1) : text).replace(/\r\n?/g, '\n')
}

// The text of README.md (after decodeReadme) or null → { title, description, diagnostics }.
export function readme(text) {
  if (text === null || text === undefined) {
    return { title: null, description: null, diagnostics: [warning('project.title', 'no-readme'), warning('project.description', 'no-readme')] }
  }
  const lines = text.split('\n')
  const plain = lines.map(unwrap)
  const { code, comment } = codeAndComments(lines, plain)
  const prose = (i) => !code[i] && !comment[i]

  let heading = -1
  let headingText = null
  for (let i = 0; i < lines.length; i++) { // 5. the heading
    const match = prose(i) ? RE_HEADING.exec(plain[i]) : null
    if (!match) continue
    const candidate = trim(match[1])
    headingText = RE_ONLY_HASHES.test(candidate) ? '' : trim(candidate.replace(RE_CLOSING_HASHES, ''))
    heading = i
    break
  }
  if (heading < 0) {
    return { title: null, description: null, diagnostics: [warning('project.title', 'no-heading'), warning('project.description', 'no-heading')] }
  }

  const diagnostics = []
  let title = clean(headingText) // 14. the title
  const [token, end] = firstToken(title)
  if (isEmoji(token)) title = trim(title.slice(end))
  if (title === '') {
    title = null
    diagnostics.push(warning('project.title', 'empty-heading'))
  } else if (GENERIC_TITLES.includes(asciiLower(title))) { // 15. a generic title
    title = null
    diagnostics.push(warning('project.title', 'generic-title'))
  } else if (!isLine(title)) {
    title = null
    diagnostics.push(warning('project.title', 'not-a-line'))
  }

  const blocks = [] // 16-17. the scope and its blocks
  let current = []
  for (let i = heading + 1; i < lines.length; i++) {
    if (prose(i) && RE_SCOPE_END.test(plain[i])) break
    if (!prose(i) || isEmpty(lines[i]) || isQuote(lines[i])) {
      if (current.length) blocks.push(current)
      current = []
      continue
    }
    current.push(lines[i])
  }
  if (current.length) blocks.push(current)

  let description = null // 18-19. the description
  let reason = warning('project.description', 'no-paragraph')
  for (const block of blocks) {
    if (underlined(block)) break
    if (skipped(block)) continue
    description = clean(trim(block.join(' ')))
    const n = length(description)
    if (n > DESCRIPTION_MAX) {
      reason = warning('project.description', 'too-long', `${n} characters`)
      description = null
    } else if (!isLine(description)) {
      reason = warning('project.description', 'not-a-line')
      description = null
    }
    break
  }
  if (description === null) diagnostics.push(reason)
  return { title, description, diagnostics }
}

// ---------------------------------------------------------------------------
// The channel and the snapshot
// ---------------------------------------------------------------------------

// The block and its diagnostics as a channel carries them: thumb and icon
// that the channel does not carry go, with their pairs.
export function forChannel({ core, diagnostics }, channel) {
  if (!CHANNELS.includes(channel)) throw new Error(`unknown channel ${channel}`)
  const absent = Object.keys(CARRIERS).filter((field) => !CARRIERS[field].includes(channel))
  return {
    core: Object.fromEntries(Object.entries(core).filter(([key]) => !absent.includes(key))),
    diagnostics: diagnostics.filter((item) => !absent.includes(item.field)),
  }
}

// A snapshot → { core, diagnostics }, as the channel carries them.
//   snapshot: { repo, release, readme: Buffer | null, icon: Buffer | null }
//   repo — the answer of GET /repos/{owner}/{repo}; release — null when there
//   is no version, else tag_name, sha, published_at and name, the last two
//   null for a tag without a GitHub release.
// The picture (thumb) is not implemented: only channels that do not
// carry it are accepted.
export function coreOf(snapshot, { channel = 'install' } = {}) {
  if (!CHANNELS.includes(channel)) throw new Error(`unknown channel ${channel}`)
  if (CARRIERS.thumb.includes(channel)) throw new Error(`the channel ${channel} carries thumb, which this implementation does not read`)
  const repo = snapshot.repo
  const found = []
  const release = releaseFields(repo.full_name, snapshot.release ?? null)
  found.push(...release.diagnostics)
  const described = describe(repo.description)
  found.push(...described.diagnostics)
  const site = homepage(repo.homepage)
  found.push(...site.diagnostics)
  const axis = axes(repo.topics ?? [], Boolean(repo.is_template))
  found.push(...axis.diagnostics)
  const read = readme(snapshot.readme === null || snapshot.readme === undefined ? null : decodeReadme(snapshot.readme))
  found.push(...read.diagnostics)
  const pictured = icon(snapshot.icon ?? null)
  found.push(...pictured.diagnostics)

  const fork = Boolean(repo.fork)
  const core = {
    repository_id: repo.id,
    repository: repo.full_name,
    tag: release.tag,
    sha: release.sha,
    published_at: release.published_at,
    slogan: release.slogan,
    links: release.links,
    project: {
      title: read.title,
      about: described.about,
      description: read.description,
      emoji: described.emoji,
      url: site.url,
      kind: axis.kind,
      theme: axis.theme,
      family: axis.family,
      status: axis.status,
      archived: Boolean(repo.archived),
      fork,
      upstream: fork && repo.parent ? repo.parent.full_name : null,
      license: licenseId(repo.license),
    },
    icon: pictured.icon,
  }
  Object.assign(core.project, cardFields(core.project, repo.topics, snapshot.guideFile, snapshot.previewGuide, found))
  return forChannel({ core, diagnostics: ordered(found) }, channel)
}

// JSON as the reference blocks are written: two spaces, the keys in the order
// of the specification, characters outside ASCII as \uXXXX, a final newline.
export function dump(value) {
  return JSON.stringify(value, null, 2).replace(/[\u0080-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`) + '\n'
}
