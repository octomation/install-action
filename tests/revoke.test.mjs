// revoke of the skill, run on a local copy of a hub with a
// fake GitHub: the variable leaves first, then one commit deletes the
// record and the history after the check of the hub; a second run does
// nothing; a value of the variable is never printed.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { scratch } from './fake.mjs'
import { GATE, publishAll } from './hub.mjs'

const REVOKE = fileURLToPath(new URL('../skills/install-action/scripts/revoke.mjs', import.meta.url))
const BIN = fileURLToPath(new URL('../bin/install-action.mjs', import.meta.url))

// the fake GitHub: the organization variable PUB_INSTALL, and every request
let value = null
const requests = []
const server = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    requests.push({ method: req.method, url: req.url, body })
    if (req.url !== '/orgs/octolab/actions/variables/PUB_INSTALL') return res.writeHead(404).end('{}')
    if (req.method === 'GET') return value === null ? res.writeHead(404).end('{}') : res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name: 'PUB_INSTALL', value }))
    if (req.method === 'PATCH') {
      value = JSON.parse(body).value
      return res.writeHead(204).end()
    }
    res.writeHead(405).end()
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
after(() => server.close())
const API = `http://127.0.0.1:${server.address().port}`

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim()
let remoteRoot = null
const run = (args) =>
  new Promise((resolve) => {
    const p = spawn(process.execPath, [REVOKE, ...(args.includes('--hub-repository') || args.includes('--no-hub') ? args.filter((a) => a !== '--no-hub') : [...args, '--hub-repository', 'octolab/install'])], { env: { PATH: process.env.PATH, HOME: process.env.HOME, GITHUB_API_URL: API, GH_TOKEN: 'owner-token', INSTALL_ACTION_BIN: BIN, REVOKE_REMOTE_ROOT: remoteRoot } })
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d))
    p.on('close', (status) => resolve({ status, out }))
  })

test('revoke: the clone must be of the hub on github.com, both ways', async () => {
  const { isHub } = await import('../skills/install-action/scripts/revoke.mjs')
  for (const u of ['https://github.com/octolab/install.git', 'https://github.com/octolab/install', 'git@github.com:octolab/install.git', 'ssh://git@github.com/octolab/install.git']) assert.ok(isHub(u, 'octolab/install', {}), u)
  for (const u of ['git@gitlab.com:octolab/install.git', 'https://github.com/fork/install.git', 'https://evil.example/github.com/octolab/install.git', '/tmp/octolab/install.git']) assert.ok(!isHub(u, 'octolab/install', {}), u)
})

