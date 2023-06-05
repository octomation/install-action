// Publishes the installer of a release into the catalog: one file
// dist/<name> written in one GitHub-signed commit on main of octolab/install,
// which serves dist/ at install.octolab.org. No clone, no branch, no tag.
// See README.md for the contract.

import { assetsOf, readDist, RefusedError, releaseModel, UsageError } from './artifacts.mjs'
import { client, encodePath } from './github.mjs'
import { checkName, defaultName, header, render, REPOSITORY, scriptPath, scriptURL } from './installer.mjs'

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

// --- the catalog ------------------------------------------------------------------

async function headOf(rest, catalog) {
  const ref = await rest('GET', `/repos/${catalog}/git/ref/heads/main`)
  if (!ref) refuse(`${catalog}: no main branch, or the token can't read it`)
  return ref.object.sha
}

// scriptAt reads dist/<name> at a commit: its bytes, or null.
async function scriptAt(rest, catalog, path, ref) {
  const res = await rest('GET', `/repos/${catalog}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
  if (!res) return null
  if (Array.isArray(res) || res.type !== 'file') refuse(`${catalog}: ${path} is not a file; a maintainer has to look at it`)
  let content = res.content
  let encoding = res.encoding
  if (encoding !== 'base64') {
    const blob = await rest('GET', `/repos/${catalog}/git/blobs/${res.sha}`)
    if (!blob) refuse(`${catalog}: blob ${res.sha} of ${path} not found`)
    content = blob.content
    encoding = blob.encoding
  }
  return Buffer.from(content, encoding === 'utf-8' ? 'utf8' : 'base64').toString('utf8')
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
  const wait = deps.wait || sleep
  const cat = deps.catalogClient || client(opts.token)
  const catalog = opts.catalog || 'octolab/install'
  const caller = opts.callerRepository
  const tag = opts.sourceTag
  if (!REPOSITORY.test(caller || '')) throw new UsageError(`the caller repository ${caller} is not owner/name`)
  if (!REPOSITORY.test(catalog)) throw new UsageError(`catalog-repository ${catalog} is not owner/name`)
  const name = checkName(opts.name || defaultName(caller.split('/')[1]))
  const path = scriptPath(name)
  const url = scriptURL(name, opts.host)
  const base = { name, 'script-path': path, 'script-url': url, version: tag }
  const done = (decision, fields) => {
    log(`decision: ${decision}${opts.dryRun ? ' (dry run, nothing written)' : ''}`)
    return { ...base, decision, changed: false, 'catalog-commit': '', ...fields }
  }

  if (/^v\d+\.\d+\.\d+-/.test(tag || '')) {
    notice(`${tag} is a prerelease: the installer installs stable releases only, nothing to publish`)
    return done('skip')
  }
  if (!parseVersion(tag)) throw new UsageError(`source-tag ${tag}: release tags look like vX.Y.Z`)

  const loaded = await load(opts, deps)
  if (loaded.skip) {
    notice(loaded.skip)
    return done('skip')
  }
  const { model } = loaded
  const script = render(model, { repository: caller, name, generator: opts.publisher, host: opts.host })
  log(`${caller} ${tag} → ${url}: ${model.platforms.length} platform(s), ${model.platforms.map((p) => p.platform).join(' ')}`)
  const summary = { platforms: model.platforms.map((p) => p.platform).join(' '), project: model.project }

  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog)
    const current = await scriptAt(cat.rest, catalog, path, head)
    if (current !== null) {
      const h = header(current)
      if (h.kind === 'unknown') refuse(`${catalog}: ${path} was not generated for ${caller}; a maintainer has to look at it`)
      if (!same(h.source, caller)) refuse(`${catalog}: ${path} installs ${h.source}, not ${caller}; set the name input, or a maintainer moves it`)
      if (current === script) {
        log(`${path} already holds this installer`)
        return done('unchanged', { 'catalog-commit': head, ...summary })
      }
      // the same release from an older action: keep the newer installer
      const ours = /@(v\d+\.\d+\.\d+)$/.exec(opts.publisher || '')?.[1]
      const theirs = /@(v\d+\.\d+\.\d+)$/.exec(h.generator || '')?.[1]
      if (h.kind === 'install-action' && h.version === tag && ours && theirs && compareVersions(ours, theirs) < 0) {
        notice(`${path} holds the installer of ${tag} by ${h.generator}, newer than ${opts.publisher}; nothing to do`)
        return done('unchanged', { 'catalog-commit': head, ...summary })
      }
      if (h.kind === 'install-action' && parseVersion(h.version) && compareVersions(tag, h.version) < 0) {
        notice(`${catalog} already installs ${caller} ${h.version}; ${tag} is older, nothing to do`)
        return done('backport', summary)
      }
      if (h.kind === 'godownloader') log(`${path} is a godownloader script; replacing it`)
    }

    log(`${path}:\n${diff(current || '', script)}`)
    if (opts.dryRun) return done('publish', summary)

    let created
    try {
      const data = await cat.graphql(CREATE_COMMIT, {
        input: {
          branch: { repositoryNameWithOwner: catalog, branchName: 'main' },
          message: {
            headline: `chore(${name}): install ${tag}`,
            body: [
              `Source: ${caller} ${tag}${model.commit ? ` (${model.commit})` : ''}`,
              `Platforms: ${summary.platforms}`,
              `Publisher: ${opts.publisher || 'octomation/install-action'}`,
            ].join('\n'),
          },
          expectedHeadOid: head,
          fileChanges: { additions: [{ path, contents: Buffer.from(script).toString('base64') }] },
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
