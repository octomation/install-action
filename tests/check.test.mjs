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
import { CATALOG, CONFIG, cue as realCue, DIST, FakeGitHub, fixtureModel, registry, scratch, SOURCE, SOURCE_ID, TAG, publishedFiles } from './fake.mjs'

const BIN = fileURLToPath(new URL('../bin/install-action.mjs', import.meta.url))
const EXAMPLE = fileURLToPath(new URL('../examples/catalog', import.meta.url))
const PUBLISHER = `octomation/install-action@v${VERSION}`

const releaseFiles = () => publishedFiles()

const gh = new FakeGitHub()
const API = await gh.listen()
after(() => gh.close())
const quiet = { log: () => {}, notice: () => {}, warn: () => {}, wait: async () => {} }

// the example: the fixture release under the names a catalog meets:
// - hello: the archives, published by this version of the action, schema 1
//   with the card of the repository, its icon and its link;
// - hello-raw: the uploaded binaries, another layout, published by this
//   version from a repository with no description, homepage, topics or
//   license, and no README.md or icon at the tag: the card null where it has
//   no source, the link all the same
gh.release(SOURCE, TAG, releaseFiles())
gh.variables = [registry({ hello: SOURCE_ID, 'hello-raw': SOURCE_ID })]
// each publication may touch its own directory only
const SITE = 'https://install.octolab.org'
const publishAs = (name, ids) => ((gh.scope = new Set([name])), publish({ tag: TAG, callerRepository: SOURCE, catalog: CATALOG, catalogUrl: SITE, name, ids, publisher: PUBLISHER }, { ...gh.clients(), ...quiet, now: () => new Date('2026-12-06T12:00:00Z') }))
gh.repo(SOURCE)
await publishAs('hello', ['hello'])
gh.repo(SOURCE, { description: null, homepage: null, topics: [], license: null })
gh.tree(SOURCE, TAG, { '.goreleaser.yml': CONFIG })
await publishAs('hello-raw', ['raw'])
gh.repo(SOURCE)
gh.release(SOURCE, TAG, releaseFiles())
gh.scope = new Set(['hello'])
assert.deepEqual(gh.violations, [])
const published = new Map([...gh.head().files].filter(([p]) => p.startsWith('catalog/') || p.startsWith('history/')).map(([p, b]) => [p, Buffer.from(b)]))
published.set('PUB_INSTALL.json', Buffer.from(`${JSON.stringify({ hello: SOURCE_ID, 'hello-raw': SOURCE_ID })}\n`))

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
const gate = () => readFileSync(join(EXAMPLE, 'PUB_INSTALL.json'), 'utf8').trim()
const check = (root, { gate: value = gate(), args = ['--gate', 'required', '--catalog-url', SITE] } = {}) =>
  spawnNode([BIN, 'check', '--root', root, ...args], { PATH: process.env.PATH, ...(value !== null && { PUB_INSTALL: value }) })

test('the example catalog holds the cases a catalog meets: a card whole and bare, each with its link', () => {
  const record = (name) => JSON.parse(readFileSync(join(EXAMPLE, 'catalog', name, 'index.json'), 'utf8'))
  const [hello, raw] = ['hello', 'hello-raw'].map(record)
  assert.equal(hello.schema, 1)
  assert.equal(hello.icon, 'icon.svg')
  assert.equal(hello.project.title, 'Hello', 'the heading of README.md')
  assert.equal(raw.schema, 1)
  assert.notEqual(raw.layout, hello.layout)
  assert.equal(raw.icon, null)
  const p = raw.project
  assert.deepEqual([p.title, p.description, p.emoji, p.about, p.url, p.kind, p.license], [null, null, null, null, null, null, null])
  assert.deepStrictEqual(raw.link, {
    url: `${SITE}/catalog/hello-raw/`,
    install: [
      { id: 'curl', command: `curl -sSf ${SITE}/hello-raw | sh -s -- -b ~/.local/bin` },
      { id: 'wget', command: `wget -qO- ${SITE}/hello-raw | sh -s -- -b ~/.local/bin` },
    ],
  })
  const version = JSON.parse(readFileSync(join(EXAMPLE, 'history', 'hello', `${TAG}.json`), 'utf8'))
  assert.deepStrictEqual(version.install, [
    { id: 'curl', command: `curl -sSf ${SITE}/hello | sh -s -- -b ~/.local/bin ${TAG}` },
    { id: 'wget', command: `wget -qO- ${SITE}/hello | sh -s -- -b ~/.local/bin ${TAG}` },
  ])
})

