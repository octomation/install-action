// install-action check, the command a catalog runs on its records, and the
// example catalog the package ships: the fixture release published by the
// action into a fake catalog, written to examples/catalog/ and kept current
// here (UPDATE_EXAMPLES=1 npm test rewrites it). Each broken variant of the
// example fails the check with one message.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { RefusedError } from '../scripts/artifacts.mjs'
import { VERSION } from '../scripts/action.mjs'
import { checkCatalog } from '../scripts/check.mjs'
import { render } from '../scripts/installer.mjs'
import { publish } from '../scripts/publish.mjs'
import { canonical } from '../scripts/record.mjs'
import { CATALOG, CONFIG, cue as realCue, DIST, FakeGitHub, fixtureModel, HUGS, gateVariable, scratch, SOURCE, SOURCE_ID, TAG, publishedFiles } from './fake.mjs'

const BIN = fileURLToPath(new URL('../bin/install-action.mjs', import.meta.url))
const EXAMPLE = fileURLToPath(new URL('../examples/catalog', import.meta.url))
const PUBLISHER = `octomation/install-action@v${VERSION}`

const releaseFiles = () => publishedFiles()

const gh = new FakeGitHub()
const API = await gh.listen()
after(() => gh.close())
const quiet = { log: () => {}, notice: () => {}, warn: () => {}, wait: async () => {} }

// the example: the fixture release under the names a catalog meets, in a
// showcase of the made-up family of the contract (hugs.json):
// - hello: the archives, published by this version of the action, contract
//   1 with the card of the repository, its icon and the links of the other
//   channels of the release as its neighbours;
// - hello-raw: the uploaded binaries, another layout, published by this
//   version from a repository with no description, homepage, topics or
//   license, and no README.md or icon at the tag, and no links: the card
//   null where it has no source
gh.release(SOURCE, TAG, releaseFiles())
// one repository with two installers: one key of the gate admits both
gh.variables = [gateVariable()]
const LINKS = [
  { type: 'brew', showcase: 'example/homebrew-tap', name: 'hello', tag: TAG, package: 'formula', service: false },
  { type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: TAG, notes: null, slogan: 'Says hello' },
]
// each publication may touch its own directory only
const publishAs = (name, ids, links = '') => ((gh.scope = new Set([name])), publish({ tag: TAG, callerRepository: SOURCE, catalog: CATALOG, name, ids, links, writtenBy: PUBLISHER }, { ...gh.clients(), ...quiet, now: () => new Date('2026-12-06T12:00:00Z') }))
gh.repo(SOURCE)
await publishAs('hello', ['hello'], JSON.stringify(LINKS))
gh.repo(SOURCE, { description: null, homepage: null, topics: [], license: null })
gh.tree(SOURCE, TAG, { '.goreleaser.yml': CONFIG })
await publishAs('hello-raw', ['raw'])
gh.repo(SOURCE)
gh.release(SOURCE, TAG, releaseFiles())
gh.scope = new Set(['hello'])
assert.deepEqual(gh.violations, [])
const published = new Map([...gh.head().files].filter(([p]) => p.startsWith('catalog/') || p.startsWith('history/') || p === 'hugs.json' || p === 'ownership.yml').map(([p, b]) => [p, Buffer.from(b)]))
assert.equal(published.get('hugs.json').toString('utf8'), HUGS)
// the gate that admits the publisher of both, an example of the variable:
// the check of a catalog does not read it
published.set('PUB_INSTALL.json', Buffer.from(`${JSON.stringify({ [SOURCE_ID]: SOURCE })}\n`))

const listTree = (dir, rel = '') =>
  readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listTree(dir, rel ? `${rel}/${e.name}` : e.name) : [rel ? `${rel}/${e.name}` : e.name])).sort()

test('examples/catalog is what this version of the action publishes for the fixture', () => {
  if (process.env.UPDATE_EXAMPLES === '1') {
    rmSync(EXAMPLE, { recursive: true, force: true })
    for (const [p, b] of published) {
      mkdirSync(join(EXAMPLE, p, '..'), { recursive: true })
      writeFileSync(join(EXAMPLE, p), b)
    }
  }
  let files
  try {
    files = listTree(EXAMPLE)
  } catch {
    files = []
  }
  const stale = 'examples/catalog is stale: UPDATE_EXAMPLES=1 npm test rewrites it'
  assert.deepEqual(files, [...published.keys()].sort(), stale)
  for (const [p, b] of published) assert.ok(readFileSync(join(EXAMPLE, p)).equals(b), `${p}: ${stale}`)
})

