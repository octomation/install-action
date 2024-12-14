// Publishes the installer of a release into a catalog: the action's own
// directory catalog/<name>/, which holds exactly the record index.json and
// the installer install.sh, written in one GitHub-signed commit on main of
// the catalog repository the caller names; anything else found there is
// deleted in the same commit. The action writes nowhere else, and reads in
// the catalog nothing but that directory, the ref of main and the
// organization variables. The catalog must admit the name first, by its
// organization variable PUB_INSTALL (scripts/gate.mjs); the record is
// checked against schema/install.cue before anything is written. No clone,
// no branch. See README.md for the contract.

import { assetsOf, layoutOf, readDist, RefusedError, UsageError } from './artifacts.mjs'
import { checkDirectory } from './check.mjs'
import { CONFIG_NAMES, makeModel } from './config.mjs'
import { ensureCue, vet } from './cue.mjs'
import { admitted } from './gate.mjs'
import { client, encodePath } from './github.mjs'
import { checkName, defaultName, render, REPOSITORY } from './installer.mjs'
import {
  canonical,
  cardOf,
  commands,
  compareVersions,
  FILES,
  installRecord,
  pairProblems,
  parseVersion,
  RECORD_FILE,
  recordDir,
  SCRIPT_FILE,
  scriptPath,
  toSecond,
  urlFits,
  versionOf,
} from './record.mjs'

export { compareVersions, parseVersion }

export const ATTEMPTS = 5
export const META = ['metadata.json', 'artifacts.json']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const refuse = (message) => {
  throw new RefusedError(message)
}
const backoff = (attempt) => 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500)

const isStale = (err) =>
  (err.graphql || []).some((e) => e.type === 'STALE_DATA' || /expected branch to point to/i.test(e.message || ''))

