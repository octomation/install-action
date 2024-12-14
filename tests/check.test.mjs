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

import { readDist, RefusedError, releaseModel } from '../scripts/artifacts.mjs'
import { VERSION } from '../scripts/action.mjs'
import { checkCatalog } from '../scripts/check.mjs'
import { render } from '../scripts/installer.mjs'
import { publish } from '../scripts/publish.mjs'
import { CATALOG, DIST, FakeGitHub, registry, scratch, SOURCE, SOURCE_ID, TAG } from './fake.mjs'

const BIN = fileURLToPath(new URL('../bin/install-action.mjs', import.meta.url))
const EXAMPLE = fileURLToPath(new URL('../examples/catalog', import.meta.url))
const PUBLISHER = `octomation/install-action@v${VERSION}`

const releaseFiles = () => {
  const artifacts = JSON.parse(readFileSync(join(DIST, 'artifacts.json'), 'utf8'))
  const files = new Map()
  for (const a of artifacts) if (a.type === 'Archive' || a.type === 'Checksum' || a.extra?.Format === 'binary') files.set(a.name, Buffer.from(''))
  for (const f of ['metadata.json', 'artifacts.json']) files.set(f, readFileSync(join(DIST, f)))
  return files
}

const gh = new FakeGitHub()
await gh.listen()
after(() => gh.close())
const quiet = { log: () => {}, notice: () => {}, warn: () => {}, wait: async () => {} }

// the example: the fixture release, published by this version of the action
gh.release(SOURCE, TAG, releaseFiles())
gh.repo(SOURCE)
gh.variables = [registry()]
await publish({ sourceTag: TAG, callerRepository: SOURCE, catalog: CATALOG, ids: ['hello'], publisher: PUBLISHER }, { ...gh.clients(), ...quiet })
const published = new Map([...gh.head().files].filter(([p]) => p.startsWith('catalog/')).map(([p, b]) => [p, Buffer.from(b)]))
published.set('PUB_INSTALL.json', Buffer.from(`${JSON.stringify({ hello: SOURCE_ID })}\n`))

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
const check = (root, { gate: value = gate(), args = ['--gate', 'required'] } = {}) =>
  spawnNode([BIN, 'check', '--root', root, ...args], { PATH: process.env.PATH, ...(value !== null && { PUB_INSTALL: value }) })

