// link: the link other channels of the same release put into their records
// about this installer, #InstallRef of the contract (schema/hugs/): the
// showcase this channel publishes into, the name of the installer there,
// the tag, and the facts of the channel. The publisher's workflow runs it
// before the publications of every channel and passes the links to them.
// A link holds facts, never addresses or commands: Hugs makes those from
// the showcase's own configuration.
//
// One link: { type: "install", showcase, name, tag, since, platforms }.
//   showcase   the input catalog-repository, owner/name
//   name       the name of the installer in that showcase
//   tag        the released tag
//   since      the input since only, else null: the helper reads no showcase
//   platforms  the model of the GoReleaser configuration at the tag
//
// No link is no output: a private repository, a tag that is no stable
// vX.Y.Z, a release that is missing, a draft or a prerelease, no stable
// release at all for an empty tag. Those are what publish would not publish
// either.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { UsageError } from './artifacts.mjs'
import { makeModel, parseConfig } from './config.mjs'
import { ensureCue } from '@octolab/hugs/cue'
import { client, encodePath } from './github.mjs'
import { checkName, defaultName, NAME, REPOSITORY } from './installer.mjs'
import { latestRelease, sourceConfig } from './publish.mjs'
import { nameOf, parseVersion, recordPath, ROOT, TYPE } from './record.mjs'
import { REF, vet } from './schema.mjs'

// refOf is the link of a name in a showcase, with the facts of the channel,
// in the order of #InstallRef.
export const refOf = ({ showcase, name, tag, since, platforms }) => ({ type: TYPE, showcase, name, tag: tag ?? null, since: since || null, platforms: [...new Set(platforms)].sort() })

// checkShowcase checks the input catalog-repository: the showcase, owner/name.
export function checkShowcase(showcase) {
  if (!showcase) throw new UsageError('catalog-repository is required: the showcase repository the installer is published to, owner/name')
  if (!REPOSITORY.test(showcase)) throw new UsageError(`catalog-repository ${showcase} is not owner/name`)
  return showcase
}

// link returns { link, why }: the link of the publisher's tag, or null
// and why there is none. opts: catalog (the showcase), repository, tag
// (empty: the latest stable release), name, since, config, ids,
// githubToken; deps: sourceClient, cue.
export async function link(opts, deps = {}) {
  const showcase = checkShowcase(opts.catalog)
  const repository = opts.repository
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`repository: ${repository || 'unknown'} is not owner/name`)
  if (opts.since && !parseVersion(opts.since)) throw new UsageError(`since ${opts.since}: release tags look like vX.Y.Z`)
  const name = checkName(opts.name || defaultName(repository.split('/')[1]))
  const src = deps.sourceClient || client(opts.githubToken)
  let tag = opts.tag
  if (!tag) {
    tag = await latestRelease(src.rest, repository)
    if (!tag) return { link: null, why: `${repository} has no stable vX.Y.Z release` }
  }
  if (!parseVersion(tag)) return { link: null, why: `${tag} is no stable vX.Y.Z: the catalog installs stable releases only` }
  const repo = await src.rest('GET', `/repos/${encodePath(repository)}`)
  if (!repo) return { link: null, why: `${repository} could not be read` }
  if (repo.private) return { link: null, why: `${repository} is private: nothing private goes into the links of the hubs` }
  const release = await src.rest('GET', `/repos/${encodePath(repository)}/releases/tags/${encodePath(tag)}`)
  if (!release || release.draft) return { link: null, why: `${repository} has no published release ${tag}` }
  if (release.prerelease) return { link: null, why: `${repository} ${tag} is a prerelease on GitHub: the catalog installs stable releases only` }
  if (opts.since && compare(opts.since, tag) > 0) throw new UsageError(`since ${opts.since} is later than ${tag}`)
  const source = await sourceConfig(src.rest, repository, tag, opts.config)
  const cue = deps.cue || (() => ensureCue())
  const data = parseConfig(await cue(), source.text, source.file)
  const model = await makeModel({ config: { data, file: source.file }, tag }, { ids: opts.ids, cue })
  const ref = refOf({ showcase, name, tag, since: opts.since, platforms: model.platforms.map((p) => p.platform) })
  // what this channel tells its neighbours passes the contract, or nothing
  // is told
  const refused = vet(await cue(), Buffer.from(JSON.stringify(ref)), REF)
  if (refused.length) throw new Error(`the link of ${name} does not pass ${REF} of schema/hugs: ${refused.join(' ')}`)
  return { link: ref, why: null }
}

function compare(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  return 0
}

// hubLinks reads the records of a showcase at root,
// catalog/<name>/index.json, and returns { links, skipped, notices }: links
// { "<repository_id>": #InstallRef of the record's tag, its since and
// platforms }, in the order of the ids; showcase is the repository of the
// showcase, owner/name, which a link names; skipped, lines that
// name a record it could not read; notices, the lines that name the other
// names of a repository with several. Every installer of a catalog installs
// public releases, so no record is private. A repository with several names
// in the hub gives the link of its main one, the rule of every hub: the
// name that equals the repository's name (case aside), else the one whose
// record has the newest tag, a tie by the order of the names.
export function hubLinks(root, showcase) {
  checkShowcase(showcase)
  const dir = join(root, ROOT)
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new UsageError(`${dir}: no directory catalog/; --hub takes the root of a working copy of the hub`)
  const byId = new Map()
  const skipped = []
  for (const entry of readdirSync(dir).sort()) {
    const file = join(root, recordPath(entry))
    let record
    try {
      record = JSON.parse(readFileSync(file, 'utf8'))
    } catch (err) {
      skipped.push(`${file}: ${err.code === 'ENOENT' ? 'no record' : err.message}`)
      continue
    }
    const name = nameOf(record)
    const id = record.repository_id
    if (name !== entry || !NAME.test(entry) || entry.length > 64 || !Number.isSafeInteger(id) || id <= 0 || !REPOSITORY.test(record.repository || '') || !parseVersion(record.tag) || !parseVersion(record.since) || !Array.isArray(record.platforms)) {
      skipped.push(`${file}: not a record of ${entry}`)
      continue
    }
    const l = refOf({ showcase, name, tag: record.tag, since: record.since, platforms: record.platforms })
    if (!byId.has(id)) byId.set(id, [])
    byId.get(id).push({ name, tag: record.tag, repository: record.repository, link: l })
  }
  const links = {}
  const notices = []
  for (const id of [...byId.keys()].sort((a, b) => a - b)) {
    const all = byId.get(id)
    const main = mainOf(all)
    links[String(id)] = main.link
    const others = all.filter((e) => e !== main).map((e) => e.name)
    if (others.length) notices.push(`${main.repository} (repository ${id}) has ${all.length} names in the hub: the link is of ${main.name}, the main one; not of ${others.join(', ')}`)
  }
  return { links, skipped, notices }
}

// mainOf picks the main entity of a repository with several: the name that
// equals the repository's name (case aside), else the newest tag, a tie by
// the order of the names. entries: { name, tag, repository }.
export function mainOf(entries) {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const own = sorted.find((e) => e.name.toLowerCase() === String(e.repository).split('/')[1]?.toLowerCase())
  if (own) return own
  return sorted.reduce((best, e) => (compare(e.tag, best.tag) > 0 ? e : best))
}
