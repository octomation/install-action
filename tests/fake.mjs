// Test doubles: the fixture release built by a real GoReleaser, and a fake
// GitHub served over HTTP with the handful of API endpoints the action uses
// and the github.com release pages the installer downloads from.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { guideResponse } from '../scripts/offline.mjs'
import { readDist } from '../scripts/artifacts.mjs'
import { makeModel } from '../scripts/config.mjs'
import { ensureCue } from '../scripts/cue.mjs'
import { client } from '../scripts/github.mjs'

// SCRATCH holds everything a test process writes, the Go caches of the
// fixture build included, and goes with the process
const SCRATCH = mkdtempSync(join(tmpdir(), 'install-action-test-'))
process.on('exit', () => {
  // the module cache is read-only
  try {
    execFileSync('chmod', ['-R', 'u+w', SCRATCH], { stdio: 'ignore' })
  } catch {}
  rmSync(SCRATCH, { recursive: true, force: true })
})
export const scratch = (prefix) => mkdtempSync(join(SCRATCH, prefix))

export const PROJECT = fileURLToPath(new URL('./fixtures/project', import.meta.url))
// the metadata.json and artifacts.json of the fixture as GoReleaser wrote them
export const DIST = fileURLToPath(new URL('./fixtures/dist', import.meta.url))
// CONFIG is the GoReleaser configuration of the fixture project
export const CONFIG = readFileSync(join(PROJECT, '.goreleaser.yml'), 'utf8')
export const SOURCE = 'octomation/hello'
export const CATALOG = 'example/install'
// HUGS is hugs.json of the catalog: a showcase of the type install that
// accepts contract 1, the one of the made-up family of the contract
export const HUGS = '{\n  "schema": 1,\n  "type": "install",\n  "site": "https://install.example.org"\n}\n'
export const TAG = 'v1.2.3'

