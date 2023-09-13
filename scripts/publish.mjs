// Publishes the installer of a release into the catalog: dist/<name>, with the
// tool's record in catalog/<name>/ from its .github/card.json, in one
// GitHub-signed commit on main of octolab/install, which serves dist/ at
// install.octolab.org, and the tag <name>--vX.Y.Z on that commit. The catalog
// must admit the publisher first: an organization variable PUB_<NAME> shared
// with it (scripts/hub-kit.mjs, the contract of the OctoLab hubs). No clone,
// no branch. See README.md for the contract.

import { assetsOf, readDist, RefusedError, releaseModel, UsageError } from './artifacts.mjs'
import { client, encodePath } from './github.mjs'
import {
  admitted, canonical, checkManifest, checkPng, checkRecord, checkSvg, ICON_FILE, MANIFEST_PATH, OG_FILE, recordDir, recordFor,
  recordPath, releaseTag, trailers,
} from './hub-kit.mjs'
import { checkName, defaultName, header, render, REPOSITORY, scriptPath, scriptURL } from './installer.mjs'

export const ATTEMPTS = 5
export const META = ['metadata.json', 'artifacts.json']
// the hub of hub-kit this action publishes into: the fields of hubs.install
export const HUB = 'install'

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

// --- the record: the tool's card -----------------------------------------------------

// record builds the files of catalog/<name>/ from the tool's .github/card.json
// at the release tag: index.json, and icon.svg and og.png when the card names
// them and they pass their checks. A file that fails is left out with a
// warning; without a valid card there is no record, a warning says so, and the
// installer is published all the same. Returns null or { files, absent }:
// the bytes by path, and the paths the record says it has none of.
export async function record(rest, { repository, tag, name, publisher }, warn) {
  const at = `${repository} ${tag}`
  const without = (reason) => {
    warn(`${at}: ${reason}: the installer goes without its record, and the catalog shows it from the installer alone`)
    return null
  }
  const raw = await fileAt(rest, repository, MANIFEST_PATH, tag)
  if (raw === null) return without(`no ${MANIFEST_PATH}`)
  if (raw === DIRECTORY) return without(`${MANIFEST_PATH} is not a file`)
  let manifest
  try {
    manifest = JSON.parse(raw.toString('utf8'))
  } catch (err) {
    return without(`${MANIFEST_PATH} is not JSON, ${err.message}`)
  }
  const problems = checkManifest(manifest)
  if (problems.length) return without(problems.join('; '))

  const assets = new Map()
  const absent = []
  // asset reads the icon or the social preview the card names, and keeps it
  // only when it passes its check
  const asset = async (key, file, check) => {
    const path = `${recordDir(name)}/${file}`
    if (manifest[key] == null) {
      absent.push(path)
      return false
    }
    const bytes = await fileAt(rest, repository, manifest[key], tag)
    let errors
    if (bytes === null) errors = [`${key}: ${manifest[key]} not found`]
    else if (bytes === DIRECTORY) errors = [`${key}: ${manifest[key]} is not a file`]
    else errors = check(bytes)
    if (errors.length) {
      warn(`${at}: ${errors.join('; ')}; the record goes without ${file}`)
      absent.push(path)
      return false
    }
    assets.set(path, bytes)
    return true
  }
  const icon = await asset('icon', ICON_FILE, (bytes) => checkSvg(bytes.toString('utf8')))
  const og = await asset('og', OG_FILE, checkPng)
  const entry = recordFor({ manifest, hub: HUB, name, repository, publisher, icon, og })
  const errors = checkRecord(entry, { hub: HUB })
  if (errors.length) return without(`the record would be invalid, ${errors.join('; ')}`)
  return { files: new Map([[recordPath(name), Buffer.from(canonical(entry))], ...assets]), absent }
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

// changesOf compares the files of a publication with main at head: the
// additions whose bytes differ, and the deletions of the files the record has
// none of. known holds the files already read at head.
async function changesOf(rest, catalog, head, files, absent, known) {
  const additions = []
  const deletions = []
  const before = new Map()
  for (const [path, bytes] of files) {
    const current = known.has(path) ? known.get(path) : await fileAt(rest, catalog, path, head)
    if (current === DIRECTORY) refuse(`${catalog}: ${path} is not a file; a maintainer has to look at it`)
    before.set(path, current)
    if (!current || !current.equals(bytes)) additions.push(path)
  }
  for (const path of absent) {
    const current = await fileAt(rest, catalog, path, head)
    if (current === DIRECTORY) refuse(`${catalog}: ${path} is not a file; a maintainer has to look at it`)
    if (current) deletions.push(path)
  }
  return { additions, deletions, before }
}

// --- the tag ----------------------------------------------------------------------

// tagged returns the commit a catalog tag points at, or null.
async function tagged(rest, catalog, tag) {
  const ref = await rest('GET', `/repos/${catalog}/git/ref/tags/${encodePath(tag)}`)
  if (!ref) return null
  if (ref.object.type !== 'tag') return ref.object.sha
  const obj = await rest('GET', `/repos/${catalog}/git/tags/${ref.object.sha}`)
  return obj?.object?.sha ?? ref.object.sha
}

// requireVerified waits for GitHub to report the commit as verified: an
// unverified commit is never tagged.
async function requireVerified(rest, catalog, oid, wait) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const c = await rest('GET', `/repos/${catalog}/commits/${oid}`)
    if (c?.commit?.verification?.verified) return
    if (attempt < 6) await wait(2000 * attempt)
  }
  refuse(`${catalog}@${oid}: GitHub does not report the commit as verified, so it is not tagged; run the job again once it is, and the rerun tags it`)
}