test('install-action check passes the example catalog', async () => {
  let r = await check(EXAMPLE)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, '1 record(s): each a whole pair, admitted by PUB_INSTALL\n')
  assert.equal(r.stderr, '')
  // without the gate, unless it is required
  r = await check(EXAMPLE, { gate: null, args: [] })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, '1 record(s): each a whole pair\n')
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
  const other = render(releaseModel(readDist(DIST), { ids: ['raw'] }), { repository: SOURCE, name: 'hello', generator: PUBLISHER })
  const cases = [
    ['a stray file', (d) => writeFileSync(join(d, 'icon.svg'), '<svg/>'), {}, /^catalog\/hello\/icon\.svg: a file the contract does not name; the directory holds index\.json and install\.sh only$/],
    ['a stray directory', (d) => (mkdirSync(join(d, 'og')), writeFileSync(join(d, 'og', 'og.png'), 'x')), {}, /^catalog\/hello\/og\/og\.png: a file the contract does not name/],
    ['a missing installer', (d) => rmSync(join(d, 'install.sh')), {}, /^catalog\/hello: no install\.sh$/],
    ['an installer of another record', (d) => writeFileSync(join(d, 'install.sh'), other), {}, /^catalog\/hello\/install\.sh does not agree with index\.json: .*layout is /],
    ['a record the schema refuses', (d) => writeFileSync(join(d, 'index.json'), readFileSync(join(d, 'index.json'), 'utf8').replace('"script": "install.sh"', '"script": "dist/hello"')), {}, /^catalog\/hello\/index\.json does not pass schema\/install\.cue: /],
    ['a record whose since is later than its tag', (d) => {
      writeFileSync(join(d, 'index.json'), readFileSync(join(d, 'index.json'), 'utf8').replace('"since": "v1.2.3"', '"since": "v1.2.4"'))
      writeFileSync(join(d, 'install.sh'), readFileSync(join(d, 'install.sh'), 'utf8').replace("SINCE='v1.2.3'", "SINCE='v1.2.4'"))
    }, {}, /^catalog\/hello\/index\.json: since v1\.2\.4 is later than tag v1\.2\.3$/],
    ['a record in the directory of another name', (d, root) => cpSync(d, join(root, 'catalog', 'hi'), { recursive: true }), { gate: JSON.stringify({ hello: SOURCE_ID, hi: SOURCE_ID }) }, /^catalog\/hi\/index\.json: the record of hello in the directory of hi$/],
    ['a file in catalog/', (d, root) => writeFileSync(join(root, 'catalog', 'README.md'), 'x'), {}, /^catalog\/README\.md: not a directory; catalog\/ holds one directory per name$/],
    ['a name not admitted', () => {}, { gate: JSON.stringify({ other: 987654321 }) }, /^catalog\/hello: PUB_INSTALL does not admit hello$/],
    ['a name admitted for another id', () => {}, { gate: JSON.stringify({ hello: 987654321 }) }, new RegExp(`^catalog/hello: PUB_INSTALL admits hello for another repository; the record is of octomation/hello \\(repository ${SOURCE_ID}\\)$`)],
    ['a broken PUB_INSTALL', () => {}, { gate: '{' }, /^PUB_INSTALL is not valid JSON$/],
  ]
  for (const [what, fn, o, re] of cases) {
    const r = await check(broken(fn), o)
    assert.equal(r.status, 1, `${what}: ${r.stdout}`)
    const lines = r.stderr.trimEnd().split('\n')
    assert.equal(lines.length, 1, `${what}: ${r.stderr}`)
    assert.match(lines[0], re, what)
    // a message never shows a value of the variable
    if (o.gate && o.gate !== '{') for (const id of Object.values(JSON.parse(o.gate))) if (id !== SOURCE_ID) assert.ok(!r.stderr.includes(String(id)), `${what}: ${r.stderr}`)
  }
  // a record written by hand needs no admission
  const manual = broken((d) => writeFileSync(join(d, 'index.json'), readFileSync(join(d, 'index.json'), 'utf8').replace(`"publisher": "${PUBLISHER}"`, '"publisher": "manual"')))
  const r = await check(manual, { gate: JSON.stringify({ other: 1 }) })
  assert.equal(r.status, 0, r.stderr)
})

test('install-action check: usage', async () => {
  let r = await spawnNode([BIN, 'check', '--gate', 'optional'], { PATH: process.env.PATH })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /^--gate takes required, not optional$/m)
  r = await spawnNode([BIN, 'check', '--bogus'], { PATH: process.env.PATH })
  assert.equal(r.status, 2)
  r = await spawnNode([BIN, '--help'], { PATH: process.env.PATH })
  assert.match(r.stdout, /^ {7}install-action check \[--root DIR\] \[--gate required\]$/m)
})

test('checkCatalog is the function the command runs', async () => {
  const { records, problems } = await checkCatalog({ root: EXAMPLE, gate: 'required', env: { PUB_INSTALL: gate() } })
  assert.equal(records, 1)
  assert.deepEqual(problems, [])
})

test('publish runs the check on the directory as its commit leaves it, and writes nothing it fails', async () => {
  // a cue that takes the record once, when publish builds it, and refuses
  // it after, when the check of the directory vets it again
  const dir = scratch('cue-')
  const cue = join(dir, 'cue')
  writeFileSync(cue, `#!/bin/sh\nif [ -e "${dir}/once" ]; then echo "#Record.layout: invalid value" >&2; exit 1; fi\n: >"${dir}/once"\n`, { mode: 0o755 })
  gh.commits.splice(1)
  const commits = gh.commits.length
  await assert.rejects(
    publish({ sourceTag: TAG, callerRepository: SOURCE, catalog: CATALOG, ids: ['hello'], publisher: PUBLISHER }, { ...gh.clients(), ...quiet, cue: async () => cue }),
    (err) => err instanceof RefusedError && err.message === 'catalog/hello would not pass install-action check after this commit:\ncatalog/hello/index.json does not pass schema/install.cue: #Record.layout: invalid value',
  )
  assert.equal(gh.commits.length, commits)
  assert.deepEqual(gh.violations, [])
})
