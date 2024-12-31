// The mode without the network, for the tests and for a dry run of the
// hub's package: the API clients of publish, link and check answered
// from directories, and the commit written to a directory instead of
// GitHub. Nothing is pushed, tagged or committed in this mode.
//
// INSTALL_ACTION_OFFLINE=<file.json> turns it on in the action; the file
// holds, its paths relative to itself:
//
//   snapshots  the snapshots of the core (tests/fixtures/core/snapshots):
//              <owner>__<name>/repo.json, release.json, README.md, icon.svg
//   witnesses  per repository name, what its release published
//              (tests/fixtures/publish/<name>/): config.yaml, the
//              configuration at the tag; assets.json, the assets of the
//              release, [{ name, digest }] as the API gives them (a plain
//              name is an asset without a digest); and the bytes of the
//              assets the run downloads, such as the checksums file;
//              optional
//   overlay    the overlay of the target state (topics to add per
//              owner/name: { "projects": { "<owner>/<name>": { "add_topics":
//              [...] } } }); optional
//   catalog    the catalog repository, owner/name
//   from       the directory of the catalog read, a working copy; optional:
//              out, as the runs before left it (empty at first)
//   out        the directory the catalog is written to after each commit,
//              whole; the commit messages go to <out>/../<base of out>.commits
//              when commits is true
//   gate       the value of PUB_INSTALL the catalog shares, a JSON object of
//              repository id to owner/repo (scripts/gate.mjs), or null

import { createHash } from 'node:crypto'
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { CONFIG_NAMES } from './config.mjs'
import { listSnapshots, readSnapshot } from './snapshot.mjs'

const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const decode = (s) => decodeURIComponent(s)

// readTreeAll reads every file under a directory into a map of its path
// relative to the directory to its bytes.
function readTreeAll(dir, files = new Map(), rel = '') {
  if (!existsSync(dir)) return files
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) readTreeAll(dir, files, p)
    else if (e.isFile()) files.set(p, readFileSync(join(dir, p)))
  }
  return files
}

// Reproduce only the Git entries on the path to the guide declaration.
// A missing file and a missing response have different meanings to publish.
export function guideResponse(path, commit, bytes) {
  if (!commit) return null
  const id = (content) => createHash('sha1').update(content).digest('hex')
  const directory = id(`${commit}:.github`)
  if (path === `/git/trees/${commit}`) {
    const tree = bytes ? [{ path: '.github', type: 'tree', mode: '040000', sha: directory }] : []
    return { tree, truncated: false }
  }
  if (!bytes) return null
  const sha = id(bytes)
  if (path === `/git/trees/${directory}`) {
    return { truncated: false, tree: [{ path: 'hugs.json', type: 'blob', mode: '100644', sha, size: bytes.length }] }
  }
  if (path === `/git/blobs/${sha}`) return { sha, encoding: 'base64', content: bytes.toString('base64') }
  return null
}

// sourceOf answers the API about the source repositories from the snapshots.
function sourceOf({ snapshots, witnesses, overlay }) {
  const repos = new Map() // full_name lower → { snap, dir, witness }
  const byId = new Map()
  for (const { name, directory } of listSnapshots(snapshots)) {
    if (name.includes('--')) continue
    const snap = readSnapshot(directory)
    const repo = { ...snap.repo }
    const add = overlay?.projects?.[repo.full_name]?.add_topics
    if (add) repo.topics = [...(repo.topics ?? []), ...add.filter((t) => !(repo.topics ?? []).includes(t))]
    const short = repo.full_name.split('/')[1]
    const witness = witnesses && existsSync(join(witnesses, short)) ? join(witnesses, short) : null
    const entry = { repo, snap, witness, assets: [] }
    if (witness && existsSync(join(witness, 'assets.json'))) {
      entry.assets = json(join(witness, 'assets.json')).map((a, i) => ({ id: repo.id * 100 + i + 1, name: typeof a === 'string' ? a : a.name, size: 0, ...(a?.digest && { digest: a.digest }) }))
    }
    repos.set(repo.full_name.toLowerCase(), entry)
    byId.set(repo.id, entry)
  }
  const assets = new Map()
  for (const e of repos.values()) for (const a of e.assets) assets.set(a.id, { entry: e, name: a.name })
  const releaseOf = (e, tag) => {
    const r = e.snap.release
    if (!r || r.tag_name !== tag || !r.published_at) return null
    return { tag_name: r.tag_name, name: r.name, draft: false, prerelease: Boolean(r.prerelease), published_at: r.published_at, assets: e.assets }
  }
  const rest = async (method, path) => {
    if (method !== 'GET') throw Object.assign(new Error(`offline: ${method} ${path}`), { status: 405 })
    const url = new URL(path, 'http://x')
    const p = url.pathname
    let m
    if ((m = p.match(/^\/repositories\/(\d+)$/))) return byId.get(Number(m[1]))?.repo ?? null
    if (!(m = p.match(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/))) return null
    const e = repos.get(`${decode(m[1])}/${decode(m[2])}`.toLowerCase())
    if (!e) return null
    const rest = m[3] || ''
    if (!rest) return e.repo
    if (rest.startsWith('/git/')) return guideResponse(rest, e.snap.release?.sha, e.snap.guideFile)
    if ((m = rest.match(/^\/releases\/tags\/(.+)$/))) return releaseOf(e, decode(m[1]))
    if (rest === '/releases') return [e.snap.release && releaseOf(e, e.snap.release.tag_name)].filter(Boolean)
    if ((m = rest.match(/^\/commits\/(.+)$/))) return e.snap.release?.tag_name === decode(m[1]) ? { sha: e.snap.release.sha } : null
    if ((m = rest.match(/^\/contents\/(.+)$/))) {
      const file = decode(m[1])
      if (url.searchParams.get('ref') !== e.snap.release?.tag_name) return null
      let bytes = null
      if (file === 'README.md') bytes = e.snap.readme
      else if (file === 'docs/public/icon.svg') bytes = e.snap.icon
      else if (CONFIG_NAMES[0] === file && e.witness) bytes = readFileSync(join(e.witness, 'config.yaml'))
      return bytes ? { type: 'file', encoding: 'base64', content: bytes.toString('base64'), path: file, size: bytes.length } : null
    }
    return null
  }
  const asset = async (path) => {
    const m = path.match(/\/releases\/assets\/(\d+)$/)
    const a = m && assets.get(Number(m[1]))
    if (!a) return null
    const file = a.entry.witness && join(a.entry.witness, a.name)
    return file && existsSync(file) ? readFileSync(file) : Buffer.from('')
  }
  return { rest, asset, graphql: async () => { throw new Error('offline: no GraphQL on the source') } }
}

