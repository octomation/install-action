// revoke of the skill, run on a local copy of a hub: one commit deletes the
// record and the history after the check of the hub; a second run does
// nothing. The gate PUB_INSTALL is never touched, nor GitHub asked: revoke
// prints the command that removes the publisher's key, for the owner.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { scratch } from './fake.mjs'
import { PROJECTS, publishAll } from './hub.mjs'

const REVOKE = fileURLToPath(new URL('../skills/install-action/scripts/revoke.mjs', import.meta.url))
const BIN = fileURLToPath(new URL('../bin/install-action.mjs', import.meta.url))

// a fake GitHub that keeps every request: revoke must send none
const requests = []
const server = createServer((req, res) => {
  requests.push({ method: req.method, url: req.url })
  res.writeHead(404).end('{}')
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

test('revoke: one commit after the check, the gate untouched; dry run writes nothing; a second run does nothing', async () => {
  // a hub of four records with their history, as publish writes it
  const root = scratch('revoke-target-')
  await publishAll(root)
  const pulse = PROJECTS.find((p) => p.name === 'pulse')
  const { removal } = await import('../skills/install-action/scripts/revoke.mjs')
  const noteOf = (repository, id, name) =>
    `PUB_INSTALL of octolab is not changed: it admits publishers, not names, and ${repository} (repository ${id}) stays admitted. ` +
    `So ${name} can come back: the next release of ${repository} publishes it again unless it drops its install step or its key is removed, and the line of it in ownership.yml stays: revoke does not free a name; removing its line does, a maintainer's commit. ` +
    `If ${repository} should publish no installer to octolab/install any more, the owner of octolab removes its key; this also stops every other installer of ${repository}, not only ${name}: ` +
    removal('octolab', id)
  const note = noteOf('octomation/pulse', pulse.id, 'pulse')
  const reminders = PROJECTS.find((p) => p.name === 'reminders')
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
  assert.ok(existsSync(join(hub, 'history/pulse')))

  let r = await run(['pulse', '--reason', 'Moved to another hub.', '--hub', hub, '--dry-run'])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /would delete catalog\/pulse, history\/pulse in one commit, after the check of the hub \(the clone as it is, not fetched\), and push it; the message:\n  chore\(pulse\): revoke\n  \n  Moved to another hub\.\n/)
  assert.ok(r.out.includes(note), r.out)

  r = await run(['pulse', '--reason', 'Moved to another hub.', '--hub', hub])
  assert.equal(r.status, 0, r.out)
  assert.ok(!existsSync(join(hub, 'catalog/pulse')) && !existsSync(join(hub, 'history/pulse')))
  const msg = git(remote, 'log', '-1', '--format=%B', 'main')
  assert.match(msg, /^chore\(pulse\): revoke\n\nMoved to another hub\.\n\nDeleted: catalog\/pulse, history\/pulse\.\n\nRevoked: pulse\nPublisher: octomation\/install-action@v\d+\.\d+\.\d+ \(revoke\)$/)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '2')
  // the command is printed, never run: the gate is the owner's decision
  assert.ok(r.out.includes(note), r.out)
  // the line of pulse in ownership.yml stays: revoke does not free a name
  assert.match(readFileSync(join(hub, 'ownership.yml'), 'utf8'), /^pulse: \{"\d+": "octomation\/pulse"\}$/m)

  r = await run(['pulse', '--reason', 'Moved to another hub.', '--hub', hub])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /holds none of pulse; nothing to commit/)
  // the publisher read from the commit before the revoke
  assert.ok(r.out.includes(note), r.out)
  r = await run(['never', '--reason', 'x', '--hub', hub, '--dry-run'])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /PUB_INSTALL of octolab is not changed; the publisher of never is not known here: no record or file of the history of it could be read, so no command to remove its key is given/)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '2')

  // a name that left before, revoked with one still there: both publishers known
  const indexit = PROJECTS.find((p) => p.name === 'indexit')
  r = await run(['indexit', 'pulse', '--reason', 'Archived.', '--hub', hub])
  assert.equal(r.status, 0, r.out)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '3')
  assert.ok(r.out.includes(noteOf(indexit.repository, indexit.id, 'indexit')), r.out)
  assert.ok(r.out.includes(note), r.out)
  assert.doesNotMatch(r.out, /not known here/)

  // --no-push: the commit stays local; a push that fails keeps it local
  // too; the rerun pushes it
  r = await run(['reminders', '--reason', 'Gone.', '--hub', hub, '--no-push'])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /deleted catalog\/reminders, history\/reminders in [0-9a-f]+ in .*, not pushed \(--no-push\)/)
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '3')
  r = await run(['reminders', '--reason', 'Gone.', '--hub', hub, '--no-push'])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /the revoke commit is in .* already, not pushed \(--no-push\)/)
  assert.ok(r.out.includes(noteOf(reminders.repository, reminders.id, 'reminders')), r.out)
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
  assert.ok(r.out.includes(noteOf(reminders.repository, reminders.id, 'reminders')), r.out)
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
  assert.deepEqual(requests, [], 'nothing asked of GitHub')
})

test('revoke: the publishers of the names, one per repository, from the records of the clone', async () => {
  const { publishersOf, removal } = await import('../skills/install-action/scripts/revoke.mjs')
  // the skill keeps its own copy of the action's command
  const gate = await import('../scripts/gate.mjs')
  assert.equal(removal('octolab', 7), gate.removal({ catalog: 'octolab/install', repositoryId: 7 }))
  const hub = scratch('revoke-publishers-')
  const card = (name, o) => (mkdirSync(join(hub, 'catalog', name), { recursive: true }), writeFileSync(join(hub, 'catalog', name, 'index.json'), JSON.stringify(o)))
  card('a', { repository_id: 7, repository: 'octomation/tools' })
  card('b', { repository_id: 7, repository: 'octomation/tools' })
  card('c', { repository_id: 8, repository: 'octopot/other' })
  card('d', { repository: 'octopot/none' })
  // without a record, a file of the history names the publisher
  mkdirSync(join(hub, 'history', 'f'), { recursive: true })
  writeFileSync(join(hub, 'history', 'f', 'v1.0.0.json'), JSON.stringify({ repository_id: 8 }))
  assert.deepEqual(publishersOf(hub, ['a', 'b', 'c', 'd', 'e', 'f']), {
    publishers: [
      { id: 7, repository: 'octomation/tools', names: ['a', 'b'] },
      { id: 8, repository: 'octopot/other', names: ['c', 'f'] },
    ],
    unknown: ['d', 'e'],
  })
})

test('revoke: the hub is named, refused without it; the check of the hub takes no site and no gate', async () => {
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
  const out = checkHub('/hub', { PATH: process.env.PATH, INSTALL_ACTION_BIN: stub }, () => {})
  assert.equal(out.status, 0, out.output)
  assert.deepEqual(JSON.parse(out.output), ['check', '--root', '/hub'])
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