// onMain reports whether a commit is reachable from the head of main.
async function onMain(rest, catalog, sha) {
  const head = await headOf(rest, catalog)
  if (sha === head) return true
  const cmp = await rest('GET', `/repos/${catalog}/compare/${sha}...${head}`)
  return cmp?.status === 'ahead' || cmp?.status === 'identical'
}

// checkTag accepts a tag of the version that exists already, where it is: it
// must point at a commit on main whose dist/<name> is the installer of this
// repository and version. Anything else fails: a maintainer has to look at it.
async function checkTag(rest, catalog, sha, { ctag, path, caller, tag }) {
  const fix = 'a maintainer has to look at it; the tag is not moved'
  if (!(await onMain(rest, catalog, sha))) refuse(`${catalog}: ${ctag} points at ${sha}, which is not on main; ${fix}`)
  const script = await scriptAt(rest, catalog, path, sha)
  const h = script === null ? null : header(script)
  if (!h || h.kind !== 'install-action' || !same(h.source, caller) || h.version !== tag) {
    const holds = !h ? `no ${path}` : h.kind === 'install-action' ? `${path} of ${h.source} ${h.version}` : `a ${path} that is not an installer of the action`
    refuse(`${catalog}: ${ctag} points at ${sha}, which holds ${holds}, not the installer of ${caller} ${tag}; ${fix}`)
  }
}

// tagPublication puts the tag of the version on its publication. A tag that
// exists stays: it marks the first publication of the version, and a
// re-render of the same version by another action version doesn't move it;
// it is checked, not trusted.
async function tagPublication(rest, catalog, oid, { log, ...want }) {
  const { ctag } = want
  let existing = await tagged(rest, catalog, ctag)
  if (existing === null) {
    try {
      await rest('POST', `/repos/${catalog}/git/refs`, { ref: `refs/tags/${ctag}`, sha: oid })
      log(`tagged ${oid} as ${ctag}`)
      return oid
    } catch (err) {
      // a concurrent run of the same version created it first
      if (err.status !== 422) throw err
      existing = await tagged(rest, catalog, ctag)
      if (existing === null) throw err
    }
  }
  if (existing !== oid) {
    await checkTag(rest, catalog, existing, want)
    log(`${ctag} stays on ${existing}, the first publication of the version`)
  }
  return existing
}

