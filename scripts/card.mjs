// The card of a project as the three commands read it: the snapshot of
// the core of a record from the API (the repository, the release of the tag,
// README.md and docs/public/icon.svg at a ref), the fact of the channel the
// declared kind is compared with, the inputs version-command and notice, and
// the words the commands print about the pairs of the diagnostics.

import { RefusedError } from './artifacts.mjs'
import { isLine, length } from './core.mjs'
import { encodePath } from './github.mjs'

export const README = 'README.md'
export const ICON = 'docs/public/icon.svg'
// GitHub keeps at most 20 topics on a repository
export const TOPICS_MAX = 20
export const NOTICE_MAX = 200
export const VERSION_COMMAND_MAX = 128
const VERSION_COMMAND = /^[A-Za-z0-9._+-]+( [A-Za-z0-9._+=:/@-]+)*$/

const refuse = (message) => {
  throw new RefusedError(message)
}

// sourceFile reads a file of a repository at a ref through the contents API:
// its bytes, or null when there is none. A file above the 1 MB the API
// returns whole is given as that many zero bytes: no README or icon of the
// rules is that large, and the rules refuse it by its size or its text.
export async function sourceFile(rest, repository, path, ref) {
  const res = await rest('GET', `/repos/${encodePath(repository)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
  if (!res || Array.isArray(res) || res.type !== 'file') return null
  if (res.encoding !== 'base64') return Buffer.alloc(Number(res.size) || 0)
  return Buffer.from(res.content, 'base64')
}

// tagCommit is the commit a tag points at, an annotated tag dereferenced:
// the commits API resolves a ref to its commit.
export async function tagCommit(rest, repository, tag) {
  const c = await rest('GET', `/repos/${encodePath(repository)}/commits/${encodePath(tag)}`)
  if (!c || !/^[0-9a-f]{40}$/.test(c.sha || '')) refuse(`${repository}: the commit of ${tag} not found`)
  return c.sha
}

// releaseOfTag is what the core reads of a release: { tag_name, sha,
// published_at, name }.
export const releaseOfTag = (release, sha) => ({ tag_name: release.tag_name, sha, published_at: release.published_at ?? null, name: release.name ?? null })

// snapshotAt reads the snapshot of one record from the API: the repository
// answer given, the release of the tag with its commit, README.md and the
// icon at the tag.
export async function snapshotAt(rest, { repo, release, sha }) {
  const ref = release.tag_name
  return {
    repo,
    release: releaseOfTag(release, sha),
    readme: await sourceFile(rest, repo.full_name, README, ref),
    icon: await sourceFile(rest, repo.full_name, ICON, ref),
  }
}

// serviceOf is the fact of the channel: whether the GoReleaser configuration
// has a service block in brews, the one GoReleaser writes into the Formula
// of the tap as service do.
export function serviceOf(cfg) {
  const brews = Array.isArray(cfg?.brews) ? cfg.brews : []
  return brews.some((b) => b && typeof b === 'object' && typeof b.service === 'string' && b.service.trim() !== '')
}

// kindAgainstFact compares the declared kind with the fact of the channel:
// null when they agree or nothing is declared, else one line.
export function kindAgainstFact(kind, service) {
  if (kind === null || kind === undefined) return null
  if (kind === 'service' && !service) return 'the repository declares kind--service, but the GoReleaser configuration has no service block in brews'
  if (kind !== 'service' && service) return `the GoReleaser configuration has a service block in brews, but the repository declares kind--${kind}; declare kind--service`
  return null
}

// versionCommandProblem tells why the input version-command is not one a
// record takes: null when it is.
export function versionCommandProblem(command, binaries) {
  if (length(command) > VERSION_COMMAND_MAX) return `version-command is longer than ${VERSION_COMMAND_MAX} characters`
  if (!VERSION_COMMAND.test(command)) return `version-command ${JSON.stringify(command)} is not one of the binaries with plain arguments, separated by single spaces`
  const [bin] = command.split(' ')
  if (!binaries.includes(bin)) return `version-command ${JSON.stringify(command)} runs ${bin}, which is not one of the binaries: ${binaries.join(', ')}`
  return null
}

// noticeProblem tells why the input notice is not one a record takes.
export function noticeProblem(notice) {
  if (!isLine(notice)) return 'notice is not one line: no white space at its edges, no two spaces in a row, no tab or line break'
  if (length(notice) > NOTICE_MAX) return `notice is longer than ${NOTICE_MAX} characters`
  return null
}

// versionIn tells whether an output holds the version, not as a part of a
// longer one: 1.2.3 is in "v1.2.3 (abc)", not in "1.2.30".
export function versionIn(output, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^0-9A-Za-z.])v?${escaped}($|[^0-9A-Za-z.]|\\.($|[^0-9]))`, 'm').test(output)
}

