// Test doubles: the fixture release built by a real GoReleaser, and a fake
// GitHub served over HTTP with the handful of API endpoints the action uses
// and the github.com release pages the installer downloads from.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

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
export const SOURCE = 'octomation/hello'
export const CATALOG = 'octolab/install'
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

let built = null
// buildFixture runs GoReleaser on a copy of the fixture project tagged TAG,
// once per process, with no publishing and no user configuration, and
// returns its dist directory. null without goreleaser, go and git.
export function buildFixture() {
  if (built !== null) return built || null
  if (!HAS.goreleaser || !HAS.go || !HAS.git) {
    built = false
    return null
  }
  const dir = scratch('project-')
  cpSync(PROJECT, dir, { recursive: true })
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
  run('git', 'tag', TAG)
  run('git', 'remote', 'add', 'origin', `https://github.com/${SOURCE}.git`)
  run('goreleaser', 'release', '--clean', '--skip=publish,validate')
  built = join(dir, 'dist')
  return built
}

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

export const sha1 = (s) => createHash('sha1').update(s).digest('hex')

// admission is the organization variable that admits name=repository.
export const admission = (name, repository) => ({ name: `PUB_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`, value: `${name}=${repository}` })

// FakeGitHub holds releases of source repositories with the files of the
// repository at their tags, and the main branch, the tags and the
// organization variables of the catalog. Every commit is { oid, files:
// Map<path, string | Buffer>, message, verified }.
export class FakeGitHub {
  constructor({ catalogFiles = {} } = {}) {
    this.releases = new Map() // `${repo}@${tag}` -> { tag_name, draft, prerelease, files: Map }
    this.trees = new Map() // `${repo}@${ref}` -> Map<path, string | Buffer>: the repository at a tag
    this.assets = new Map() // id -> Buffer
    this.nextAsset = 1
    this.commits = [{ oid: sha1('root'), files: new Map(Object.entries(catalogFiles)), message: 'root', verified: true }]
    this.tags = new Map() // tag -> commit oid, in the catalog
    this.variables = [] // the organization variables shared with the catalog, or an HTTP status to fail with
    this.requests = []
    this.moveBeforeCommit = 0 // the next N commits find main moved
    this.unverified = false // commits made from now on are not verified
    this.tagRace = null // a tag another run creates on this oid just before ours
  }

  head() {
    return this.commits.at(-1)
  }

  // release adds a release of a repository with the given files.
  release(repo, tag, files, { draft = false, prerelease = false, latest = true } = {}) {
    const assets = []
    for (const [name, bytes] of files) {
      const id = this.nextAsset++
      this.assets.set(id, Buffer.from(bytes))
      assets.push({ id, name, size: bytes.length })
    }
    this.releases.set(`${repo.toLowerCase()}@${tag}`, { tag_name: tag, draft, prerelease, latest, assets, files })
  }

  // tree sets the files of a source repository at a ref.
  tree(repo, ref, files) {
    this.trees.set(`${repo.toLowerCase()}@${ref}`, new Map(Object.entries(files)))
  }