test('revoke: the variable first, then one commit after the check; dry run writes nothing; a second run does nothing', async () => {
  // a hub of four records with their history, as publish writes it
  const root = scratch('revoke-target-')
  await publishAll(root)
  const gate = GATE
  remoteRoot = scratch('revoke-remote-')
  const remote = join(remoteRoot, 'octolab', 'install.git')
  mkdirSync(remote, { recursive: true })
  git(remote, 'init', '--quiet', '--bare', '--initial-branch=main')
  const hub = scratch('revoke-hub-')
  git(hub, 'init', '--quiet', '--initial-branch=main')
  cpSync(root, hub, { recursive: true })
  git(hub, 'add', '.')
  git(hub, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '-m', 'hub')
  git(hub, 'remote', 'add', 'origin', remote)
  git(hub, 'push', '--quiet', 'origin', 'main')
  git(hub, 'config', 'user.name', 't')
  git(hub, 'config', 'user.email', 't@example.com')
  value = gate
  assert.ok(existsSync(join(hub, 'history/pulse')))

  let r = await run(['pulse', '--reason', 'Moved to another hub.', '--hub', hub, '--dry-run'])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /PUB_INSTALL of octolab: would take out pulse/)
  assert.match(r.out, /would delete catalog\/pulse, history\/pulse in one commit, after the check of the hub \(the clone as it is, not fetched\), and push it; the message:\n  chore\(pulse\): revoke\n  \n  Moved to another hub\.\n/)
  assert.equal(value, gate)
  assert.ok(!requests.some((q) => q.method !== 'GET'))

  r = await run(['pulse', '--reason', 'Moved to another hub.', '--hub', hub])
  assert.equal(r.status, 0, r.out)
  assert.ok(!Object.hasOwn(JSON.parse(value), 'pulse'))
  assert.equal(Object.keys(JSON.parse(value)).length, Object.keys(JSON.parse(gate)).length - 1)
  assert.ok(!existsSync(join(hub, 'catalog/pulse')) && !existsSync(join(hub, 'history/pulse')))
  const msg = git(remote, 'log', '-1', '--format=%B', 'main')
  assert.match(msg, /^chore\(pulse\): revoke\n\nMoved to another hub\.\n\nDeleted: catalog\/pulse, history\/pulse; PUB_INSTALL no longer admits pulse\.\n\nRevoked: pulse\nPublisher: octomation\/install-action@v\d+\.\d+\.\d+ \(revoke\)$/)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '2')
  // no value of the variable in the output
  for (const id of Object.values(JSON.parse(gate))) assert.ok(!r.out.includes(String(id)), r.out)

  r = await run(['pulse', '--reason', 'Moved to another hub.', '--hub', hub])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /admits none of pulse already/)
  assert.match(r.out, /holds none of pulse; nothing to commit/)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '2')

  // interrupted after the variable: the rerun commits
  value = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(value)).filter(([n]) => n !== 'indexit')))
  r = await run(['indexit', '--reason', 'Archived.', '--hub', hub])
  assert.equal(r.status, 0, r.out)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '3')

  // --no-push: the commit stays local; a push that fails keeps it local
  // too; the rerun pushes it
  r = await run(['reminders', '--reason', 'Gone.', '--hub', hub, '--no-push'])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /deleted catalog\/reminders, history\/reminders in [0-9a-f]+ in .*, not pushed \(--no-push\)/)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '3')
  r = await run(['reminders', '--reason', 'Gone.', '--hub', hub, '--no-push'])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /the revoke commit is in .* already, not pushed \(--no-push\)/)
  const hook = join(remote, 'hooks', 'pre-receive')
  writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  r = await run(['reminders', '--reason', 'Gone.', '--hub', hub])
  assert.equal(r.status, 1)
  assert.match(r.out, /git push failed .*; the commit stays local: run again, it pushes it/)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '3')
  rmSync(hook)
  r = await run(['reminders', '--reason', 'Gone.', '--hub', hub])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /the revoke commit of an interrupted run is pushed now/)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '4')

  // a dry run does not fetch or move the clone
  const other = scratch('revoke-other-')
  execFileSync('git', ['clone', '--quiet', remote, other])
  git(other, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--allow-empty', '-m', 'elsewhere')
  git(other, 'push', '--quiet', 'origin', 'main')
  const head = git(hub, 'rev-parse', 'HEAD')
  r = await run(['maintainer', '--reason', 'x', '--hub', hub, '--dry-run'])
  assert.equal(r.status, 0, r.out)
  assert.equal(git(hub, 'rev-parse', 'HEAD'), head)
  assert.equal(git(hub, 'rev-parse', 'origin/main'), head, 'no fetch')

  // a clone of another repository, or with commits of its own ahead: refused
  git(hub, 'remote', 'set-url', 'origin', remote.replace('octolab', 'fork'))
  r = await run(['maintainer', '--reason', 'x', '--hub', hub, '--dry-run'])
  assert.equal(r.status, 1)
  assert.match(r.out, /origin fetches from .*fork.*, not octolab\/install/)
  git(hub, 'remote', 'set-url', 'origin', remote)
  git(hub, 'remote', 'set-url', '--push', 'origin', remote.replace('octolab', 'fork'))
  r = await run(['maintainer', '--reason', 'x', '--hub', hub, '--dry-run'])
  assert.equal(r.status, 1)
  assert.match(r.out, /origin pushes to .*fork.*, not octolab\/install/)
  git(hub, 'config', '--unset', 'remote.origin.pushurl')
  git(hub, 'commit', '--quiet', '--allow-empty', '-m', 'mine')
  r = await run(['maintainer', '--reason', 'x', '--hub', hub])
  assert.equal(r.status, 1)
  assert.match(r.out, /main has 1 commit\(s\) ahead of origin that are not this revoke/)
  git(hub, 'reset', '--quiet', '--hard', 'HEAD~1')
  git(hub, 'pull', '--quiet', '--ff-only', 'origin', 'main')

  // a check that refuses: nothing committed, the tree as it was
  mkdirSync(join(hub, 'history/stray'), { recursive: true })
  writeFileSync(join(hub, 'history/stray/v1.0.0.json'), '{}\n')
  git(hub, 'add', '.')
  git(hub, 'commit', '--quiet', '-m', 'stray')
  git(hub, 'push', '--quiet', 'origin', 'main')
  r = await run(['maintainer', '--reason', 'Gone.', '--hub', hub])
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /the check of the hub refuses the hub without maintainer; nothing committed/)
  assert.ok(existsSync(join(hub, 'catalog/maintainer')))
  assert.equal(git(hub, 'status', '--porcelain'), '')

  r = await run(['Bad Name', '--reason', 'x', '--hub', hub])
  assert.equal(r.status, 2)
  // the names are arguments: none is a usage error, and so is --name
  r = await run(['--reason', 'x', '--hub', hub])
  assert.equal(r.status, 2)
  assert.match(r.out, /names: the names of the hub as arguments/)
  r = await run(['--name', 'maintainer', '--reason', 'x', '--hub', hub])
  assert.equal(r.status, 2)
  assert.match(r.out, /unknown: --name/)
})

