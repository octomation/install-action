// Publishes the installer of a release into a catalog: dist/<name>, with its
// record catalog/<name>/index.json, in one GitHub-signed commit on main of
// the catalog repository the caller names. The record is built from the
// release and its repository and checked against schema/install.cue before
// anything is written; the catalog must admit the name first, by its
// organization variable PUB_INSTALL (scripts/gate.mjs). No clone, no branch.
// See README.md for the contract.

import { assetsOf, readDist, RefusedError, releaseModel, UsageError } from './artifacts.mjs'
import { ensureCue, vet } from './cue.mjs'
import { admitted } from './gate.mjs'
import { client, encodePath } from './github.mjs'
import { checkName, defaultName, header, render, REPOSITORY, scriptPath, scriptURL, siteOf } from './installer.mjs'
import { canonical, cardOf, commands, installRecord, recordPath, toSecond, URL as SAFE_URL } from './record.mjs'

export const ATTEMPTS = 5
export const META = ['metadata.json', 'artifacts.json']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const refuse = (message) => {
  throw new RefusedError(message)
}
const backoff = (attempt) => 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500)
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

// parseVersion reads a stable vX.Y.Z, or null.
export function parseVersion(tag) {
  const m = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag || '')
  return m ? m.slice(1).map(BigInt) : null
}

export function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  return 0
}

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

// --- files of a repository ---------------------------------------------------------

const DIRECTORY = Symbol('not a file')

