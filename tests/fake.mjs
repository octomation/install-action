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

// FakeGitHub holds releases of source repositories and the main branch of
// the catalog. Every commit is { oid, files: Map<path, string> }.
export class FakeGitHub {
  constructor({ catalogFiles = {} } = {}) {
    this.releases = new Map() // `${repo}@${tag}` -> { tag_name, draft, prerelease, files: Map }
    this.assets = new Map() // id -> Buffer
    this.nextAsset = 1
    this.commits = [{ oid: sha1('root'), files: new Map(Object.entries(catalogFiles)), message: 'root' }]
    this.requests = []
    this.moveBeforeCommit = 0 // the next N commits find main moved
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

  // push writes files on main, as another publisher would.
  push(files, message = 'push') {
    const next = new Map(this.head().files)
    for (const [k, v] of Object.entries(files)) next.set(k, v)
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
      for (const a of input.fileChanges.additions) files[a.path] = Buffer.from(a.contents, 'base64').toString('utf8')
      this.push(files, `${input.message.headline}\n\n${input.message.body}`)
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
        const r = this.handle(req, body)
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