// catalogOf answers the API about the catalog from a directory, and writes
// each commit to out.
function catalogOf({ catalog, from, out, gate, commits }) {
  const state = { n: 0, files: new Map(), messages: [] }
  for (const [p, b] of readTreeAll(from || '')) state.files.set(p, b)
  const oid = () => `offline-${state.n}`
  const write = () => {
    mkdirSync(out, { recursive: true })
    rmSync(join(out, 'catalog'), { recursive: true, force: true })
    rmSync(join(out, 'history'), { recursive: true, force: true })
    // what the action writes: its two directories, and ownership.yml
    for (const [p, b] of state.files) {
      if (!p.startsWith('catalog/') && !p.startsWith('history/') && p !== 'ownership.yml') continue
      mkdirSync(dirname(join(out, p)), { recursive: true })
      writeFileSync(join(out, p), b)
    }
  }
  const rest = async (method, path) => {
    const url = new URL(path, 'http://x')
    const p = decode(url.pathname)
    if (method !== 'GET') throw Object.assign(new Error(`offline: ${method} ${p}`), { status: 405 })
    if (p === `/repos/${catalog}/git/ref/heads/main`) return { object: { sha: oid(), type: 'commit' } }
    // the catalog itself: readable, so a file it lacks is missing
    if (p === `/repos/${catalog}`) return { full_name: catalog }
    if (p === `/repos/${catalog}/actions/organization-variables`) {
      const variables = gate === null || gate === undefined ? [] : [{ name: 'PUB_INSTALL', value: gate }]
      return { total_count: variables.length, variables }
    }
    const m = p.match(new RegExp(`^/repos/${catalog}/contents/(.+)$`))
    if (!m) return null
    // at the head; no ref is the default branch, the head too
    const ref = url.searchParams.get('ref')
    if (ref !== null && ref !== oid()) return null
    const at = m[1]
    if (state.files.has(at)) {
      const bytes = state.files.get(at)
      return { type: 'file', encoding: 'base64', content: bytes.toString('base64'), path: at, size: bytes.length }
    }
    const entries = new Map()
    for (const k of state.files.keys()) {
      if (!k.startsWith(`${at}/`)) continue
      const [first, ...more] = k.slice(at.length + 1).split('/')
      entries.set(first, more.length || entries.get(first) === 'dir' ? 'dir' : 'file')
    }
    if (!entries.size) return null
    return [...entries].sort().map(([n, type]) => ({ type, name: n, path: `${at}/${n}` }))
  }
  const graphql = async (_query, { input }) => {
    if (input.expectedHeadOid !== oid()) return Promise.reject(Object.assign(new Error('stale'), { graphql: [{ type: 'STALE_DATA', message: 'Expected branch to point to' }] }))
    for (const a of input.fileChanges.additions || []) state.files.set(a.path, Buffer.from(a.contents, 'base64'))
    for (const d of input.fileChanges.deletions || []) state.files.delete(d.path)
    state.n++
    const message = `${input.message.headline}\n\n${input.message.body}`
    state.messages.push(message)
    write()
    if (commits) appendFileSync(`${resolve(out)}.commits`, `${oid()}\n${message}\n\n`)
    return { createCommitOnBranch: { commit: { oid: oid(), url: `file://${resolve(out)}` } } }
  }
  return { rest, graphql, asset: async () => null, state }
}

// offlineClients is the clients of the mode: { sourceClient, catalogClient }.
export function offlineClients(config) {
  return { sourceClient: sourceOf(config), catalogClient: catalogOf(config) }
}

// fromEnv reads INSTALL_ACTION_OFFLINE: the clients and the config, or null.
export function fromEnv(env = process.env) {
  const file = env.INSTALL_ACTION_OFFLINE
  if (!file) return null
  const base = dirname(resolve(file))
  const c = json(file)
  const at = (p) => (p ? resolve(base, p) : p)
  const config = {
    ...c,
    snapshots: at(c.snapshots),
    witnesses: at(c.witnesses),
    overlay: typeof c.overlay === 'string' ? json(at(c.overlay)) : c.overlay,
    // without from, the catalog is the one the runs before wrote to out
    from: at(c.from) || at(c.out),
    out: at(c.out),
  }
  if (config.from && config.out && statSync(config.from, { throwIfNoEntry: false }) && resolve(config.from) !== resolve(config.out) && !existsSync(config.out)) {
    cpSync(config.from, config.out, { recursive: true })
  }
  return { config, ...offlineClients(config) }
}