// fileAt reads a file of a repository at a ref: its bytes, null when there is
// none, DIRECTORY for a directory or anything else. Above 1 MB the contents
// API returns no content (encoding none): the blob API reads it by its sha.
async function fileAt(rest, repository, path, ref) {
  const res = await rest('GET', `/repos/${encodePath(repository)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
  if (!res) return null
  if (Array.isArray(res) || res.type !== 'file') return DIRECTORY
  let content = res.content
  let encoding = res.encoding
  if (encoding !== 'base64') {
    const blob = await rest('GET', `/repos/${encodePath(repository)}/git/blobs/${res.sha}`)
    if (!blob) refuse(`${repository}: blob ${res.sha} of ${path} not found`)
    content = blob.content
    encoding = blob.encoding
  }
  return Buffer.from(content, encoding === 'utf-8' ? 'utf8' : 'base64')
}

// --- the catalog ------------------------------------------------------------------

async function headOf(rest, catalog) {
  const ref = await rest('GET', `/repos/${catalog}/git/ref/heads/main`)
  if (!ref) refuse(`${catalog}: no main branch, or the token can't read it`)
  return ref.object.sha
}

// scriptAt reads dist/<name> at a commit: its text, or null.
async function scriptAt(rest, catalog, path, ref) {
  const bytes = await fileAt(rest, catalog, path, ref)
  if (bytes === DIRECTORY) refuse(`${catalog}: ${path} is not a file; a maintainer has to look at it`)
  return bytes && bytes.toString('utf8')
}

// recordAt reads the record of a name at a commit: the parsed record, null
// when there is none or it is not JSON (the publication rewrites it).
async function recordAt(rest, catalog, path, ref) {
  const bytes = await fileAt(rest, catalog, path, ref)
  if (bytes === DIRECTORY) refuse(`${catalog}: ${path} is not a file; a maintainer has to look at it`)
  if (!bytes) return null
  try {
    const r = JSON.parse(bytes.toString('utf8'))
    return r && typeof r === 'object' && !Array.isArray(r) ? { record: r, bytes } : null
  } catch {
    return null
  }
}

// changesOf compares the files of a publication with main at head: the paths
// whose bytes differ. known holds the files already read at head.
function changesOf(files, known) {
  const additions = []
  for (const [path, bytes] of files) {
    const current = known.get(path)
    if (!current || !current.equals(bytes)) additions.push(path)
  }
  return additions
}

// sourceCommit is the released commit, for the Source trailer: the commit of
// metadata.json, else the one the tag points at on GitHub.
async function sourceCommit(rest, repository, tag, model) {
  if (/^[0-9a-f]{40}$/.test(model.commit)) return model.commit
  const c = await rest('GET', `/repos/${encodePath(repository)}/commits/${encodePath(tag)}`)
  if (!c?.sha) refuse(`${repository}: the commit of ${tag} not found`)
  return c.sha
}

// --- publish ------------------------------------------------------------------------

// load builds the release model and the script of a publication; publish and
// the dry run share it. opts: as publish.
export async function load(opts, deps = {}) {
  const src = deps.sourceClient || client(opts.githubToken)
  const caller = opts.callerRepository
  const tag = opts.sourceTag
  const release = await sourceRelease(src.rest, caller, tag)
  if (release.prerelease) return { skip: `${caller} ${tag} is a prerelease on GitHub: the installer installs stable releases only` }
  const dist = opts.dist ? readDist(opts.dist) : await releaseMeta(src, caller, release)
  const model = releaseModel(dist, { ids: opts.ids })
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

// idOf is the id of the repository GitHub serves under a name, following a
// rename or a transfer; null when it serves none.
async function idOf(rest, repository) {
  if (!REPOSITORY.test(repository || '')) return null
  const r = await rest('GET', `/repos/${encodePath(repository)}`)
  return Number.isSafeInteger(r?.id) ? r.id : null
}

// catalogSite reads where the catalog serves its installers: the website of
// its repository, set by the catalog's owner. A new website takes effect with
// the next publication; the publisher never names it.
// readable is false when GitHub does not show the catalog (404).
export async function catalogSite(rest, catalog) {
  const r = await rest('GET', `/repos/${encodePath(catalog)}`)
  const homepage = String(r?.homepage ?? '').trim()
  return { readable: Boolean(r), homepage, site: siteOf(homepage) }
}

// siteNotice says why an installer names its raw file on GitHub.
export const siteNotice = (catalog, { homepage }, url) =>
  homepage
    ? `${catalog}: its website "${homepage}" is not a plain https URL; the installer names its raw file on GitHub, ${url}`
    : `${catalog} names no website: the installer names its raw file on GitHub, ${url}; the owner of ${catalog} sets its website to the site that serves dist/`

// recordOf builds the record of a publication and checks it against the
// schema: { record, bytes }. A record the schema refuses is a bug of the
// action or a value it should have refused earlier: nothing is written.
async function recordOf({ name, caller, repo, tag, sha, release, model, publisher }, { warn, cue }) {
  if (!release.published_at) refuse(`${caller} ${tag}: the release has no publication time`)
  const card = cardOf(repo.description)
  if (repo.homepage && !SAFE_URL.test(repo.homepage)) warn(`${caller}: the homepage ${JSON.stringify(repo.homepage)} is not a plain https URL; the record goes without one`)
  if (card.dropped) warn(`${caller}: the emoji ${card.dropped} of the description is not one the schema takes; the record goes without one`)
  const record = installRecord({
    name,
    emoji: card.emoji,
    about: card.about,
    url: SAFE_URL.test(repo.homepage || '') ? repo.homepage : null,
    repository: caller,
    repositoryId: repo.id,
    tag,
    sha,
    publishedAt: toSecond(release.published_at),
    platforms: model.platforms.map((p) => p.platform),
    binaries: commands(model),
    publisher,
  })
  const bytes = Buffer.from(canonical(record))
  const problems = vet(await cue(), bytes)
  if (problems.length) refuse(`the record of ${name} does not pass schema/install.cue:\n${problems.join('\n')}`)
  return { record, bytes }
}

// publish runs one publication. opts: sourceTag, callerRepository,
// repositoryId, catalog, name, dist, ids, githubToken, token, dryRun,
// publisher. deps replace the API clients, cue, logging and waiting in tests.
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
  const publisher = opts.publisher || 'octomation/install-action'
  if (!REPOSITORY.test(caller || '')) throw new UsageError(`the caller repository ${caller} is not owner/name`)
  if (!catalog) throw new UsageError('catalog-repository is required: the catalog the installer is published to, owner/name')
  if (!REPOSITORY.test(catalog)) throw new UsageError(`catalog-repository ${catalog} is not owner/name`)
  const name = checkName(opts.name || defaultName(caller.split('/')[1]))
  const path = scriptPath(name)
  const rpath = recordPath(name)
  // the URL is known once the catalog is read: a skipped release has none
  const base = { name, 'script-path': path, 'script-url': '', version: tag }
  const done = (decision, fields) => {
    log(`decision: ${decision}${opts.dryRun ? ' (dry run, nothing written)' : ''}`)
    return { ...base, decision, changed: false, 'catalog-commit': '', ...fields }
  }

  if (/^v\d+\.\d+\.\d+-/.test(tag || '')) {
    notice(`${tag} is a prerelease: the installer installs stable releases only, nothing to publish`)
    return done('skip')
  }
  if (!parseVersion(tag)) throw new UsageError(`source-tag ${tag}: release tags look like vX.Y.Z`)

  const cat = deps.catalogClient || client(opts.token)
  const src = deps.sourceClient || client(opts.githubToken)
  const loaded = await load(opts, { ...deps, sourceClient: src })
  if (loaded.skip) {
    notice(loaded.skip)
    return done('skip')
  }
  // a catalog GitHub does not show is refused by the gate below
  const where = await catalogSite(cat.rest, catalog)
  const url = scriptURL(name, { catalog, site: where.site })
  base['script-url'] = url
  if (!where.site && where.readable) (where.homepage ? warn : notice)(siteNotice(catalog, where, url))
  const { model, release } = loaded
  const repo = await sourceRepository(src.rest, caller, opts.repositoryId)

  // the gate, before anything is written: PUB_INSTALL, shared with the
  // catalog, maps the name to this repository's id; read with the catalog
  // token, which needs Variables: read. Any failure to read it refuses.
  const gate = await admitted({ rest: cat.rest, catalog, name, repository: caller, repositoryId: repo.id })
  if (gate.status !== 'admitted') refuse(gate.reason)
  log(`${catalog} admits ${name} from ${caller} (repository ${repo.id})`)

  const script = render(model, { repository: caller, name, generator: publisher, url })
  log(`${caller} ${tag} → ${url}: ${model.platforms.length} platform(s), ${model.platforms.map((p) => p.platform).join(' ')}`)
  const summary = { platforms: model.platforms.map((p) => p.platform).join(' '), project: model.project }
  const sha = await sourceCommit(src.rest, caller, tag, model)
  const { bytes: record } = await recordOf({ name, caller, repo, tag, sha, release, model, publisher }, { warn, cue })
  const files = new Map([[path, Buffer.from(script)], [rpath, record]])

  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog)
    const current = await scriptAt(cat.rest, catalog, path, head)
    const existing = await recordAt(cat.rest, catalog, rpath, head)
    const unchanged = (fields) => done('unchanged', { 'catalog-commit': head, ...summary, ...fields })
    if (current !== null) {
      const h = header(current)
      if (h.kind === 'unknown') refuse(`${catalog}: ${path} was not generated for ${caller}; a maintainer has to look at it`)
      // a renamed or moved repository keeps its id: its record says so, or
      // GitHub, which answers for the old name with the repository it became
      const ours = same(h.source, caller) || existing?.record.repository_id === repo.id || (await idOf(src.rest, h.source)) === repo.id
      if (!ours) refuse(`${catalog}: ${path} installs ${h.source}, not ${caller}; set the name input, or a maintainer moves it`)
      // the same release from an older action: keep the newer installer, and its record
      const mine = /@(v\d+\.\d+\.\d+)$/.exec(publisher)?.[1]
      const theirs = /@(v\d+\.\d+\.\d+)$/.exec(h.generator || '')?.[1]
      if (h.kind === 'install-action' && h.version === tag && mine && theirs && compareVersions(mine, theirs) < 0) {
        notice(`${path} holds the installer of ${tag} by ${h.generator}, newer than ${publisher}; nothing to do`)
        return unchanged()
      }
      if (h.kind === 'install-action' && parseVersion(h.version) && compareVersions(tag, h.version) < 0) {
        notice(`${catalog} already installs ${h.source} ${h.version}; ${tag} is older, nothing to do`)
        return done('backport', summary)
      }
      if (h.kind === 'godownloader') log(`${path} is a godownloader script; replacing it`)
    }

    const known = new Map([[path, current === null ? null : Buffer.from(current)], [rpath, existing?.bytes ?? null]])
    const additions = changesOf(files, known)
    if (!additions.length) {
      log(`${path} already holds this installer, and ${rpath} its record`)
      return unchanged()
    }
    for (const p of additions) log(`${p}:\n${diff(known.get(p)?.toString('utf8') || '', files.get(p).toString('utf8'))}`)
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
          fileChanges: { additions: additions.map((p) => ({ path: p, contents: files.get(p).toString('base64') })) },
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
