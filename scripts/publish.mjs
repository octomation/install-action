// Publishes the installer of a release into a catalog: the action's own
// directory catalog/<name>/, which holds the card index.json of contract 1
// (#InstallRecord of schema/hugs/), the installer install.sh and the icon
// icon.svg when the record names it, written in one GitHub-signed commit on
// main of the catalog repository the caller names; anything else found
// there is deleted in the same commit. The same commit writes the history
// of the name, history/<name>/: the file of the version and the installers
// of earlier layouts (scripts/history.mjs). The action writes nowhere else,
// and reads in the catalog nothing but hugs.json, ownership.yml, those two
// directories, the ref of main and the organization variables. The
// showcase's hugs.json must be of the type install and accept this contract
// (showcaseProblem), and the catalog must admit the repository that runs the
// release, by its organization variable PUB_INSTALL (scripts/gate.mjs). An
// installer name belongs to one repository, the one its line of
// ownership.yml gives (scripts/ownership.mjs): the first publication claims
// a free name in the same commit as its record, a name of another
// repository is refused, and a record or a file of the history of the name
// that is another repository's is never replaced. Besides its two
// directories, ownership.yml is the one file it writes. The record is checked against the
// contract before anything is written. No clone, no branch. See README.md
// for the contract.
//
// The core of the record is coreOf of the snapshot the API gives
// (scripts/core.mjs). A form error of the card writes null and a warning, a kind
// declared against the fact of the channel the declared value and a warning:
// publish fails only on the identity, the admission, the model against the
// published release, the artifact and the record by the schema.
//
// The model is the one of .goreleaser.yml at the tag and the defaults of
// GoReleaser: every archive of it must be an asset of the release with
// the sum the release's checksums file gives (scripts/published.mjs).

import { additions, remoteGuide } from './project.mjs'
import { assetsOf, layoutOf, RefusedError, UsageError } from './artifacts.mjs'
import { checkDirectory } from './check.mjs'
import { kindAgainstFact, noticeProblem, say, serviceOf, snapshotAt, tagCommit, versionCommandProblem } from './card.mjs'
import { CONFIG_NAMES, makeModel, parseConfig } from './config.mjs'
import { coreOf } from './core.mjs'
import { HISTORY, historyDir, inspectHistory, neighborsOf, notesOf, planHistory } from './history.mjs'
import { verifyPublished } from './published.mjs'
import { ensureCue } from './cue.mjs'
import { CONTRACT, NEIGHBOR, RECORD, VERSION, vet } from './schema.mjs'
import { annotation, TITLE } from './attention.mjs'
import { admitted, VARIABLE } from './gate.mjs'
import { FILE as OWNERSHIP, ownershipFor } from './ownership.mjs'
import { client, encodePath } from './github.mjs'
import { checkName, defaultName, render, REPOSITORY } from './installer.mjs'
import {
  canonical,
  commands,
  compareVersions,
  FILES,
  ICON_FILE,
  installRecord,
  pairProblems,
  resolverOf,
  parseVersion,
  RECORD_FILE,
  recordDir,
  SCRIPT_FILE,
  scriptPath,
  toSecond,
  TYPE,
  versionOf,
} from './record.mjs'

export { compareVersions, parseVersion }

export const ATTEMPTS = 5

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const refuse = (message) => {
  throw new RefusedError(message)
}
export const backoff = (attempt) => 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500)

export const isStale = (err) =>
  (err.graphql || []).some((e) => e.type === 'STALE_DATA' || /expected branch to point to/i.test(e.message || ''))

export const CREATE_COMMIT = `
mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) {
    commit { oid url }
  }
}`

// diff is a line diff of two small texts, for the log.
export function diff(before, after) {
  const a = before ? before.split('\n') : []
  const b = after.split('\n')
  if (a.length * b.length > 4e6) return [...a.map((l) => `- ${l}`), ...b.map((l) => `+ ${l}`)].join('\n')
  const n = a.length
  const m = b.length
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push(`  ${a[i]}`)
      i++
      j++
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) out.push(`+ ${b[j++]}`)
    else out.push(`- ${a[i++]}`)
  }
  return out.join('\n')
}

// --- the source: the caller's release ----------------------------------------------