test('install-action check passes the example catalog', async () => {
  let r = await check(EXAMPLE)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, '2 record(s): each a whole pair, admitted by PUB_INSTALL\n')
  assert.equal(r.stderr, '')
  // the site of the links, when the catalog names it
  r = await check(EXAMPLE, { args: ['--gate', 'required', '--catalog-url', `${SITE}/`] })
  assert.equal(r.status, 0, r.stderr)
  r = await check(EXAMPLE, { args: ['--catalog-url', 'https://get.example.org'] })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^catalog\/hello\/index\.json: link\.url is of https:\/\/install\.octolab\.org, and the catalog is served at https:\/\/get\.example\.org; publish hello again, or rewrite the cards: install-action rewrite --root \. --catalog-url https:\/\/get\.example\.org$/m)
  r = await check(EXAMPLE, { args: ['--catalog-url', 'http://get.example.org'] })
  assert.equal(r.status, 2)
  // without the gate, unless it is required, the line says what was skipped;
  // an empty PUB_INSTALL is the same as none
  const skipped = '2 record(s): each a whole pair; their admission is not checked: PUB_INSTALL is not set, and --gate required makes that a failure\n'
  r = await check(EXAMPLE, { gate: null, args: [] })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, skipped)
  r = await check(EXAMPLE, { gate: '', args: [] })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, skipped)
  r = await check(EXAMPLE, { gate: '' })
  assert.equal(r.status, 1)
  r = await check(EXAMPLE, { gate: null })
  assert.equal(r.status, 1)
  assert.equal(r.stderr, 'PUB_INSTALL is not set: --gate required checks every record against it\n')
  // a catalog without records yet
  r = await check(scratch('empty-'))
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, '0 record(s): each a whole pair, admitted by PUB_INSTALL\n')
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
    ['an icon of 2.6 no more', (d) => writeFileSync(join(d, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>'), {}, /^catalog\/hello\/icon\.svg: not an icon a hub takes \(https:\/\/install-action\.octolab\.org\/hubs\/\): /],
    ['a stray directory', (d) => (mkdirSync(join(d, 'og')), writeFileSync(join(d, 'og', 'og.png'), 'x')), {}, /^catalog\/hello\/og\/og\.png: a file the contract does not name/],
    ['a missing installer', (d) => rmSync(join(d, 'install.sh')), {}, /^catalog\/hello: no install\.sh$/],
    ['an installer of another record', (d) => writeFileSync(join(d, 'install.sh'), other), {}, /^catalog\/hello\/install\.sh does not agree with index\.json: .*layout is /],
    ['a record the schema refuses', (d) => writeFileSync(join(d, 'index.json'), readFileSync(join(d, 'index.json'), 'utf8').replace('"script": "install.sh"', '"script": "dist/hello"')), {}, /^catalog\/hello\/index\.json does not pass schema\/install\.cue: /],
    ['a record whose since is later than its tag', (d) => {
      writeFileSync(join(d, 'index.json'), readFileSync(join(d, 'index.json'), 'utf8').replace('"since": "v1.2.3"', '"since": "v1.2.4"'))
      writeFileSync(join(d, 'install.sh'), readFileSync(join(d, 'install.sh'), 'utf8').replace("SINCE='v1.2.3'", "SINCE='v1.2.4'"))
    }, {}, /^catalog\/hello\/index\.json: since v1\.2\.4 is later than tag v1\.2\.3$/],
    ['a record in the directory of another name', (d, root) => cpSync(d, join(root, 'catalog', 'hi'), { recursive: true }), { gate: JSON.stringify({ hello: SOURCE_ID, 'hello-raw': SOURCE_ID, hi: SOURCE_ID }) }, /^catalog\/hi\/index\.json: the record of hello in the directory of hi$/],
    ['a file in catalog/', (d, root) => writeFileSync(join(root, 'catalog', 'README.md'), 'x'), {}, /^catalog\/README\.md: not a directory; catalog\/ holds one directory per name$/],
    ['a name not admitted', () => {}, { gate: JSON.stringify({ 'hello-raw': SOURCE_ID, other: 987654321 }) }, /^catalog\/hello: PUB_INSTALL does not admit hello$/],
    ['a name admitted for another id', () => {}, { gate: JSON.stringify({ hello: 987654321, 'hello-raw': SOURCE_ID }) }, new RegExp(`^catalog/hello: PUB_INSTALL admits hello for another repository; the record is of octomation/hello \\(repository ${SOURCE_ID}\\)$`)],
    ['a broken PUB_INSTALL', () => {}, { gate: '{' }, /^PUB_INSTALL is not valid JSON$/],
    ['a card of schema 2', (d) => {
      const { link, ...r } = JSON.parse(readFileSync(join(d, 'index.json'), 'utf8'))
      writeFileSync(join(d, 'index.json'), canonical({ ...r, schema: 2 }))
    }, {}, /^catalog\/hello\/index\.json: a card of schema 2, which install-action v0\.3\.1 to v0\.3\.2 wrote; the card is schema 1 now, with its link: publish hello again, or rewrite the cards: install-action rewrite --root \. --catalog-url /],
    ['a link of another rule', (d) => {
      const r = JSON.parse(readFileSync(join(d, 'index.json'), 'utf8'))
      // of the form the schema takes, of another name
      r.link.install[1].command = r.link.install[1].command.replace('/hello ', '/hello-raw ')
      writeFileSync(join(d, 'index.json'), canonical(r))
    }, {}, /^catalog\/hello\/index\.json: link\.install is not what the rule of addresses gives for hello at https:\/\/install\.octolab\.org, /],
    ['links of two sites', (d, root) => {
      const file = join(root, 'catalog', 'hello-raw', 'index.json')
      const r = JSON.parse(readFileSync(file, 'utf8'))
      r.link = { url: 'https://get.example.org/catalog/hello-raw/', install: r.link.install.map((w) => ({ ...w, command: w.command.replace(SITE, 'https://get.example.org') })) }
      writeFileSync(file, canonical(r))
      const v = join(root, 'history', 'hello-raw', `${TAG}.json`)
      writeFileSync(v, readFileSync(v, 'utf8').replaceAll(SITE, 'https://get.example.org'))
    }, { args: [] }, /^the links of the cards are of 2 sites, and a catalog is served at one: https:\/\/install\.octolab\.org \(hello\); https:\/\/get\.example\.org \(hello-raw\); rewrite the cards with the catalog's address: install-action rewrite --root \. --catalog-url <catalog-url>$/],
    ['a card of another site than --catalog-url, named once', (d, root) => {
      const file = join(root, 'catalog', 'hello-raw', 'index.json')
      const r = JSON.parse(readFileSync(file, 'utf8'))
      r.link = { url: 'https://get.example.org/catalog/hello-raw/', install: r.link.install.map((w) => ({ ...w, command: w.command.replace(SITE, 'https://get.example.org') })) }
      writeFileSync(file, canonical(r))
      const v = join(root, 'history', 'hello-raw', `${TAG}.json`)
      writeFileSync(v, readFileSync(v, 'utf8').replaceAll(SITE, 'https://get.example.org'))
    }, {}, /^catalog\/hello-raw\/index\.json: link\.url is of https:\/\/get\.example\.org, and the catalog is served at https:\/\/install\.octolab\.org; publish hello-raw again, or rewrite the cards: install-action rewrite --root \. --catalog-url https:\/\/install\.octolab\.org$/],
    ['a file of a version without install', (d, root) => {
      const file = join(root, 'history', 'hello', `${TAG}.json`)
      const { install, ...v } = JSON.parse(readFileSync(file, 'utf8'))
      writeFileSync(file, canonical(v))
    }, {}, /^history\/hello\/v1\.2\.3\.json: no install, the commands that install v1\.2\.3, which the file of a version carries since install-action v0\.3\.3: publish v1\.2\.3 again, or rewrite the files: install-action rewrite --root \. --catalog-url https:\/\/install\.octolab\.org$/],
    ['a file of a version whose install is of another installer', (d, root) => {
      const file = join(root, 'history', 'hello', `${TAG}.json`)
      const v = JSON.parse(readFileSync(file, 'utf8'))
      // of the form the schema takes, of another installer
      v.install = v.install.map((w) => ({ ...w, command: w.command.replace('/hello ', '/hello-raw ') }))
      writeFileSync(file, canonical(v))
    }, {}, /^history\/hello\/v1\.2\.3\.json: install is not what the rule of addresses gives for catalog\/hello\/install\.sh and v1\.2\.3 at https:\/\/install\.octolab\.org, /],
  ]
  for (const [what, fn, o, re] of cases) {
    const r = await check(broken(fn), o)
    assert.equal(r.status, 1, `${what}: ${r.stdout}`)
    // one problem; a warning about the history of a copied record may come along
    const lines = r.stderr.trimEnd().split('\n').filter((l) => !l.startsWith('warning: history/'))
    assert.equal(lines.length, 1, `${what}: ${r.stderr}`)
    assert.match(lines[0], re, what)
    // a message never shows a value of the variable
    if (o.gate && o.gate !== '{') for (const id of Object.values(JSON.parse(o.gate))) if (id !== SOURCE_ID) assert.ok(!r.stderr.includes(String(id)), `${what}: ${r.stderr}`)
  }
  // another name in PUB_INSTALL is no problem of this catalog
  const r = await check(EXAMPLE, { gate: JSON.stringify({ hello: SOURCE_ID, 'hello-raw': SOURCE_ID, other: 1 }) })
  assert.equal(r.status, 0, r.stderr)
})

test('install-action check: usage', async () => {
  let r = await spawnNode([BIN, 'check', '--gate', 'optional'], { PATH: process.env.PATH })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /^--gate takes required, not optional$/m)
  r = await spawnNode([BIN, 'check', '--bogus'], { PATH: process.env.PATH })
  assert.equal(r.status, 2)
  r = await spawnNode([BIN, '--help'], { PATH: process.env.PATH })
  assert.match(r.stdout, /^ {7}install-action check \[--root DIR\] \[--gate required\] \[--catalog-url URL\]$/m)
  assert.match(r.stdout, /^ {7}install-action rewrite --catalog-url URL \[--root DIR\]$/m)
})