function spawnNode(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}
const check = (root, { args = [], env = {} } = {}) => spawnNode([BIN, 'check', '--root', root, ...args], { PATH: process.env.PATH, ...env })
const PASS = (n) => `${n} record(s): each a whole pair, each name of one repository\n`

test('the example catalog holds the cases a catalog meets: a card whole and bare, facts and no address', async () => {
  const record = (name) => JSON.parse(readFileSync(join(EXAMPLE, 'catalog', name, 'index.json'), 'utf8'))
  const [hello, raw] = ['hello', 'hello-raw'].map(record)
  assert.deepEqual([hello.schema, hello.type, hello.written_by], [1, 'install', PUBLISHER])
  assert.equal(hello.icon, 'icon.svg')
  assert.equal(hello.project.title, 'Hello', 'the heading of README.md')
  assert.deepStrictEqual(hello.neighbors, LINKS)
  assert.equal(raw.schema, 1)
  assert.notEqual(raw.layout, hello.layout)
  assert.equal(raw.icon, null)
  assert.deepEqual(raw.neighbors, [])
  const p = raw.project
  assert.deepEqual([p.title, p.description, p.emoji, p.about, p.url, p.kind, p.license], [null, null, null, null, null, null, null])
  const version = JSON.parse(readFileSync(join(EXAMPLE, 'history', 'hello', `${TAG}.json`), 'utf8'))
  assert.deepEqual([version.type, version.installer, version.notes, version.written_by], ['install', 'catalog/hello/install.sh', null, PUBLISHER])
  for (const f of listTree(EXAMPLE).filter((f) => f.endsWith('.json') && f !== 'hugs.json')) assert.doesNotMatch(readFileSync(join(EXAMPLE, f), 'utf8'), /install\.example\.org|curl -sSf|wget -qO-/, f)
  // what Hugs checks, the contract's own definitions, passes too
  const { vet, RECORD, VERSION: VERSION_DEF } = await import('../scripts/schema.mjs')
  const cue = await realCue()
  for (const f of listTree(EXAMPLE).filter((f) => /^catalog\/[^/]+\/index\.json$/.test(f))) assert.deepEqual(vet(cue, readFileSync(join(EXAMPLE, f)), RECORD), [], f)
  for (const f of listTree(EXAMPLE).filter((f) => /^history\/[^/]+\/v[^/]+\.json$/.test(f))) assert.deepEqual(vet(cue, readFileSync(join(EXAMPLE, f)), VERSION_DEF), [], f)
  assert.deepEqual(vet(cue, readFileSync(join(EXAMPLE, 'hugs.json')), '#Showcase'), [])
})

test('install-action check passes the example catalog', async () => {
  let r = await check(EXAMPLE)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, PASS(2))
  assert.equal(r.stderr, '')
  // the check takes no address: the pages are Hugs's
  r = await check(EXAMPLE, { args: ['--catalog-url', 'https://install.example.org'] })
  assert.equal(r.status, 2)
  // the check reads no gate: PUB_INSTALL admits publishers, publish reads
  // it; a value in the environment, broken or of the old form, changes
  // nothing
  for (const value of ['{', '{"hello": 1}', '']) {
    r = await check(EXAMPLE, { env: { PUB_INSTALL: value } })
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stdout, PASS(2))
  }
  // a catalog without records yet holds an empty ownership.yml; without it
  // the check fails
  const empty = scratch('empty-')
  r = await check(empty)
  assert.equal(r.status, 1)
  assert.equal(r.stderr, 'ownership.yml is missing; every showcase holds its names in it\n')
  writeFileSync(join(empty, 'ownership.yml'), '')
  r = await check(empty)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, PASS(0))
})

// broken returns a copy of the example, changed by fn(dir of hello)
function broken(fn) {
  const root = scratch('catalog-')
  cpSync(EXAMPLE, root, { recursive: true })
  fn(join(root, 'catalog', 'hello'), root)
  return root
}