// sourceRelease reads the published release of the tag.
export async function sourceRelease(rest, repository, tag) {
  const release = await rest('GET', `/repos/${encodePath(repository)}/releases/tags/${encodePath(tag)}`)
  if (!release) refuse(`${repository}: no published release ${tag}; run the installer job after GoReleaser has published it`)
  if (release.draft) refuse(`${repository} ${tag}: the release is a draft; publish it first`)
  return release
}

// sourceConfig reads the GoReleaser configuration of the repository at the
// tag: the given path, else the first of the names GoReleaser looks for.
export async function sourceConfig(rest, repository, tag, path) {
  for (const name of path ? [path] : CONFIG_NAMES) {
    const res = await rest('GET', `/repos/${encodePath(repository)}/contents/${encodePath(name)}?ref=${encodeURIComponent(tag)}`)
    if (!res) continue
    if (Array.isArray(res) || res.type !== 'file') refuse(`${repository} ${tag}: ${name} is not a file`)
    if (res.encoding !== 'base64') refuse(`${repository} ${tag}: ${name} is too large to read through the API`)
    return { text: Buffer.from(res.content, 'base64').toString('utf8'), file: name }
  }
  refuse(
    path
      ? `${repository} ${tag}: no ${path}; set the input config to the path of the GoReleaser configuration`
      : `${repository} ${tag}: no GoReleaser configuration (${CONFIG_NAMES.join(', ')}); set the input config to its path`,
  )
}

// --- the catalog: the action's own directory -----------------------------------------

export async function headOf(rest, catalog) {
  const ref = await rest('GET', `/repos/${encodePath(catalog)}/git/ref/heads/main`)
  if (!ref) refuse(`${catalog}: no main branch, or the token can't read it`)
  return ref.object.sha
}