test('checkCatalog is the function the command runs', async () => {
  const { records, problems } = await checkCatalog({ root: EXAMPLE, gate: 'required', env: { PUB_INSTALL: gate() } })
  assert.equal(records, 2)
  assert.deepEqual(problems, [])
})

test('publish runs the check on the directory as its commit leaves it, and writes nothing it fails', async () => {
  // a cue that takes the record once, when publish builds it, and refuses
  // it after, when the check of the directory vets it again
  const dir = scratch('cue-')
  const cue = join(dir, 'cue')
  writeFileSync(cue, `#!/bin/sh\n[ "$1" = export ] && exec '${await realCue()}' "$@"\nif [ -e "${dir}/once" ]; then echo "#Record.layout: invalid value" >&2; exit 1; fi\n: >"${dir}/once"\n`, { mode: 0o755 })
  gh.commits.splice(1)
  const commits = gh.commits.length
  await assert.rejects(
    publish({ tag: TAG, callerRepository: SOURCE, catalog: CATALOG, catalogUrl: SITE, ids: ['hello'], publisher: PUBLISHER }, { ...gh.clients(), ...quiet, cue: async () => cue }),
    (err) => err instanceof RefusedError && err.message === 'catalog/hello would not pass install-action check after this commit:\ncatalog/hello/index.json does not pass schema/install.cue: #Record.layout: invalid value',
  )
  assert.equal(gh.commits.length, commits)
  assert.deepEqual(gh.violations, [])
})

test('an installer downloads from the repository of its record, or GitHub confirms it is the same one', async () => {
  const env = (o = {}) => ({ PATH: process.env.PATH, PUB_INSTALL: gate(), GITHUB_API_URL: API, ...o })
  const spawnCheck = (root, o) => spawnNode([BIN, 'check', '--root', root, '--gate', 'required', '--catalog-url', SITE], env(o))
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