test('revoke: the hub is named, refused before the variable without it; the check of the hub takes no site', async () => {
  requests.length = 0
  let r = await run(['pulse', '--reason', 'Moved.', '--no-hub'])
  assert.equal(r.status, 2, r.out)
  assert.match(r.out, /--hub-repository OWNER\/NAME: the hub the names are revoked from/)
  r = await run(['pulse', '--reason', 'Moved.', '--hub-repository', 'acme/install', '--catalog-url', 'https://get.example.org'])
  assert.equal(r.status, 2, r.out)
  assert.match(r.out, /unknown: --catalog-url/)
  assert.deepEqual(requests, [], 'nothing asked of GitHub')
  // the check: a stub of the action that prints its arguments
  const { checkHub } = await import('../skills/install-action/scripts/revoke.mjs')
  const stub = join(scratch('revoke-stub-'), 'bin.mjs')
  writeFileSync(stub, 'console.log(JSON.stringify(process.argv.slice(2)))\n')
  const out = checkHub('/hub', '{}', { PATH: process.env.PATH, INSTALL_ACTION_BIN: stub }, () => {})
  assert.equal(out.status, 0, out.output)
  assert.deepEqual(JSON.parse(out.output), ['check', '--root', '/hub', '--gate', 'required'])
})

test('the check of revoke runs npx of the commit of the tag, or of the tag with a line that says why', async () => {
  const { checkCommand } = await import('../skills/install-action/scripts/revoke.mjs')
  const { version } = await import('../skills/install-action/scripts/connect.mjs')
  const tag = `v${version()}`
  const dir = scratch('revoke-tags')
  const g = (...a) => execFileSync('git', ['-c', 'tag.gpgSign=false', '-c', 'commit.gpgSign=false', '-C', dir, ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim()
  g('init', '-q')
  g('commit', '-q', '--allow-empty', '-m', 'release')
  const commit = g('rev-parse', 'HEAD')
  g('tag', '-a', '-m', tag, tag)
  const lines = []
  const cmd = checkCommand(['check'], { INSTALL_ACTION_PIN_REMOTE: dir }, (l) => lines.push(l))
  assert.deepEqual(cmd, ['npx', ['-y', `github:octomation/install-action#${commit}`, 'check']])
  assert.deepEqual(lines, [])
  const off = checkCommand(['check'], { INSTALL_ACTION_PIN_REMOTE: join(dir, 'none') }, (l) => lines.push(l))
  assert.deepEqual(off, ['npx', ['-y', `github:octomation/install-action#${tag}`, 'check']])
  assert.equal(lines.length, 1)
  assert.match(lines[0], new RegExp(`^the check runs octomation/install-action#${tag.replaceAll('.', '\\.')}, the tag, not its commit: git ls-remote `))
  assert.deepEqual(checkCommand(['check'], { INSTALL_ACTION_BIN: '/bin/x' }, () => assert.fail('no line')), [process.execPath, ['/bin/x', 'check']])
})