// tagInstalled tags the commit that wrote the installer on main when a rerun
// finds it there without the tag of its version: a run that stopped between
// its commit and its tag. A tag that exists is checked. Returns the tag, or ''
// in a dry run.
async function tagInstalled(rest, catalog, { head, dryRun, log, ...want }) {
  const { ctag, path } = want
  const existing = await tagged(rest, catalog, ctag)
  if (existing !== null) {
    await checkTag(rest, catalog, existing, want)
    return ctag
  }
  const commits = await rest('GET', `/repos/${catalog}/commits?sha=${head}&path=${encodeURIComponent(path)}&per_page=1`)
  const c = commits?.[0]
  if (!c) refuse(`${catalog}: no commit on main wrote ${path}; a maintainer has to look at it`)
  if (dryRun) {
    log(`${path} is on main without ${ctag}; a run tags ${c.sha}`)
    return ''
  }
  if (!c.commit?.verification?.verified) refuse(`${catalog}@${c.sha} wrote ${path}, but GitHub does not report it as verified; it is not tagged ${ctag}, a maintainer has to look at it`)
  log(`${path} is on main without ${ctag}; tagging ${c.sha}`)
  await tagPublication(rest, catalog, c.sha, { log, ...want })
  return ctag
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

// publish runs one publication. opts: sourceTag, callerRepository, catalog,
// name, dist, ids, githubToken, token, dryRun, publisher, host. deps replace
// the API clients, logging and waiting in tests.
export async function publish(opts, deps = {}) {
  const log = deps.log || console.log
  const escape = (m) => String(m).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  const notice = deps.notice || ((m) => log(`::notice::${escape(m)}`))
  const warn = deps.warn || ((m) => log(`::warning::${escape(m)}`))
  const wait = deps.wait || sleep
  const cat = deps.catalogClient || client(opts.token)
  const src = deps.sourceClient || client(opts.githubToken)
  const catalog = opts.catalog || 'octolab/install'
  const caller = opts.callerRepository
  const tag = opts.sourceTag
  const publisher = opts.publisher || 'octomation/install-action'
  if (!REPOSITORY.test(caller || '')) throw new UsageError(`the caller repository ${caller} is not owner/name`)
  if (!REPOSITORY.test(catalog)) throw new UsageError(`catalog-repository ${catalog} is not owner/name`)
  const name = checkName(opts.name || defaultName(caller.split('/')[1]))
  const path = scriptPath(name)
  const url = scriptURL(name, opts.host)
  const ctag = releaseTag(name, tag)
  const base = { name, 'script-path': path, 'script-url': url, version: tag }
  const done = (decision, fields) => {
    log(`decision: ${decision}${opts.dryRun ? ' (dry run, nothing written)' : ''}`)
    return { ...base, decision, changed: false, 'catalog-commit': '', 'catalog-tag': '', ...fields }
  }

  if (/^v\d+\.\d+\.\d+-/.test(tag || '')) {
    notice(`${tag} is a prerelease: the installer installs stable releases only, nothing to publish`)
    return done('skip')
  }
  if (!parseVersion(tag)) throw new UsageError(`source-tag ${tag}: release tags look like vX.Y.Z`)

  const loaded = await load(opts, { ...deps, sourceClient: src })
  if (loaded.skip) {
    notice(loaded.skip)
    return done('skip')
  }
  const { model } = loaded

  // the gate, before anything is written: an organization variable that
  // admits name=caller, shared with the catalog; read with the catalog token,
  // which needs Variables: read. A token that may not read them (401, 403) is
  // a misconfiguration and fails; any other failure of the API only warns.
  const gate = await admitted({ rest: cat.rest, hub: catalog, name, repository: caller })
  if (gate.status === 'refused' || gate.status === 'forbidden') refuse(gate.reason)
  if (gate.status === 'admitted') log(`${catalog} admits ${name}=${caller} by ${gate.variable}`)
  else warn(`could not check that ${catalog} admits ${name}=${caller}, ${gate.reason}; publishing without the check`)

  const script = render(model, { repository: caller, name, generator: opts.publisher, host: opts.host })
  log(`${caller} ${tag} → ${url}: ${model.platforms.length} platform(s), ${model.platforms.map((p) => p.platform).join(' ')}`)
  const summary = { platforms: model.platforms.map((p) => p.platform).join(' '), project: model.project }
  const sha = await sourceCommit(src.rest, caller, tag, model)
  const rec = await record(src.rest, { repository: caller, tag, name, publisher }, warn)
  // the files of the publication: the installer, and the record when there is one
  const files = new Map([[path, Buffer.from(script)], ...(rec ? rec.files : [])])
  const absent = rec ? rec.absent : []

  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog)
    const current = await scriptAt(cat.rest, catalog, path, head)
    const unchanged = async (fields) => {
      const t = await tagInstalled(cat.rest, catalog, { ctag, path, caller, tag, head, dryRun: opts.dryRun, log })
      return done('unchanged', { 'catalog-commit': head, 'catalog-tag': t, ...summary, ...fields })
    }
    if (current !== null) {
      const h = header(current)
      if (h.kind === 'unknown') refuse(`${catalog}: ${path} was not generated for ${caller}; a maintainer has to look at it`)
      if (!same(h.source, caller)) refuse(`${catalog}: ${path} installs ${h.source}, not ${caller}; set the name input, or a maintainer moves it`)
      // the same release from an older action: keep the newer installer, and its record
      const ours = /@(v\d+\.\d+\.\d+)$/.exec(opts.publisher || '')?.[1]
      const theirs = /@(v\d+\.\d+\.\d+)$/.exec(h.generator || '')?.[1]
      if (h.kind === 'install-action' && h.version === tag && ours && theirs && compareVersions(ours, theirs) < 0) {
        notice(`${path} holds the installer of ${tag} by ${h.generator}, newer than ${opts.publisher}; nothing to do`)
        return unchanged()
      }
      if (h.kind === 'install-action' && parseVersion(h.version) && compareVersions(tag, h.version) < 0) {
        notice(`${catalog} already installs ${caller} ${h.version}; ${tag} is older, nothing to do`)
        return done('backport', summary)
      }
      if (h.kind === 'godownloader') log(`${path} is a godownloader script; replacing it`)
    }

    const { additions, deletions, before } = await changesOf(cat.rest, catalog, head, files, absent, new Map([[path, current && Buffer.from(current)]]))
    if (!additions.length && !deletions.length) {
      log(`${path} already holds this installer${rec ? `, and ${recordDir(name)}/ its record` : ''}`)
      return unchanged()
    }
    if (current === script) log(`${path} already holds this installer`)
    for (const p of additions) {
      const text = p === path || p === recordPath(name)
      log(text ? `${p}:\n${diff(before.get(p)?.toString('utf8') || '', files.get(p).toString('utf8'))}` : `${p}: ${files.get(p).length} bytes`)
    }
    for (const p of deletions) log(`${p}: removed, the record has none`)
    if (opts.dryRun) return done('publish', summary)

    let created
    try {
      const data = await cat.graphql(CREATE_COMMIT, {
        input: {
          branch: { repositoryNameWithOwner: catalog, branchName: 'main' },
          message: {
            headline: `chore(${name}): install ${tag}`,
            body: [`Platforms: ${summary.platforms}`, ...trailers({ repository: caller, sha, publisher })].join('\n'),
          },
          expectedHeadOid: head,
          fileChanges: {
            additions: additions.map((p) => ({ path: p, contents: files.get(p).toString('base64') })),
            ...(deletions.length ? { deletions: deletions.map((p) => ({ path: p })) } : {}),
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
    await requireVerified(cat.rest, catalog, created.oid, wait)
    await tagPublication(cat.rest, catalog, created.oid, { ctag, path, caller, tag, log })
    return done('publish', { changed: true, 'catalog-commit': created.oid, 'catalog-tag': ctag, ...summary })
  }
}