// occupancy is the line about topics check prints before a refusal for
// them: how many of the 20 places are taken, and how many are missing.
export function occupancy(topics, needed = 0) {
  const taken = (topics ?? []).length
  const free = TOPICS_MAX - taken
  const short = Math.max(0, needed - free)
  return `topics: ${taken} of ${TOPICS_MAX} places taken${needed ? `, ${needed} needed${short ? `, ${short} missing: remove ${short} topic(s) first` : ''}` : ''}`
}

const HINTS = {
  'project.kind no-declaration': 'add one topic kind--<kind> to the repository',
  'project.theme no-declaration': 'add one topic theme--<theme> to the repository',
  'project.kind multiple-values': 'keep one kind--… topic',
  'project.theme multiple-values': 'keep one theme--… topic',
  'project.family multiple-values': 'keep one family--… topic',
  'project.status multiple-values': 'keep one status--… topic',
  'project.kind empty-value': 'give the topic kind-- a value, such as kind--cli',
  'project.theme empty-value': 'give the topic theme-- a value',
  'project.family empty-value': 'give the topic family-- a value',
  'project.status empty-value': 'give the topic status-- a value, or remove it: no status is active',
  'project.kind invalid-value': 'write the value in lower case letters and digits with single dashes',
  'project.theme invalid-value': 'write the value in lower case letters and digits with single dashes',
  'project.family invalid-value': 'write the value in lower case letters and digits with single dashes',
  'project.status invalid-value': 'write the value in lower case letters and digits with single dashes',
  'project.status archived-is-a-flag': 'remove status--archived and archive the repository instead',
  'project.emoji no-emoji': 'start the description of the repository with an emoji and a space',
  'project.about no-description': 'give the repository a description',
  'project.url invalid-homepage': 'set the homepage of the repository to an https URL',
  'project.title no-readme': 'add README.md with a heading # Title',
  'project.title no-heading': 'start README.md with a heading # Title',
  'project.title generic-title': 'name the project in the heading of README.md',
  'project.description no-paragraph': 'put one paragraph under the heading of README.md',
  'project.description too-long': 'keep the first paragraph of README.md within 400 characters',
  'icon no-file': 'add docs/public/icon.svg',
  'slogan no-slogan': 'name the release "<tag> — <slogan>"',
  'published_at no-release': 'publish a GitHub release of the tag',
}

// say is the line of one pair of the diagnostics.
export function say(d) {
  const klass = d.class === 'form-error' ? 'form error' : 'warning'
  const detail = d.detail === undefined ? '' : ` (${d.detail})`
  const hint = HINTS[`${d.field} ${d.code}`]
  return `${d.field}: ${klass}, ${d.code}${detail}${hint ? `: ${hint}` : ''}`
}

// isTopicsError tells whether a pair comes from the topics of the repository.
export const isTopicsError = (d) => d.class === 'form-error' && ['project.kind', 'project.theme', 'project.family', 'project.series', 'project.status'].includes(d.field)