const CREATE_COMMIT = `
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

// releaseMeta downloads metadata.json and artifacts.json from the release, as
// GoReleaser uploads them with release.include_meta.
export async function releaseMeta(src, repository, release) {
  const out = {}
  for (const name of META) {
    const a = release.assets.find((x) => x.name === name)
    if (!a) {
      refuse(`${repository} ${release.tag_name}: the release has no ${name}; set release.include_meta: true in .goreleaser.yml, or pass the dist input`)
    }
    const bytes = await src.asset(`/repos/${encodePath(repository)}/releases/assets/${a.id}`)
    if (!bytes) refuse(`${repository} ${release.tag_name}: ${name} could not be downloaded`)
    try {
      out[name] = JSON.parse(bytes.toString('utf8'))
    } catch (err) {
      refuse(`${repository} ${release.tag_name}: ${name} is not JSON: ${err.message}`)
    }
  }
  return { metadata: out['metadata.json'], artifacts: out['artifacts.json'] }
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
      : `${repository} ${tag}: no GoReleaser configuration (${CONFIG_NAMES.join(', ')}); set the input config to its path, or pass the dist input`,
  )
}

// --- the catalog: the action's own directory -----------------------------------------

async function headOf(rest, catalog) {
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
// and reads the two files the contract names: a map of every file by its
// path inside the directory to its bytes (null for a file it does not
// read). An empty map when there is no directory.
export async function readDirectory(rest, catalog, name, ref) {
  const dir = recordDir(name)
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
  for (const f of FILES) if (files.has(f)) files.set(f, await fileAt(rest, catalog, `${dir}/${f}`, ref))
  return files
}

// readable reads what a decision needs of a record: its repository_id,
// tag, since, layout and publisher; null when it is not JSON or has no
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

// releasesOf lists the releases of the source repository, every page.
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
  const problems = vet(await cue(), bytes)
  if (problems.length) refuse(`the record of ${fields.name} does not pass schema/install.cue:\n${problems.join('\n')}`)
  return bytes
}

// --- the release and its repository ------------------------------------------------

// sourceCommit is the released commit, for the Source trailer: the commit of
// metadata.json, else the one the tag points at on GitHub.
async function sourceCommit(rest, repository, tag, model) {
  if (/^[0-9a-f]{40}$/.test(model.commit)) return model.commit
  const c = await rest('GET', `/repos/${encodePath(repository)}/commits/${encodePath(tag)}`)
  if (!c?.sha) refuse(`${repository}: the commit of ${tag} not found`)
  return c.sha
}

// load builds the release model and the script of a publication; publish and
// the dry run share it. opts: as publish.
export async function load(opts, deps = {}) {
  const src = deps.sourceClient || client(opts.githubToken)
  const caller = opts.callerRepository
  const tag = opts.sourceTag
  const release = await sourceRelease(src.rest, caller, tag)
  if (release.prerelease) return { skip: `${caller} ${tag} is a prerelease on GitHub: the installer installs stable releases only` }
  if (opts.dist && opts.config) throw new UsageError('config names the configuration in the repository, for a publication without dist; with dist the action reads the config.yaml GoReleaser wrote there')
  let source
  if (opts.dist) {
    source = readDist(opts.dist)
    if (!source.config) refuse(`${opts.dist}/config.yaml: not found; GoReleaser v2 writes it beside metadata.json`)
  } else {
    source = { ...(await releaseMeta(src, caller, release)), config: await sourceConfig(src.rest, caller, tag, opts.config) }
  }
  const model = await makeModel(source, { ids: opts.ids, cue: deps.cue || (() => ensureCue()) })
  if (model.tag !== tag) refuse(`metadata.json is of ${model.tag}, not ${tag}: the dist of another release`)
  // every file the installer of this release downloads exists in the release
  const names = new Set(release.assets.map((a) => a.name))
  const missing = assetsOf(model).filter((n) => !names.has(n))
  if (missing.length) refuse(`${caller} ${tag}: the release has no ${missing.join(', ')}; the installer would download nothing`)
  return { model, release }
}

// sourceRepository reads the caller's repository: its id for the gate and
// the record, its description and homepage for the card. The id the workflow
// runs in, when known, must be the same: a token of another repository
// would publish under the wrong id.
async function sourceRepository(rest, caller, repositoryId) {
  const repo = await rest('GET', `/repos/${encodePath(caller)}`)
  if (!repo) refuse(`${caller}: the repository is not readable with the github-token`)
  if (!Number.isSafeInteger(repo.id) || repo.id <= 0) refuse(`${caller}: GitHub reports no repository id`)
  if (repositoryId && Number(repositoryId) !== repo.id) refuse(`${caller} has id ${repo.id}, but the workflow runs in repository ${repositoryId}`)
  return repo
}

// --- publish ------------------------------------------------------------------------

// publish runs one publication. opts: sourceTag, callerRepository,
// repositoryId, catalog, name, since, dist, config, ids, githubToken, token,
// dryRun, publisher. deps replace the API clients, cue, logging and waiting
// in tests.
export async function publish(opts, deps = {}) {
  const log = deps.log || console.log
  const escape = (m) => String(m).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  const notice = deps.notice || ((m) => log(`::notice::${escape(m)}`))
  const warn = deps.warn || ((m) => log(`::warning::${escape(m)}`))
  const wait = deps.wait || sleep
  const cue = deps.cue || (() => ensureCue())
  const catalog = opts.catalog
  const caller = opts.callerRepository
  const tag = opts.sourceTag
  const claim = opts.since || ''
  const publisher = opts.publisher || 'octomation/install-action'
  if (!REPOSITORY.test(caller || '')) throw new UsageError(`the caller repository ${caller} is not owner/name`)
  if (!catalog) throw new UsageError('catalog-repository is required: the catalog the installer is published to, owner/name')
  if (!REPOSITORY.test(catalog)) throw new UsageError(`catalog-repository ${catalog} is not owner/name`)
  const name = checkName(opts.name || defaultName(caller.split('/')[1]))
  const dir = recordDir(name)
  const base = { name, 'script-path': scriptPath(name), version: tag }
  const done = (decision, fields) => {
    log(`decision: ${decision}${opts.dryRun ? ' (dry run, nothing written)' : ''}`)
    return { ...base, decision, changed: false, 'catalog-commit': '', ...fields }
  }

  if (/^v\d+\.\d+\.\d+-/.test(tag || '')) {
    notice(`${tag} is a prerelease: the installer installs stable releases only, nothing to publish`)
    return done('skip')
  }
  if (!parseVersion(tag)) throw new UsageError(`source-tag ${tag}: release tags look like vX.Y.Z`)
  if (claim && !parseVersion(claim)) throw new UsageError(`since ${claim}: release tags look like vX.Y.Z`)
  if (claim && compareVersions(claim, tag) > 0) throw new UsageError(`since ${claim} is later than ${tag}: an installer installs from a release up to its own`)

  const cat = deps.catalogClient || client(opts.token)
  const src = deps.sourceClient || client(opts.githubToken)
  const loaded = await load(opts, { ...deps, sourceClient: src })
  if (loaded.skip) {
    notice(loaded.skip)
    return done('skip')
  }
  const { model, release } = loaded
  if (!release.published_at) refuse(`${caller} ${tag}: the release has no publication time`)
  const repo = await sourceRepository(src.rest, caller, opts.repositoryId)
  const layout = layoutOf(model)
  let stable = null
  const releases = async () => (stable ??= await releasesOf(src.rest, caller))
  if (claim) await checkClaim({ claim, tag, caller, model, releases })

  log(`${caller} ${tag} → ${catalog} ${dir}: ${model.platforms.length} platform(s), ${model.platforms.map((p) => p.platform).join(' ')}`)
  const summary = { platforms: model.platforms.map((p) => p.platform).join(' '), project: model.project }
  const sha = await sourceCommit(src.rest, caller, tag, model)
  const card = cardOf(repo.description)
  const url = urlFits(repo.homepage) ? repo.homepage : null
  if (repo.homepage && !url) warn(`${caller}: the homepage ${JSON.stringify(repo.homepage)} is not an https URL with a host and plain characters; the record goes without one`)
  if (card.dropped) warn(`${caller}: the emoji ${card.dropped} of the description is not one the schema takes; the record goes without one`)
  const fields = {
    name,
    emoji: card.emoji,
    about: card.about,
    url,
    repository: caller,
    repositoryId: repo.id,
    tag,
    sha,
    publishedAt: toSecond(release.published_at),
    platforms: model.platforms.map((p) => p.platform),
    binaries: commands(model),
    checksum: model.algorithm,
    layout,
    publisher,
  }
  const mine = versionOf(publisher)
  const vetter = async (bytes) => vet(await cue(), bytes)

  for (let attempt = 1; ; attempt++) {
    // in this order, at the head the commit will be made on: the gate, then
    // the directory; again on every attempt
    const head = await headOf(cat.rest, catalog)
    const gate = await admitted({ rest: cat.rest, catalog, name, repository: caller, repositoryId: repo.id })
    if (gate.status !== 'admitted') refuse(gate.reason)
    log(`${catalog} admits ${name} from ${caller} (repository ${repo.id})`)
    const current = await readDirectory(cat.rest, catalog, name, head)
    const unchanged = () => done('unchanged', { 'catalog-commit': head, ...summary })

    // a record of another repository, or none readable, is replaced
    // whatever its tag: the gate gave the name to this repository
    const found = readable(current.get(RECORD_FILE))
    const prior = found?.repository_id === repo.id ? found : null
    if (found && !prior) notice(`${dir} holds the installer of ${found.repository} (repository ${found.repository_id}); ${catalog} admits ${name} for ${caller} now, so this run replaces it`)
    else if (!found && current.size) notice(`${dir} holds no readable record; this run replaces what is there`)
    let kept = null
    if (prior) {
      const problems = await pairProblems({ name, files: current, vet: vetter })
      const theirs = versionOf(prior.publisher)
      const order = compareVersions(tag, prior.tag)
      if (order < 0) {
        if (problems.length) {
          refuse(`${dir} holds the record of ${prior.tag}, newer than ${tag}, and the pair is not whole: ${problems.join('; ')}. This run cannot make the installer of ${prior.tag}: rerun the release of ${prior.tag}`)
        }
        if (prior.layout !== layout && compareVersions(tag, prior.since) >= 0) {
          refuse(
            `${catalog}: the installer of ${prior.tag} says it installs from ${prior.since}, and ${tag} is of another layout: ` +
              `set the input since to ${prior.tag}, or to a release after ${tag} that you vouch for, and publish ${prior.tag} again`,
          )
        }
        notice(`${catalog} already installs ${prior.repository} ${prior.tag}; ${tag} is older, nothing to do`)
        return done('backport', summary)
      }
      if (!problems.length && order === 0 && mine && theirs && compareVersions(mine, theirs) < 0) {
        const dropped = claim ? `. The input since ${claim} is not applied: publish ${tag} with ${prior.publisher} or a newer version to apply it` : ''
        notice(`${dir} holds the installer of ${tag} by ${prior.publisher}, newer than ${publisher}; nothing to do${dropped}`)
        return unchanged()
      }
      if (problems.length) {
        const newer = mine && theirs && compareVersions(mine, theirs) < 0 ? `, and replaces the work of ${prior.publisher}` : ''
        warn(`${dir} is not a whole pair: ${problems.join('; ')}. This run writes it again${newer}`)
      } else {
        kept = prior
      }
    }

    const { since, warning } = await sinceOf({ claim, tag, layout, kept, prior, releases, dir })
    if (warning) warn(warning)
    const script = Buffer.from(render(model, { repository: caller, name, generator: publisher, since }))
    const record = await recordOf({ ...fields, since }, cue)
    const files = new Map([
      [RECORD_FILE, record],
      [SCRIPT_FILE, script],
    ])
    // the check a catalog runs, on the directory as this commit leaves it
    const after = await checkDirectory({ name, files, vet: vetter, registry: gate.registry })
    if (after.length) refuse(`${dir} would not pass install-action check after this commit:\n${after.join('\n')}`)
    const { additions, deletions } = changesOf(files, current)
    if (!additions.length && !deletions.length) {
      log(`${dir} already holds this installer and its record`)
      return unchanged()
    }
    for (const f of additions) log(`${dir}/${f}:\n${diff(current.get(f)?.toString('utf8') || '', files.get(f).toString('utf8'))}`)
    for (const f of deletions) log(`${dir}/${f}: deleted, a file the contract does not name`)
    if (opts.dryRun) return done('publish', summary)

    let created
    try {
      const data = await cat.graphql(CREATE_COMMIT, {
        input: {
          branch: { repositoryNameWithOwner: catalog, branchName: 'main' },
          message: {
            headline: `chore(${name}): install ${tag}`,
            body: [`Platforms: ${summary.platforms}`, `Source: ${caller}@${sha}`, `Publisher: ${publisher}`].join('\n'),
          },
          expectedHeadOid: head,
          fileChanges: {
            additions: additions.map((f) => ({ path: `${dir}/${f}`, contents: files.get(f).toString('base64') })),
            deletions: deletions.map((f) => ({ path: `${dir}/${f}` })),
          },
        },
      })
      created = data.createCommitOnBranch.commit
    } catch (err) {
      if (!isStale(err)) throw err
      if (attempt >= ATTEMPTS) refuse(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`)
      log(`main moved while publishing (attempt ${attempt}); retrying`)
      await wait(backoff(attempt))
      continue
    }
    log(`published ${created.url}`)
    return done('publish', { changed: true, 'catalog-commit': created.oid, ...summary })
  }
}