const has = (cmd) => {
  try {
    execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
export const HAS = Object.fromEntries(['goreleaser', 'go', 'git', 'shellcheck', 'dash', 'bash', 'busybox', 'wget', 'curl', 'unzip', 'xz', 'zstd'].map((c) => [c, has(c)]))

// cue is the pinned cue, for the models and records of the tests
export const cue = () => ensureCue()

// modelOf is the model of a source: { config, metadata, artifacts } as
// publish reads them, or { config, tag } for a preview.
export const modelOf = (source, ids = ['hello']) => makeModel(source, { ids, cue, allowSnapshot: true })
// fixtureModel is the model of a dist directory, the fixture's by default.
export const fixtureModel = (ids = ['hello'], dir = DIST) => modelOf(readDist(dir), ids)

const builds = new Map()
// buildProject runs GoReleaser on a copy of the fixture project, with the
// given configuration (the fixture's by default), tagged tag, with no
// publishing and no user configuration, and returns its dist directory;
// once per configuration and tag in a process. null without goreleaser, go
// and git.
export function buildProject(config = CONFIG, tag = TAG) {
  if (!HAS.goreleaser || !HAS.go || !HAS.git) return null
  const key = `${tag}\u0000${config}`
  if (builds.has(key)) return builds.get(key)
  const dir = scratch('project-')
  cpSync(PROJECT, dir, { recursive: true })
  writeFileSync(join(dir, '.goreleaser.yml'), config)
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    TMPDIR: SCRATCH,
    GOCACHE: process.env.GOCACHE || join(SCRATCH, 'gocache'),
    GOMODCACHE: process.env.GOMODCACHE || join(SCRATCH, 'gomodcache'),
    GOFLAGS: '-modcacherw',
    GOTOOLCHAIN: 'local',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
  run('git', 'init', '-q', '-b', 'main')
  run('git', 'add', '-A')
  run('git', 'commit', '-q', '-m', 'fixture')
  run('git', 'tag', tag)
  run('git', 'remote', 'add', 'origin', `https://github.com/${SOURCE}.git`)
  run('goreleaser', 'release', '--clean', '--skip=publish,validate')
  const dist = join(dir, 'dist')
  builds.set(key, dist)
  return dist
}

// buildFixture is the dist directory of the fixture release, built by
// GoReleaser in this process, or null.
export const buildFixture = () => buildProject()

// releaseFiles reads the files of a dist directory a release publishes: the
// archives, the uploaded binaries, the checksums, the metadata.
export function releaseFiles(dist) {
  const artifacts = JSON.parse(readFileSync(join(dist, 'artifacts.json'), 'utf8'))
  const files = new Map()
  for (const a of artifacts) {
    const uploaded = a.type === 'Archive' || a.type === 'Checksum' || (a.type === 'Binary' && a.extra?.Format === 'binary')
    if (uploaded) files.set(a.name, readFileSync(join(dist, '..', a.path)))
  }
  for (const f of ['metadata.json', 'artifacts.json']) files.set(f, readFileSync(join(dist, f)))
  return files
}

// publishedFiles is a release of the fixture as GitHub holds it after
// GoReleaser published it: a small file under the name of every archive
// and uploaded binary, and the checksums file of their sums (no
// metadata). version renames the files, algorithm the sums.
export function publishedFiles({ version = '1.2.3', algorithm = 'sha256' } = {}) {
  const artifacts = JSON.parse(readFileSync(join(DIST, 'artifacts.json'), 'utf8'))
  const rename = (n) => n.split('1.2.3').join(version)
  const files = new Map()
  for (const a of artifacts) if (a.type === 'Archive' || (a.type === 'Binary' && a.extra?.Format === 'binary')) files.set(rename(a.name), Buffer.from(`the archive ${rename(a.name)}\n`))
  const sums = [...files].map(([n, b]) => `${createHash(algorithm).update(b).digest('hex')}  ${n}`).join('\n') + '\n'
  files.set(rename(artifacts.find((a) => a.type === 'Checksum').name), Buffer.from(sums))
  return files
}

export const sha1 = (s) => createHash('sha1').update(s).digest('hex')

// SOURCE_ID is the repository id of SOURCE on the fake GitHub.
export const SOURCE_ID = 1480960522
// The card of the fixture at its tags: README.md and docs/public/icon.svg,
// whole and fit, so that a publication warns of nothing.
export const README = '# Hello\n\nSays hello from the command line, in every language it knows.\n'
export const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="8"/></svg>\n'
// META_COMMIT is the commit of the fixture's metadata.json: the commit of its
// tag on the fake GitHub, when the release's own metadata names none.
export const META_COMMIT = JSON.parse(readFileSync(join(DIST, 'metadata.json'), 'utf8')).commit
// gateVariable is the organization variable PUB_INSTALL that admits the
// publishers: repository id to owner/repo; SOURCE by default.
export const gateVariable = (gate = { [SOURCE_ID]: SOURCE }) => ({ name: 'PUB_INSTALL', value: JSON.stringify(gate) })

function releaseCommit(release) {
  if (release.commit) return release.commit
  let named = null
  try {
    named = JSON.parse(Buffer.from(release.files.get('metadata.json') ?? '').toString('utf8')).commit
  } catch {}
  return /^[0-9a-f]{40}$/.test(named || '') ? named : META_COMMIT
}

// FakeGitHub holds releases of source repositories with the files of the
// repository at their tags, and the main branch and the organization
// variables of the catalog, hugs.json and ownership.yml (empty: it holds no
// names) among its files. Every commit is
// { oid, files: Map<path, string | Buffer>, message }.
export class FakeGitHub {
  constructor({ catalogFiles = { 'hugs.json': HUGS, 'ownership.yml': '' }, catalog = CATALOG } = {}) {
    this.catalog = catalog
    this.releases = new Map() // `${repo}@${tag}` -> { tag_name, draft, prerelease, published_at, files: Map }
    this.repos = new Map() // repo -> { id, full_name, description, homepage }: the source repositories
    this.trees = new Map() // `${repo}@${ref}` -> Map<path, string | Buffer>: the repository at a tag
    this.assets = new Map() // id -> Buffer
    this.nextAsset = 1
    this.commits = [{ oid: sha1('root'), files: new Map(Object.entries(catalogFiles)), message: 'root' }]
    this.variables = [] // the organization variables shared with the catalog, or an HTTP status to fail with
    this.requests = []
    this.moveBeforeCommit = 0 // the next N commits find main moved
    this.onMove = null // called when main moves before a commit, after the concurrent commit
    // the names whose directories catalog/<name>/ and history/<name>/ the action may read and
    // write; any other request to the catalog, but its ref of main and its
    // variables, is a violation, answered with 403 and kept here
    this.scope = new Set(['hello'])
    this.violations = []
  }

  // allowed tells whether a path of the catalog is in the action's
  // directory of a name in scope; hugs.json may be read, never written;
  // ownership.yml read and written.
  allowed(path, { write = false } = {}) {
    if (path === 'hugs.json') return !write
    if (path === 'ownership.yml') return true
    return [...this.scope].some((n) => ['catalog', 'history'].some((d) => path === `${d}/${n}` || path.startsWith(`${d}/${n}/`)))
  }

  head() {
    return this.commits.at(-1)
  }

  // release adds a release of a repository with the given files, and the
  // GoReleaser configuration at its tag: files.config, else the fixture's;
  // config: null leaves the repository without one.
  // Every asset has its digest, sha256:<hex>, as GitHub computes it on
  // upload; digests: false leaves them out, digests: { name: digest } sets
  // some.
  release(repo, tag, files, { draft = false, prerelease = false, latest = true, publishedAt = '2026-12-03T10:20:30.456Z', config = files.config ?? CONFIG, commit = null, name = `${tag} — Says hello.`, digests = true } = {}) {
    this.tree(repo, tag, { 'README.md': README, 'docs/public/icon.svg': ICON, ...(config !== null && { '.goreleaser.yml': config }) })
    const assets = []
    for (const [name, bytes] of files) {
      const id = this.nextAsset++
      this.assets.set(id, Buffer.from(bytes))
      const digest = digests === false ? null : digests?.[name] ?? `sha256:${createHash('sha256').update(Buffer.from(bytes)).digest('hex')}`
      assets.push({ id, name, size: bytes.length, ...(digest && { digest }) })
    }
    this.releases.set(`${repo.toLowerCase()}@${tag}`, { tag_name: tag, name, draft, prerelease, latest, published_at: publishedAt, assets, files, commit })
  }

  // repo sets what GitHub reports about a source repository.
  repo(repo, { id = SOURCE_ID, description = '👋 Says hello from the command line', homepage = 'https://hello.octolab.org/', topics = ['cli', 'kind--cli', 'theme--dev-workflow'], license = { spdx_id: 'MIT' } } = {}) {
    this.repos.set(repo.toLowerCase(), { id, full_name: repo, description, homepage, topics, license, fork: false, archived: false, is_template: false })
  }

  // tree sets the files of a source repository at a ref.
  tree(repo, ref, files) {
    this.trees.set(`${repo.toLowerCase()}@${ref}`, new Map(Object.entries(files)))
  }

  // push writes files on main, as another publisher would; null deletes one.
  push(files, message = 'push') {
    const next = new Map(this.head().files)
    for (const [k, v] of Object.entries(files)) (v === null ? next.delete(k) : next.set(k, v))
    this.commits.push({ oid: sha1(`${this.commits.length}${message}`), files: next, message })
  }

  file(path) {
    return this.head().files.get(path) ?? null
  }

  handle(req, body) {
    const url = new URL(req.url, 'http://x')
    const p = decodeURIComponent(url.pathname)
    const json = (status, obj) => ({ status, headers: { 'Content-Type': 'application/json' }, body: obj === undefined ? '' : JSON.stringify(obj) })
    const notFound = json(404, { message: 'Not Found' })
    let m

    const violation = (what) => {
      this.violations.push(what)
      return json(403, { message: `fake: ${what} is outside the action's directory` })
    }

    // --- the API ---
    if (req.method === 'POST' && p === '/graphql') {
      const { variables } = JSON.parse(body)
      const input = variables.input
      const changes = [...(input.fileChanges.additions || []), ...(input.fileChanges.deletions || [])]
      const outside = changes.filter((c) => !this.allowed(c.path, { write: true }))
      if (outside.length) return violation(`a commit to ${outside.map((c) => c.path).join(', ')}`)
      if (this.moveBeforeCommit > 0) {
        this.moveBeforeCommit--
        this.push({ 'dist/other': '#!/bin/sh\n' }, 'concurrent')
        this.onMove?.()
      }
      if (input.expectedHeadOid !== this.head().oid) {
        return json(200, { errors: [{ type: 'STALE_DATA', message: `Expected branch to point to "${input.expectedHeadOid}" but it did not` }] })
      }
      const files = {}
      for (const a of input.fileChanges.additions || []) {
        const bytes = Buffer.from(a.contents, 'base64')
        files[a.path] = a.path.endsWith('.png') ? bytes : bytes.toString('utf8')
      }
      for (const d of input.fileChanges.deletions || []) files[d.path] = null
      this.push(files, `${input.message.headline}\n\n${input.message.body}`)
      const c = this.head()
      return json(200, { data: { createCommitOnBranch: { commit: { oid: c.oid, url: `https://github.com/${this.catalog}/commit/${c.oid}` } } } })
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/releases\/tags\/(.+)$/))) {
      const r = this.releases.get(`${m[1].toLowerCase()}@${m[2]}`)
      if (!r || r.draft) return notFound
      return json(200, { tag_name: r.tag_name, name: r.name, draft: r.draft, prerelease: r.prerelease, published_at: r.published_at, assets: r.assets })
    }
    if ((m = p.match(/^\/repos\/[^/]+\/[^/]+\/releases\/assets\/(\d+)$/))) {
      if (!this.assets.has(Number(m[1]))) return notFound
      if (req.headers.accept !== 'application/octet-stream') return json(200, { id: Number(m[1]) })
      // the API redirects to storage
      return { status: 302, headers: { Location: `/storage/${m[1]}` }, body: '' }
    }
    if ((m = p.match(/^\/storage\/(\d+)$/))) {
      // storage must never see the token
      if (req.headers.authorization) return json(400, { message: 'authorization sent to storage' })
      return { status: 200, headers: { 'Content-Type': 'application/octet-stream' }, body: this.assets.get(Number(m[1])) }
    }
    if (p === `/repos/${this.catalog}/git/ref/heads/main`) return json(200, { object: { sha: this.head().oid, type: 'commit' } })
    if (p.toLowerCase() === `/repos/${this.catalog}`.toLowerCase()) return violation(`GET ${p}`)
    if (p === `/repos/${this.catalog}/actions/organization-variables`) {
      if (typeof this.variables === 'number') return json(this.variables, { message: `status ${this.variables}` })
      const per = Number(url.searchParams.get('per_page') || 10)
      const page = Number(url.searchParams.get('page') || 1)
      return json(200, { total_count: this.variables.length, variables: this.variables.slice((page - 1) * per, page * per) })
    }
    if ((m = p.match(new RegExp(`^/repos/${this.catalog}/contents/(.+)$`)))) {
      const path = m[1]
      if (!this.allowed(path)) return violation(`GET ${path}`)
      const ref = url.searchParams.get('ref')
      const c = this.commits.find((x) => x.oid === ref) || (ref === 'main' || ref === null ? this.head() : null)
      if (!c) return notFound
      if (c.files.has(path)) {
        const bytes = Buffer.from(c.files.get(path))
        // the contents API returns no content above 1 MB
        if (bytes.length > 1024 * 1024) return json(200, { type: 'file', encoding: 'none', content: '', sha: sha1(bytes), path, size: bytes.length })
        return json(200, { type: 'file', encoding: 'base64', content: bytes.toString('base64'), sha: sha1(bytes), path, size: bytes.length })
      }
      // a directory: its entries, files and directories
      const entries = new Map()
      for (const k of c.files.keys()) {
        if (!k.startsWith(`${path}/`)) continue
        const [first, ...rest] = k.slice(path.length + 1).split('/')
        entries.set(first, rest.length || entries.get(first) === 'dir' ? 'dir' : 'file')
      }
      if (!entries.size) return notFound
      return json(200, [...entries].sort().map(([n, type]) => ({ type, name: n, path: `${path}/${n}` })))
    }
    if (p.toLowerCase().startsWith(`/repos/${this.catalog}/`.toLowerCase())) return violation(`${req.method} ${p}`)

    // a source repository: what GitHub reports about it, its files at a tag,
    // and the commit of a tag
    if (req.method === 'GET' && (m = p.match(/^\/repos\/([^/]+\/[^/]+)(\/git\/(?:trees|blobs)\/[a-f0-9]{40})$/))) {
      for (const [key, release] of this.releases) {
        if (!key.startsWith(`${m[1].toLowerCase()}@`)) continue
        const file = this.trees.get(key)?.get('.github/hugs.json')
        const answer = guideResponse(m[2], releaseCommit(release), file == null ? undefined : Buffer.from(file))
        if (answer) return json(200, answer)
      }
      return notFound
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)$/))) {
      const r = this.repos.get(m[1].toLowerCase())
      return r ? json(200, r) : notFound
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/))) {
      const files = this.trees.get(`${m[1].toLowerCase()}@${url.searchParams.get('ref')}`)
      const path = m[2]
      if (!files) return notFound
      if (files.has(path)) {
        const bytes = Buffer.from(files.get(path))
        return json(200, { type: 'file', encoding: 'base64', content: bytes.toString('base64'), sha: sha1(bytes), path })
      }
      if ([...files.keys()].some((k) => k.startsWith(`${path}/`))) return json(200, [{ type: 'file', path: `${path}/x` }])
      return notFound
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/releases$/))) {
      const per = Number(url.searchParams.get('per_page') || 30)
      const page = Number(url.searchParams.get('page') || 1)
      const all = [...this.releases]
        .filter(([k]) => k.startsWith(`${m[1].toLowerCase()}@`))
        .map(([, r]) => ({ tag_name: r.tag_name, draft: r.draft, prerelease: r.prerelease, published_at: r.published_at, assets: r.assets }))
        .reverse()
      return json(200, all.slice((page - 1) * per, page * per))
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/commits\/([^/]+)$/))) {
      // the commit of the tag: the one metadata.json of the release names,
      // when it is a whole hash, as GoReleaser writes it on the tag
      const r = this.releases.get(`${m[1].toLowerCase()}@${m[2]}`)
      if (!r) return notFound
      return json(200, { sha: releaseCommit(r) })
    }

    // --- github.com: the release pages the installer reads ---
    if ((m = p.match(/^\/([^/]+\/[^/]+)\/releases\/(latest|tag\/[^/]+)$/))) {
      const repo = m[1].toLowerCase()
      let r
      if (m[2] === 'latest') {
        r = [...this.releases].filter(([k, v]) => k.startsWith(`${repo}@`) && !v.draft && !v.prerelease && v.latest).map(([, v]) => v).at(-1)
      } else {
        r = this.releases.get(`${repo}@${m[2].slice(4)}`)
      }
      if (!r || r.draft) return notFound
      if (!/application\/json/.test(req.headers.accept || '')) return { status: 200, headers: { 'Content-Type': 'text/html' }, body: '<html></html>' }
      // github.com answers on one line, with the keys of a release page
      return { status: 200, headers: { 'Content-Type': 'application/json' }, body: `{"id":1,"tag_name":"${r.tag_name}","update_url":"/${m[1]}/releases/tag/${r.tag_name}"}` }
    }
    if ((m = p.match(/^\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\/([^/]+)$/))) {
      const r = this.releases.get(`${m[1].toLowerCase()}@${m[2]}`)
      const bytes = r?.files.get(m[3])
      if (!bytes) return notFound
      return { status: 200, headers: { 'Content-Type': 'application/octet-stream' }, body: bytes }
    }
    return notFound
  }

  async listen() {
    this.server = createServer((req, res) => {
      let body = ''
      req.on('data', (d) => (body += d))
      req.on('end', () => {
        this.requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization || '' })
        let r
        try {
          r = this.handle(req, body)
        } catch (err) {
          // a broken fixture fails its test at once instead of hanging it
          r = { status: 500, headers: { 'Content-Type': 'text/plain' }, body: `fake: ${err.stack}` }
        }
        res.writeHead(r.status, r.headers)
        res.end(r.body)
      })
    })
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve))
    this.url = `http://127.0.0.1:${this.server.address().port}`
    return this.url
  }

  // clients returns API clients on this server.
  clients(token = 'catalog-token') {
    const env = { GITHUB_API_URL: this.url, GITHUB_GRAPHQL_URL: `${this.url}/graphql` }
    const wait = async () => {}
    return { catalogClient: client(token, { env, wait }), sourceClient: client('source-token', { env, wait }) }
  }

  close() {
    this.server?.close()
  }
}

// fixtureRelease returns the files of the fixture release: from a real
// GoReleaser run when there is one, else null.
export function fixtureRelease(tag = TAG) {
  const dist = buildProject(CONFIG, tag)
  return dist ? { dist, files: releaseFiles(dist) } : null
}

export const listDir = (d) => (existsSync(d) ? readdirSync(d).sort() : [])