test('install-action check fails each broken catalog with one message', async () => {
  const other = render(await fixtureModel(['raw']), { repository: SOURCE, name: 'hello', generator: PUBLISHER })
  const cases = [
    ['a stray file', (d) => writeFileSync(join(d, 'thumb.png'), 'png'), {}, /^catalog\/hello\/thumb\.png: a file the contract does not name; the directory holds index\.json and install\.sh, and icon\.svg when the record names it$/],
    ['a missing icon the record names', (d) => rmSync(join(d, 'icon.svg')), {}, /^catalog\/hello: no icon\.svg, which index\.json names$/],
    ['an icon the core rules refuse', (d) => writeFileSync(join(d, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>'), {}, /^catalog\/hello\/icon\.svg: not an icon a hub takes \(https:\/\/install-action\.octolab\.org\/hubs\/\): /],
    ['a stray directory', (d) => (mkdirSync(join(d, 'og')), writeFileSync(join(d, 'og', 'og.png'), 'x')), {}, /^catalog\/hello\/og\/og\.png: a file the contract does not name/],
    ['a missing installer', (d) => rmSync(join(d, 'install.sh')), {}, /^catalog\/hello: no install\.sh$/],
    ['an installer of another record', (d) => writeFileSync(join(d, 'install.sh'), other), {}, /^catalog\/hello\/install\.sh does not agree with index\.json: .*layout is /],
    ['a record the schema refuses', (d) => writeFileSync(join(d, 'index.json'), readFileSync(join(d, 'index.json'), 'utf8').replace('"script": "install.sh"', '"script": "dist/hello"')), {}, /^catalog\/hello\/index\.json does not pass #InstallRecord of schema\/hugs: /],
    ['a record whose since is later than its tag', (d) => {
      writeFileSync(join(d, 'index.json'), readFileSync(join(d, 'index.json'), 'utf8').replace('"since": "v1.2.3"', '"since": "v1.2.4"'))
      writeFileSync(join(d, 'install.sh'), readFileSync(join(d, 'install.sh'), 'utf8').replace("SINCE='v1.2.3'", "SINCE='v1.2.4'"))
    }, {}, /^catalog\/hello\/index\.json: since v1\.2\.4 is later than tag v1\.2\.3$/],
    ['a record in the directory of another name', (d, root) => {
      cpSync(d, join(root, 'catalog', 'hi'), { recursive: true })
      writeFileSync(join(root, 'ownership.yml'), readFileSync(join(root, 'ownership.yml'), 'utf8') + 'hi: {"1480960522": "octomation/hello"}\n')
    }, {}, /^catalog\/hi\/index\.json: the record of hello in the directory of hi$/],
    ['a file in catalog/', (d, root) => writeFileSync(join(root, 'catalog', 'README.md'), 'x'), {}, /^catalog\/README\.md: not a directory; catalog\/ holds one directory per name$/],
    // one name, one repository: the record and every file of its history
    // carry the repository_id of the name's line in ownership.yml
    ['a record of another repository than its line', (d) => {
      const r = JSON.parse(readFileSync(join(d, 'index.json'), 'utf8'))
      writeFileSync(join(d, 'index.json'), canonical({ ...r, repository_id: 987654321 }))
    }, {}, /^catalog\/hello\/index\.json: repository 987654321 does not hold hello; ownership\.yml gives it to octomation\/hello \(1480960522\)$/],
    ['a file of the history of another repository', (d, root) => {
      const file = join(root, 'history', 'hello', 'v1.2.2.json')
      const v = JSON.parse(readFileSync(join(root, 'history', 'hello', `${TAG}.json`), 'utf8'))
      writeFileSync(file, canonical({ ...v, tag: 'v1.2.2', repository_id: 987654321 }))
    }, {}, /^history\/hello\/v1\.2\.2\.json: repository 987654321 does not hold hello; ownership\.yml gives it to octomation\/hello \(1480960522\)$/],
    ['a name with records and no line', (d, root) => writeFileSync(join(root, 'ownership.yml'), 'hello: {"1480960522": "octomation/hello"}\n'), {}, /^hello-raw has records but no line in ownership\.yml$/],
    ['no ownership.yml', (d, root) => rmSync(join(root, 'ownership.yml')), {}, /^ownership\.yml is missing; every showcase holds its names in it$/],
    ['a line out of order', (d, root) => writeFileSync(join(root, 'ownership.yml'), 'hello-raw: {"1480960522": "octomation/hello"}\nhello: {"1480960522": "octomation/hello"}\n'), {}, /^ownership\.yml:2: hello is out of order; lines are sorted by name$/],
    ['a name twice', (d, root) => writeFileSync(join(root, 'ownership.yml'), 'hello: {"1480960522": "octomation/hello"}\nhello: {"1480960522": "octomation/hello"}\n'), {}, /^ownership\.yml:2: hello appears twice$/],
    ['a line of another form', (d, root) => writeFileSync(join(root, 'ownership.yml'), '# names\nhello: {"1480960522": "octomation/hello"}\n'), {}, /^ownership\.yml:1: expected <name>: \{"<repository id>": "owner\/repo"\}$/],
    ['no final newline', (d, root) => writeFileSync(join(root, 'ownership.yml'), readFileSync(join(root, 'ownership.yml'), 'utf8').trimEnd()), {}, /^ownership\.yml:2: expected <name>: \{"<repository id>": "owner\/repo"\}$/],
    ['a card of the previous contract', (d) => {
      const { type, written_by: publisher, neighbors, ...r } = JSON.parse(readFileSync(join(d, 'index.json'), 'utf8'))
      writeFileSync(join(d, 'index.json'), canonical({ ...r, publisher, link: { url: 'https://install.example.org/catalog/hello/', install: [] } }))
    }, {}, /^catalog\/hello\/index\.json: data of the previous contract: publish it again with an action of the new contract \(install-action v0\.3\.4 or later\), once the showcase has moved to it$/],
    ['a file of a version of the previous contract', (d, root) => {
      const file = join(root, 'history', 'hello', `${TAG}.json`)
      const v = JSON.parse(readFileSync(file, 'utf8'))
      writeFileSync(file, canonical({ ...v, install: [{ id: 'curl', command: 'curl -sSf https://install.example.org/hello | sh -s -- -b ~/.local/bin v1.2.3' }] }))
    }, {}, /^history\/hello\/v1\.2\.3\.json: data of the previous contract: publish it again with an action of the new contract/],
    ['a file of a version the schema refuses', (d, root) => {
      const file = join(root, 'history', 'hello', `${TAG}.json`)
      writeFileSync(file, canonical({ ...JSON.parse(readFileSync(file, 'utf8')), installer: 'dist/hello' }))
    }, {}, /^history\/hello\/v1\.2\.3\.json does not pass #InstallVersion of schema\/hugs: /],
    ['a file of a version that does not agree with the card', (d, root) => {
      const file = join(root, 'history', 'hello', `${TAG}.json`)
      writeFileSync(file, canonical({ ...JSON.parse(readFileSync(file, 'utf8')), written_by: 'manual' }))
    }, {}, /^history\/hello\/v1\.2\.3\.json does not agree with the record: written_by$/],
  ]
  for (const [what, fn, o, re] of cases) {
    const r = await check(broken(fn), o)
    assert.equal(r.status, 1, `${what}: ${r.stdout}`)
    // one problem; a warning about the history of a copied record may come along
    const lines = r.stderr.trimEnd().split('\n').filter((l) => !l.startsWith('warning: history/'))
    assert.equal(lines.length, 1, `${what}: ${r.stderr}`)
    assert.match(lines[0], re, what)
  }
})

test('install-action check: a file of the history of another repository than the line, beside a record the schema refuses, is told too', async () => {
  const root = broken((d, root) => {
    writeFileSync(join(d, 'index.json'), readFileSync(join(d, 'index.json'), 'utf8').replace('"script": "install.sh"', '"script": "dist/hello"'))
    const v = JSON.parse(readFileSync(join(root, 'history', 'hello', `${TAG}.json`), 'utf8'))
    writeFileSync(join(root, 'history', 'hello', 'v1.2.4.json'), canonical({ ...v, tag: 'v1.2.4', repository_id: 987654321 }))
  })
  const r = await check(root)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^catalog\/hello\/index\.json does not pass #InstallRecord of schema\/hugs: /m)
  assert.match(r.stderr, /^history\/hello\/v1\.2\.4\.json: repository 987654321 does not hold hello; ownership\.yml gives it to octomation\/hello \(1480960522\)$/m)
})

test('install-action check: a line without records reserves a name; the gate in the environment changes nothing of it', async () => {
  const root = broken((d, root) => writeFileSync(join(root, 'ownership.yml'), readFileSync(join(root, 'ownership.yml'), 'utf8') + 'reserved: {"42": "example/reserved"}\n'))
  const r = await check(root, { env: { PUB_INSTALL: '{}' } })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, PASS(2))
})

test('install-action check: usage', async () => {
  // the gate left the check: --gate is an unknown option now
  let r = await spawnNode([BIN, 'check', '--gate', 'required'], { PATH: process.env.PATH })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /Unknown option '--gate'/)
  r = await spawnNode([BIN, 'check', '--bogus'], { PATH: process.env.PATH })
  assert.equal(r.status, 2)
  r = await spawnNode([BIN, '--help'], { PATH: process.env.PATH })
  assert.match(r.stdout, /^ {7}install-action check \[--root DIR\]$/m)
  assert.doesNotMatch(r.stdout, /--gate/)
  assert.doesNotMatch(r.stdout, /rewrite|catalog-url/)
  r = await spawnNode([BIN, 'rewrite', '--root', '.'], { PATH: process.env.PATH })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /^unknown command rewrite$/m)
})

test('checkCatalog is the function the command runs', async () => {
  const { records, problems } = await checkCatalog({ root: EXAMPLE, env: {} })
  assert.equal(records, 2)
  assert.deepEqual(problems, [])
})

test('publish runs the check on the directory as its commit leaves it, and writes nothing it fails', async () => {
  // a cue that takes the record once, when publish builds it, and refuses
  // it after, when the check of the directory vets it again
  const dir = scratch('cue-')
  const cue = join(dir, 'cue')
  writeFileSync(cue, `#!/bin/sh\n[ "$1" = export ] && exec '${await realCue()}' "$@"\nif [ -e "${dir}/once" ]; then echo "#InstallRecord.layout: invalid value" >&2; exit 1; fi\n: >"${dir}/once"\n`, { mode: 0o755 })
  gh.commits.splice(1)
  const commits = gh.commits.length
  await assert.rejects(
    publish({ tag: TAG, callerRepository: SOURCE, catalog: CATALOG, ids: ['hello'], writtenBy: PUBLISHER }, { ...gh.clients(), ...quiet, cue: async () => cue }),
    (err) => err instanceof RefusedError && err.message === 'catalog/hello would not pass install-action check after this commit:\ncatalog/hello/index.json does not pass #InstallRecord of schema/hugs: #InstallRecord.layout: invalid value',
  )
  assert.equal(gh.commits.length, commits)
  assert.deepEqual(gh.violations, [])
})

test('an installer downloads from the repository of its record, or GitHub confirms it is the same one', async () => {
  const env = (o = {}) => ({ PATH: process.env.PATH, GITHUB_API_URL: API, ...o })
  const spawnCheck = (root, o) => spawnNode([BIN, 'check', '--root', root], env(o))
  // a record of the new name next to an installer of the old one (as the
  // describe of v0.3 left them): install.sh downloads from the old name,
  // which GitHub still answers with the same id
  const renamed = broken((d) => {
    const r = JSON.parse(readFileSync(join(d, 'index.json'), 'utf8'))
    r.repository = 'octolab/hello'
    r.links.release = `https://github.com/octolab/hello/releases/tag/${r.tag}`
    writeFileSync(join(d, 'index.json'), canonical(r))
    const file = join(d, '../../history/hello', `${r.tag}.json`)
    const v = JSON.parse(readFileSync(file, 'utf8'))
    v.links.release = r.links.release
    writeFileSync(file, canonical(v))
  })
  gh.repo(SOURCE)
  let r = await spawnCheck(renamed)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /^warning: catalog\/hello\/install\.sh downloads from octomation\/hello, the name of repository \d+ at its publication, now octolab\/hello; GitHub confirms they are one repository/m)
  // an installer that downloads from another repository: refused
  const foreign = broken((d) => writeFileSync(join(d, 'install.sh'), readFileSync(join(d, 'install.sh'), 'utf8').replace("OWNER='octomation'", "OWNER='evil'")))
  gh.repo('evil/hello', { id: 987654321 })
  r = await spawnCheck(foreign)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^catalog\/hello\/install\.sh does not agree with index\.json: install\.sh downloads from evil\/hello, index\.json is of octomation\/hello \(repository \d+\), and evil\/hello is another repository on GitHub$/m)
  // no such repository, and no network: refused, not a warning
  gh.repos.delete('evil/hello')
  r = await spawnCheck(foreign)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /and GitHub has no repository evil\/hello$/m)
  r = await spawnCheck(foreign, { GITHUB_API_URL: 'http://127.0.0.1:1' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /and GitHub could not confirm they are one repository: GET http:\/\/127\.0\.0\.1:1\/repos\/evil\/hello: /m)
  // the token of GITHUB_TOKEN or GH_TOKEN goes to the API
  gh.requests.length = 0
  await spawnCheck(renamed, { GH_TOKEN: 'gh-token' })
  assert.ok(gh.requests.some((q) => q.url === `/repos/${SOURCE}` && q.authorization === 'Bearer gh-token'))
})