  // push writes files on main, as another publisher would; null deletes one.
  push(files, message = 'push', { verified = true } = {}) {
    const next = new Map(this.head().files)
    for (const [k, v] of Object.entries(files)) (v === null ? next.delete(k) : next.set(k, v))
    this.commits.push({ oid: sha1(`${this.commits.length}${message}`), files: next, message, verified })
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

    // --- the API ---
    if (req.method === 'POST' && p === '/graphql') {
      const { variables } = JSON.parse(body)
      const input = variables.input
      if (this.moveBeforeCommit > 0) {
        this.moveBeforeCommit--
        this.push({ 'dist/other': '#!/bin/sh\n' }, 'concurrent')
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
      this.push(files, `${input.message.headline}\n\n${input.message.body}`, { verified: !this.unverified })
      const c = this.head()
      return json(200, { data: { createCommitOnBranch: { commit: { oid: c.oid, url: `https://github.com/${CATALOG}/commit/${c.oid}` } } } })
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/releases\/tags\/(.+)$/))) {
      const r = this.releases.get(`${m[1].toLowerCase()}@${m[2]}`)
      if (!r || r.draft) return notFound
      return json(200, { tag_name: r.tag_name, draft: r.draft, prerelease: r.prerelease, assets: r.assets })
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
    if (p === `/repos/${CATALOG}/git/ref/heads/main`) return json(200, { object: { sha: this.head().oid, type: 'commit' } })
    if (p === `/repos/${CATALOG}/actions/organization-variables`) {
      if (typeof this.variables === 'number') return json(this.variables, { message: `status ${this.variables}` })
      const per = Number(url.searchParams.get('per_page') || 10)
      const page = Number(url.searchParams.get('page') || 1)
      return json(200, { total_count: this.variables.length, variables: this.variables.slice((page - 1) * per, page * per) })
    }
    if ((m = p.match(new RegExp(`^/repos/${CATALOG}/git/ref/tags/(.+)$`)))) {
      return this.tags.has(m[1]) ? json(200, { ref: `refs/tags/${m[1]}`, object: { type: 'commit', sha: this.tags.get(m[1]) } }) : notFound
    }
    if (req.method === 'POST' && p === `/repos/${CATALOG}/git/refs`) {
      const { ref, sha } = JSON.parse(body)
      const tag = ref.replace(/^refs\/tags\//, '')
      if (this.tagRace) {
        this.tags.set(tag, this.tagRace)
        this.tagRace = null
      }
      if (this.tags.has(tag)) return json(422, { message: 'Reference already exists' })
      this.tags.set(tag, sha)
      return json(201, { ref, object: { type: 'commit', sha } })
    }
    if (p === `/repos/${CATALOG}/commits`) {
      // the commits that changed a path, newest first, from a commit down
      const path = url.searchParams.get('path')
      const from = this.commits.findIndex((c) => c.oid === url.searchParams.get('sha'))
      const same = (a, b) => (a == null ? b == null : b != null && Buffer.from(a).equals(Buffer.from(b)))
      const list = []
      for (let i = from; i >= 0; i--) {
        if (!same(this.commits[i].files.get(path), this.commits[i - 1]?.files.get(path))) list.push(this.commits[i])
      }
      const per = Number(url.searchParams.get('per_page') || 30)
      return json(200, list.slice(0, per).map((c) => ({ sha: c.oid, commit: { message: c.message, verification: { verified: c.verified } } })))
    }
    if ((m = p.match(new RegExp(`^/repos/${CATALOG}/compare/([0-9a-f]+)\\.\\.\\.([0-9a-f]+)$`)))) {
      // main is linear here: base is behind head when it comes first
      const base = this.commits.findIndex((c) => c.oid === m[1])
      const head = this.commits.findIndex((c) => c.oid === m[2])
      if (base < 0 || head < 0) return notFound
      return json(200, { status: base === head ? 'identical' : base < head ? 'ahead' : 'behind' })
    }
    if ((m = p.match(new RegExp(`^/repos/${CATALOG}/commits/([0-9a-f]+)$`)))) {
      const c = this.commits.find((x) => x.oid === m[1])
      return c ? json(200, { sha: c.oid, commit: { message: c.message, verification: { verified: c.verified } } }) : notFound
    }
    if ((m = p.match(new RegExp(`^/repos/${CATALOG}/contents/(.+)$`)))) {
      const ref = url.searchParams.get('ref')
      const c = this.commits.find((x) => x.oid === ref) || (ref === 'main' ? this.head() : null)
      if (!c) return notFound
      const path = m[1]
      if (c.files.has(path)) {
        const text = c.files.get(path)
        return json(200, { type: 'file', encoding: 'base64', content: Buffer.from(text).toString('base64'), sha: sha1(text), path })
      }
      if ([...c.files.keys()].some((k) => k.startsWith(`${path}/`))) return json(200, [{ type: 'file', path: `${path}/x` }])
      return notFound
    }

    // a source repository: its files at a tag, and the commit of a tag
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
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/commits\/([^/]+)$/))) {
      return this.releases.has(`${m[1].toLowerCase()}@${m[2]}`) ? json(200, { sha: sha1(`${m[1].toLowerCase()}@${m[2]}`) }) : notFound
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
export function fixtureRelease() {
  const dist = buildFixture()
  return dist ? { dist, files: releaseFiles(dist) } : null
}

export const listDir = (d) => (existsSync(d) ? readdirSync(d).sort() : [])