// fileAt reads a file of the catalog at a commit: its bytes, or null when it
// is no file the contents API returns whole (above 1 MB, a link): neither
// is a file this action wrote.
async function fileAt(rest, catalog, path, ref) {
  const res = await rest('GET', `/repos/${encodePath(catalog)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
  if (!res || Array.isArray(res) || res.type !== 'file' || res.encoding !== 'base64') return null
  return Buffer.from(res.content, 'base64')
}

// readDirectory lists catalog/<name>/ at a commit, its subdirectories too,
// and reads the files the contract names: a map of every file by its path
// inside the directory to its bytes (null for a file it does not read). An
// empty map when there is no directory. dir and read (which files to read,
// every one by default) list another directory: history/<name>/.
export async function readDirectory(rest, catalog, name, ref, { dir = recordDir(name), read = FILES } = {}) {
  const files = new Map()
  const walk = async (path, depth) => {
    const res = await rest('GET', `/repos/${encodePath(catalog)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
    if (res === null) return
    if (!Array.isArray(res)) refuse(`${catalog}: ${path} is not a directory; a maintainer has to look at it`)
    for (const e of res) {
      if (typeof e?.path !== 'string' || !e.path.startsWith(`${dir}/`)) refuse(`${catalog}: GitHub listed ${JSON.stringify(e?.path)} in ${path}`)
      if (e.type === 'dir') {
        if (depth >= 8) refuse(`${catalog}: ${e.path} is nested too deep; a maintainer has to look at it`)
        await walk(e.path, depth + 1)
      } else {
        files.set(e.path.slice(dir.length + 1), null)
      }
    }
  }
  await walk(dir, 0)
  for (const f of read === 'all' ? [...files.keys()] : read) if (files.has(f)) files.set(f, await fileAt(rest, catalog, `${dir}/${f}`, ref))
  return files
}

// SHOWCASE is the configuration of a showcase, at the root of its
// repository: its type, its site and the number of the contract it accepts.
export const SHOWCASE = 'hugs.json'

// showcaseProblem tells why a showcase does not take what this action
// writes, from the bytes of its hugs.json (null: no such file): one line
// with the fix, or null. The type must be this action's; the showcase
// must accept the contract of this action's copy of the package or a
// newer one.
export function showcaseProblem(catalog, bytes, contract = CONTRACT) {
  const where = `${catalog}/${SHOWCASE}`
  if (!bytes) return `${catalog} has no ${SHOWCASE}: it is not a showcase of the Hugs contract yet; its owner adds ${SHOWCASE} with the type ${TYPE} and the contract it accepts, then the job runs again`
  let config
  try {
    config = JSON.parse(bytes.toString('utf8'))
  } catch (err) {
    return `${where}: not JSON (${err.message})`
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) return `${where}: not a JSON object`
  if (config.type !== TYPE) return `${where}: the showcase is of the type ${JSON.stringify(config.type ?? null)}, and install-action publishes to a showcase of the type ${TYPE}; check catalog-repository`
  if (!Number.isSafeInteger(config.schema) || config.schema < 1) return `${where}: schema ${JSON.stringify(config.schema ?? null)} is not the number of a contract`
  if (config.schema < contract) return `${where}: the showcase accepts contract ${config.schema}, and this action writes contract ${contract}: the showcase moves to a version of Hugs that accepts contract ${contract} first, then the job runs again`
  return null
}

// readable reads what a decision needs of a record: its repository_id,
// tag, since, layout and written_by; null when it is not JSON or has no
// repository id or stable tag.
function readable(bytes) {
  if (!bytes) return null
  try {
    const r = JSON.parse(bytes.toString('utf8'))
    if (!r || typeof r !== 'object' || Array.isArray(r)) return null
    return Number.isSafeInteger(r.repository_id) && parseVersion(r.tag) ? r : null
  } catch {
    return null
  }
}

// changesOf compares the files of a publication with the directory at head:
// the files to write, whose bytes differ, and every other file to delete.
function changesOf(files, current) {
  const additions = [...files].filter(([f, bytes]) => !current.get(f)?.equals(bytes)).map(([f]) => f)
  const deletions = [...current.keys()].filter((f) => !files.has(f)).sort()
  return { additions, deletions }
}

// --- since: how far back the installer goes -------------------------------------------

// releasesOf lists the stable releases of the source repository, every
// page: published, neither a draft nor a prerelease, a tag vX.Y.Z.
async function releasesOf(rest, repository) {
  const all = []
  for (let page = 1; page <= 50; page++) {
    const res = await rest('GET', `/repos/${encodePath(repository)}/releases?per_page=100&page=${page}`)
    if (!Array.isArray(res)) refuse(`${repository}: the releases are not readable with the github-token`)
    all.push(...res)
    if (res.length < 100) break
  }
  return all.filter((r) => !r.draft && !r.prerelease && parseVersion(r.tag_name))
}

// latestRelease is the tag of the newest stable release of a repository,
// the tag of a run with an empty input tag; null when it has none. A tag
// without its release is not one: the installer needs the release.
export async function latestRelease(rest, repository) {
  const tags = (await releasesOf(rest, repository)).map((r) => r.tag_name)
  return tags.sort(compareVersions).at(-1) ?? null
}

// checkClaim refuses a since the project claims, before anything is read in
// the catalog: it must be a stable release of the repository, and every
// stable release from it to the tag must have every file the installer of
// the tag would ask for.
async function checkClaim({ claim, tag, caller, model, releases }) {
  const stable = await releases()
  if (!stable.some((r) => r.tag_name === claim)) refuse(`since ${claim}: ${caller} has no published stable release ${claim}`)
  const range = stable.filter((r) => compareVersions(claim, r.tag_name) <= 0 && compareVersions(r.tag_name, tag) < 0)
  for (const r of range.sort((a, b) => compareVersions(a.tag_name, b.tag_name))) {
    const names = new Set((r.assets || []).map((a) => a.name))
    const missing = assetsOf({ ...model, tag: r.tag_name, version: r.tag_name.slice(1) }).filter((n) => !names.has(n))
    if (missing.length) {
      refuse(`since ${claim}: ${caller} ${r.tag_name} has no ${missing.join(', ')}, which the installer of ${tag} would ask for; set since to a release after ${r.tag_name}`)
    }
  }
}

// sinceOf decides the since of a publication: { since, warning }. kept is
// the record it replaces when that counts, whole and of this repository;
// prior is the readable record of this repository in the directory, whole
// or not; claim the project's word, already checked by checkClaim.
async function sinceOf({ claim, tag, layout, kept, prior, releases, dir }) {
  if (claim) {
    if (kept && kept.tag !== tag && kept.layout !== layout && compareVersions(kept.tag, claim) >= 0) {
      refuse(`since ${claim}: the installer of ${kept.tag} in ${dir} is of another layout than ${tag}, and ${kept.tag} is not older than ${claim}; set since to a release after ${kept.tag}`)
    }
    return { since: claim }
  }
  if (kept && kept.layout === layout) {
    if (kept.tag === tag) return { since: kept.since }
    const between = (await releases()).filter((r) => compareVersions(kept.tag, r.tag_name) < 0 && compareVersions(r.tag_name, tag) < 0).map((r) => r.tag_name)
    if (!between.length) return { since: kept.since }
    const unseen = between.sort(compareVersions).join(', ')
    return {
      since: tag,
      warning: `${tag} installs from ${tag}, no longer from ${kept.since}: the catalog never saw ${unseen}, released after ${kept.tag}; set the input since to ${kept.since} if they keep the layout of ${tag}`,
    }
  }
  const before = kept || prior
  if (!before || !parseVersion(before.since) || compareVersions(before.since, tag) >= 0) return { since: tag }
  const why = kept ? `${tag} is of another layout than ${kept.tag}` : `the pair in ${dir} was not whole`
  return { since: tag, warning: `${tag} installs from ${tag}, no longer from ${before.since}: ${why}; set the input since to the oldest release of the layout of ${tag} that you vouch for` }
}

// recordOf builds the record of a publication and checks it against the
// schema: its bytes. A record the schema refuses is a bug of the action or
// a value it should have refused earlier: nothing is written.
async function recordOf(fields, cue) {
  const record = installRecord(fields)
  const bytes = Buffer.from(canonical(record))
  const problems = vet(await cue(), bytes, RECORD)
  if (problems.length) refuse(`the record of ${fields.name} does not pass ${RECORD} of schema/hugs:\n${problems.join('\n')}`)
  return bytes
}

// --- the release and its repository ------------------------------------------------

// sourceCommit is the released commit, the sha of the record and the Source
// trailer: the commit the tag points at on GitHub, an annotated tag
// dereferenced.
const sourceCommit = (rest, repository, tag) => tagCommit(rest, repository, tag)

// load builds the release model and the script of a publication; publish and
// the dry run share it. opts: as publish.
export async function load(opts, deps = {}) {
  const src = deps.sourceClient || client(opts.githubToken)
  const caller = opts.callerRepository
  const tag = opts.tag
  const release = await src.rest('GET', `/repos/${encodePath(caller)}/releases/tags/${encodePath(tag)}`)
  // a draft or a prerelease is no release the catalog installs: nothing to
  // publish, and no failure. GitHub answers a draft's tag with 404; the
  // list of releases shows drafts to a token that may push
  const draft = `${caller} ${tag}: the release is a draft: the installer installs published stable releases only`
  if (!release) {
    const listed = await src.rest('GET', `/repos/${encodePath(caller)}/releases?per_page=100`)
    if (Array.isArray(listed) && listed.some((r) => r.draft && r.tag_name === tag)) return { skip: draft }
    refuse(`${caller}: no published release ${tag}; run the installer job after GoReleaser has published it`)
  }
  if (release.draft) return { skip: draft }
  if (release.prerelease) return { skip: `${caller} ${tag} is a prerelease on GitHub: the installer installs stable releases only` }
  const source = await sourceConfig(src.rest, caller, tag, opts.config)
  const cue = deps.cue || (() => ensureCue())
  const cfg = parseConfig(await cue(), source.text, source.file)
  const model = await makeModel({ config: { data: cfg, file: source.file }, tag }, { ids: opts.ids, cue })
  // the model against what the release published: every archive an asset,
  // with the sum of the release's checksums file
  await verifyPublished({ src, repository: caller, release, model })
  return { model, release, config: cfg }
}

// sourceRepository reads the caller's repository: its id for the gate, the
// owner of the name and the record, the rest for the core. The id the workflow
// runs in, when known, must be the same: a token of another repository
// would publish under the wrong id.
export async function sourceRepository(rest, caller, repositoryId) {
  const repo = await rest('GET', `/repos/${encodePath(caller)}`)
  if (!repo) refuse(`${caller}: the repository is not readable with the github-token`)
  if (!Number.isSafeInteger(repo.id) || repo.id <= 0) refuse(`${caller}: GitHub reports no repository id`)
  if (repositoryId && Number(repositoryId) !== repo.id) refuse(`${caller} has id ${repo.id}, but the workflow runs in repository ${repositoryId}`)
  return repo
}

// checkedVersionCommand is the version_command of the record: the input
// when it is one a record takes (one of the binaries and plain arguments),
// else null with a warning (publish fails on the artifact and the
// identity only). publish runs no binary of the release: the
// command is run only by a local check on a snapshot dist, so the record
// takes it as the check left it.
export function checkedVersionCommand({ command, binaries, warn, log = () => {} }) {
  if (!command) return null
  const why = versionCommandProblem(command, binaries)
  if (why) {
    warn(`${why}; the record goes without a version command`)
    return null
  }
  log(`version-command ${JSON.stringify(command)}: taken as given; publish runs no binary of the release, the local check runs it on a snapshot`)
  return command
}

// --- publish ------------------------------------------------------------------------

// publish runs one publication. opts: tag (empty: the latest stable
// release of the caller), callerRepository,
// repositoryId, catalog, name, since, versionCommand, notice,
// config, ids, links, githubToken, token, dryRun, writtenBy. deps replace the API
// clients, cue, the clock (now),
// logging and waiting in tests.
//
// A tag older than the record's writes the file of its version in the
// history, and the installer of its layout when no saved one installs it;
// the record, the current installer and the icon stay.
export async function publish(opts, deps = {}) {
  const log = deps.log || console.log
  // a warning asks the owner or a maintainer to do something, a notice
  // only informs (scripts/attention.mjs)
  const notice = deps.notice || ((m) => log(annotation('notice', m)))
  const warn = deps.warn || ((m, o = {}) => log(annotation('warning', m, o.title || TITLE)))
  const wait = deps.wait || sleep
  const cue = deps.cue || (() => ensureCue())
  const catalog = opts.catalog
  const caller = opts.callerRepository
  let tag = opts.tag
  const claim = opts.since || ''
  const writtenBy = opts.writtenBy || 'octomation/install-action'
  if (!REPOSITORY.test(caller || '')) throw new UsageError(`the caller repository ${caller} is not owner/name`)
  if (!catalog) throw new UsageError('catalog-repository is required: the catalog the installer is published to, owner/name')
  if (!REPOSITORY.test(catalog)) throw new UsageError(`catalog-repository ${catalog} is not owner/name`)
  const name = checkName(opts.name || defaultName(caller.split('/')[1]))
  const dir = recordDir(name)
  const src = deps.sourceClient || client(opts.githubToken)
  if (!tag) {
    tag = await latestRelease(src.rest, caller)
    if (!tag) refuse(`${caller} has no stable vX.Y.Z release to publish`)
    log(`tag: empty input, the latest stable release of ${caller} is ${tag}`)
  }
  const base = { name, 'script-path': scriptPath(name), version: tag }
  const done = (decision, fields) => {
    log(`decision: ${decision}${opts.dryRun ? ' (dry run, nothing written)' : ''}`)
    return { ...base, decision, changed: false, 'catalog-commit': '', ...fields }
  }

  if (/^v\d+\.\d+\.\d+-/.test(tag || '')) {
    notice(`${tag} is a prerelease: the installer installs stable releases only, nothing to publish`)
    return done('skip')
  }
  if (!parseVersion(tag)) throw new UsageError(`tag ${tag}: release tags look like vX.Y.Z`)
  if (claim && !parseVersion(claim)) throw new UsageError(`since ${claim}: release tags look like vX.Y.Z`)
  if (claim && compareVersions(claim, tag) > 0) throw new UsageError(`since ${claim} is later than ${tag}: an installer installs from a release up to its own`)

  const cat = deps.catalogClient || client(opts.token)
  const loaded = await load({ ...opts, tag }, { ...deps, sourceClient: src })
  if (loaded.skip) {
    notice(loaded.skip)
    return done('skip')
  }
  const { model, release, config: cfg } = loaded
  if (!release.published_at) refuse(`${caller} ${tag}: the release has no publication time`)
  const repo = await sourceRepository(src.rest, caller, opts.repositoryId)
  const layout = layoutOf(model)
  let stable = null
  const releases = async () => (stable ??= await releasesOf(src.rest, caller))
  if (claim) await checkClaim({ claim, tag, caller, model, releases })

  log(`${caller} ${tag} → ${catalog} ${dir}: ${model.platforms.length} platform(s), ${model.platforms.map((p) => p.platform).join(' ')}`)
  const summary = { platforms: model.platforms.map((p) => p.platform).join(' '), project: model.project }
  const sha = await sourceCommit(src.rest, caller, tag)
  const snapshot = await snapshotAt(src.rest, { repo, release, sha })
  const { core, diagnostics } = coreOf(snapshot, { channel: 'install' })
  Object.assign(core.project, additions(core.project, repo.topics, await remoteGuide(src.rest, caller, sha)))
  for (const d of diagnostics) warn(`${caller} ${tag}: ${say(d)}`)
  const against = kindAgainstFact(core.project.kind, serviceOf(cfg))
  if (against) warn(`${caller}: ${against}; the record keeps the declared kind ${core.project.kind}`)
  const binaries = commands(model)
  const versionCommand = checkedVersionCommand({ command: opts.versionCommand || '', binaries, warn, log })
  const neighbors = await neighborsOf(opts.links, { showcase: catalog, vetLink: async (bytes) => vet(await cue(), bytes, NEIGHBOR), note: (m) => log(m) })
  let notes = opts.notice || null
  if (notes && noticeProblem(notes)) {
    warn(`${noticeProblem(notes)}; the record goes without a notice`)
    notes = null
  }
  const fields = {
    name,
    core,
    platforms: model.platforms.map((p) => p.platform),
    binaries,
    checksum: model.algorithm,
    layout,
    writtenBy,
    versionCommand,
    notice: notes,
    neighbors,
  }
  // the fields of the file of this version, but its installer
  const versionFields = {
    repositoryId: repo.id,
    publishedAt: core.published_at,
    slogan: core.slogan,
    release: core.links.release,
    notes: notesOf(neighbors),
    writtenBy,
    platforms: fields.platforms,
  }
  const now = toSecond((deps.now || (() => new Date()))())
  const mine = versionOf(writtenBy)
  // the repository an installer in the catalog downloads from, confirmed
  // by GitHub as the one of its record (a repository renamed since)
  const resolveId = resolverOf(src.rest)
  const vetter = async (bytes) => vet(await cue(), bytes)

  let lastHead = null
  let attempts = 0
  for (let attempt = 1; ; attempt++) {
    // in this order, at the head the commit will be made on: the gate, then
    // the holder of the name in ownership.yml, then the directory; again on
    // every attempt
    const head = await headOf(cat.rest, catalog)
    lastHead = head
    attempts = attempt
    const config = showcaseProblem(catalog, await fileAt(cat.rest, catalog, SHOWCASE, head))
    if (config) refuse(config)
    const gate = await admitted({ rest: cat.rest, catalog, repository: caller, repositoryId: repo.id })
    if (gate.status !== 'admitted') refuse(gate.reason)
    log(`${catalog} admits ${caller} (repository ${repo.id})`)
    // the gate asks once a run, whatever the attempt
    if (gate.notice && attempt === 1) warn(gate.notice, { title: VARIABLE, command: gate.command })
    const current = await readDirectory(cat.rest, catalog, name, head)
    const history = await readDirectory(cat.rest, catalog, name, head, { dir: historyDir(name), read: 'all' })
    const owned = ownershipFor({ bytes: await fileAt(cat.rest, catalog, OWNERSHIP, head), name, repo, current, history })
    if (owned.problem) refuse(owned.problem)
    // a claim or a label written again, told once it is committed (or would be)
    const told = () => owned.notice && notice(opts.dryRun ? `dry run: ${owned.notice}` : owned.notice)
    const unchanged = () => done('unchanged', summary)

    // the record is this repository's, or the history is and the record
    // is not readable: then it is replaced whatever is there
    const prior = readable(current.get(RECORD_FILE))
    if (!prior && current.size) notice(`${dir} holds no readable record; this run replaces what is there`)
    let kept = null
    if (prior) {
      // with resolveId: a repository renamed since its record
      // in the record, still holds a whole pair once GitHub confirms the old
      // name is the same repository
      const theirs = versionOf(prior.written_by)
      const order = compareVersions(tag, prior.tag)
      if (order < 0) {
        // the record stays: it must be whole as it is, in the form of this
        // contract
        const problems = await pairProblems({ name, files: current, vet: vetter, resolveId })
        if (problems.length) {
          refuse(`${dir} holds the record of ${prior.tag}, newer than ${tag}, and the pair is not whole: ${problems.join('; ')}. This run cannot make the installer of ${prior.tag}: rerun the release of ${prior.tag}`)
        }
        if (prior.layout !== layout && compareVersions(tag, prior.since) >= 0) {
          refuse(
            `${catalog}: the installer of ${prior.tag} says it installs from ${prior.since}, and ${tag} is of another layout: ` +
              `set the input since to ${prior.tag}, or to a release after ${tag} that you vouch for, and publish ${prior.tag} again`,
          )
        }
        // the older version goes into the history only
        const script = Buffer.from(render(model, { repository: repo.full_name, name, generator: writtenBy, since: claim || tag }))
        const plan = planHistory({ name, tag, sha, layout, fields: versionFields, current: history, record: { layout: prior.layout, since: prior.since }, priorScript: current.get(SCRIPT_FILE), script, now })
        const writes = await stage({ name, head, current, history, plan, files: null, ownership: owned.change })
        if (!writes) {
          log(`${historyDir(name)} already holds ${tag}`)
          return done('history', summary)
        }
        notice(`${catalog} installs ${prior.repository} ${prior.tag}; ${tag} is older: this run writes its version into ${historyDir(name)}/, the record stays`)
        if (opts.dryRun) {
          told()
          return done('history', summary)
        }
        const made = await commit(writes, `chore(${name}): list ${tag}`)
        if (!made) continue
        told()
        return done('history', { changed: true, 'catalog-commit': made.oid, ...summary })
      }
      // the record is rewritten: its pair is judged as it is, so a card of
      // the previous contract is not whole and its since is not kept
      const problems = await pairProblems({ name, files: current, vet: vetter, resolveId })
      // the same tag again: its commit is the one the record holds (a record
      // without history, by an older action, is held to it too)
      if (order === 0 && /^[0-9a-f]{40}$/.test(prior.sha || '') && prior.sha !== sha) {
        refuse(`${dir}/index.json is of ${tag} at the commit ${prior.sha}, and ${tag} points at ${sha} now: a tag is never moved`)
      }
      // and its artifact is the one the record holds, with or without a
      // version file: the platforms, binaries and layout it names
      if (order === 0) {
        const list = (xs) => [...new Set(xs || [])].sort().join(' ')
        const ours = { platforms: list(model.platforms.map((p) => p.platform)), binaries: list(commands(model)), layout }
        const theirs = { platforms: list(prior.platforms), binaries: list(prior.binaries), layout: /^[0-9a-f]{64}$/.test(prior.layout || '') ? prior.layout : layout }
        const differ = Object.keys(ours).filter((k) => ours[k] !== theirs[k])
        if (differ.length) refuse(`${dir}/index.json: ${tag} was published with ${differ.map((k) => `${k} ${theirs[k]}`).join(', ')}, and this run makes ${differ.map((k) => `${k} ${ours[k]}`).join(', ')}: the artifact of a version never changes; publish it with the inputs of its first publication (ids, config)`)
      }
      if (!problems.length && order === 0 && mine && theirs && compareVersions(mine, theirs) < 0) {
        const dropped = claim ? `. The input since ${claim} is not applied: publish ${tag} with ${prior.written_by} or a newer version to apply it` : ''
        // the input since not applied asks for a publication again
        ;(dropped ? warn : notice)(`${dir} holds the installer of ${tag} by ${prior.written_by}, newer than ${writtenBy}; nothing to do${dropped}`)
        return unchanged()
      }
      if (problems.length) {
        const newer = mine && theirs && compareVersions(mine, theirs) < 0 ? `, and replaces the work of ${prior.written_by}` : ''
        warn(`${dir} is not a whole pair: ${problems.join('; ')}. This run writes it again${newer}`)
      } else {
        kept = prior
      }
    }

    const { since, warning } = await sinceOf({ claim, tag, layout, kept, prior, releases, dir })
    if (warning) warn(warning)
    const script = Buffer.from(render(model, { repository: repo.full_name, name, generator: writtenBy, since }))
    const record = await recordOf({ ...fields, since }, cue)
    const files = new Map([
      [RECORD_FILE, record],
      [SCRIPT_FILE, script],
    ])
    if (core.icon) files.set(ICON_FILE, snapshot.icon)
    // the check a catalog runs, on the directory as this commit leaves it
    const after = await checkDirectory({ name, files, vet: vetter, resolveId })
    if (after.length) refuse(`${dir} would not pass install-action check after this commit:\n${after.join('\n')}`)
    const plan = planHistory({ name, tag, sha, layout, fields: versionFields, current: history, record: { layout, since }, priorScript: kept ? current.get(SCRIPT_FILE) : null, script, now })
    const writes = await stage({ name, head, current, history, plan, files, ownership: owned.change })
    if (!writes) {
      log(`${dir} already holds this installer and its record, and ${historyDir(name)} its version`)
      return unchanged()
    }
    if (opts.dryRun) {
      told()
      return done('publish', summary)
    }
    const made = await commit(writes, `chore(${name}): install ${tag}`)
    if (!made) continue
    told()
    return done('publish', { changed: true, 'catalog-commit': made.oid, ...summary })
  }

  // stage checks the history as the commit leaves it and lists the writes of
  // both directories: { additions, deletions } of paths from the root, with
  // the bytes, or null when nothing changes. files: the record's directory,
  // null when it stays; ownership: the bytes of ownership.yml to write with
  // them, null when it stays.
  async function stage({ name, current, history, plan, files, ownership = null }) {
    const record = JSON.parse((files || current).get(RECORD_FILE).toString('utf8'))
    const checked = await inspectHistory({ name, files: plan.files, record, script: (files || current).get(SCRIPT_FILE), vet: async (bytes) => vet(await cue(), bytes, VERSION), resolveId })
    if (checked.problems.length) refuse(`${historyDir(name)} would not pass install-action check after this commit:\n${checked.problems.join('\n')}`)
    const additions = []
    const deletions = []
    const add = (base, set, now, why) => {
      const c = changesOf(set, now)
      for (const f of c.additions) {
        log(`${base}/${f}:\n${diff(now.get(f)?.toString('utf8') || '', set.get(f).toString('utf8'))}`)
        additions.push({ path: `${base}/${f}`, contents: set.get(f) })
      }
      for (const f of c.deletions) {
        log(`${base}/${f}: deleted, ${why}`)
        deletions.push({ path: `${base}/${f}` })
      }
    }
    if (files) add(recordDir(name), files, current, 'a file the contract does not name')
    add(historyDir(name), plan.files, history, 'a file the contract does not name, the file of another repository or an installer no version uses')
    if (ownership) {
      log(`${OWNERSHIP}: the line of ${name}`)
      additions.push({ path: OWNERSHIP, contents: ownership })
    }
    return additions.length || deletions.length ? { additions, deletions } : null
  }

  // commit writes one commit on main: the commit, or null when main moved
  // and another attempt is due.
  async function commit({ additions, deletions }, headline) {
    try {
      const data = await cat.graphql(CREATE_COMMIT, {
        input: {
          branch: { repositoryNameWithOwner: catalog, branchName: 'main' },
          message: {
            headline,
            body: [`Platforms: ${summary.platforms}`, `Source: ${caller}@${sha}`, `Publisher: ${writtenBy}`].join('\n'),
          },
          expectedHeadOid: lastHead,
          fileChanges: {
            additions: additions.map((a) => ({ path: a.path, contents: a.contents.toString('base64') })),
            deletions,
          },
        },
      })
      const created = data.createCommitOnBranch.commit
      log(`published ${created.url}`)
      return created
    } catch (err) {
      if (!isStale(err)) throw err
      if (attempts >= ATTEMPTS) refuse(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`)
      log(`main moved while publishing (attempt ${attempts}); retrying`)
      await wait(backoff(attempts))
      return null
    }
  }
}
