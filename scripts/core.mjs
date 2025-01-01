// Hugs owns the project fields. Install adds the release, SVG and diagnostic order.
import { axes, decodeReadme, describe, DICTIONARIES, homepage, isLine, length, licenseId, readme, trim, warning } from '@octolab/hugs'
export {
  AXIS_VALUE, DICTIONARIES, FAMILIES, KINDS, STATUSES, THEMES, asciiLower, axes, clean, codePoints,
  collapse, decodeReadme, describe, formError, homepage, isEmoji, isLetterOrDigit, isLine, isUrl,
  isWhiteSpace, length, licenseId, readme, trim, warning,
} from '@octolab/hugs'
import { cardFields } from './project.mjs'
import { icon } from './svg.mjs'

export { icon }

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
