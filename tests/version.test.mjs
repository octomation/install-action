// version-command from a dist directory, without GoReleaser: the platform
// the installer would pick, the formats it unpacks (a gz file is the one
// binary), and the time limit, which kills the command's whole process
// group.

import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'

import { runDistVersion } from '../scripts/preview.mjs'
import { platformFor, run } from '../scripts/version.mjs'

const model = (platforms, format = 'gz') => ({
  tag: 'v1.2.3',
  version: '1.2.3',
  platforms: platforms.map((platform) => ({ platform, file: `hello_\${VERSION}_${platform.replace('/', '_')}${format === 'gz' ? '.gz' : ''}`, format, binaries: ['hello'], wrap: '' })),
})
const SCRIPT = '#!/bin/sh\necho "hello 1.2.3"\n'

function dist(m, bytes) {
  const d = mkdtempSync(join(tmpdir(), 'version-test-'))
  for (const p of m.platforms) writeFileSync(join(d, p.file.replace('${VERSION}', m.version)), bytes)
  return d
}

test('platformFor picks as the installer does: the machine, the older arm, then os/all', () => {
  assert.equal(platformFor(model(['darwin/arm64', 'darwin/all']), 'darwin/arm64'), 'darwin/arm64')
  assert.equal(platformFor(model(['darwin/all', 'linux/amd64']), 'darwin/arm64'), 'darwin/all')
  assert.equal(platformFor(model(['linux/armv6']), 'linux/armv7'), 'linux/armv6')
  assert.equal(platformFor(model(['linux/amd64']), 'darwin/arm64'), null)
})

test('runDistVersion: a gz file is gunzipped into the one binary', async () => {
  const m = model(['linux/amd64', 'darwin/all'])
  const d = dist(m, gzipSync(SCRIPT))
  for (const platform of ['linux/amd64', 'darwin/arm64']) {
    assert.deepEqual(await runDistVersion({ model: m, dist: d, command: 'hello', version: '1.2.3', platform }), { status: 'ok', output: 'hello 1.2.3' }, platform)
  }
  assert.equal((await runDistVersion({ model: m, dist: d, command: 'hello', version: '1.2.4', platform: 'linux/amd64' })).status, 'no-version')
  assert.equal((await runDistVersion({ model: m, dist: d, command: 'hello', version: '1.2.3', platform: 'windows/amd64' })).status, 'no-archive')
})

test('runDistVersion: an uploaded binary as it is', async () => {
  const m = model(['linux/amd64'], 'binary')
  const d = dist(m, SCRIPT)
  assert.equal((await runDistVersion({ model: m, dist: d, command: 'hello --version', version: '1.2.3', platform: 'linux/amd64' })).status, 'ok')
})

test('the time limit kills the process group of the command', async () => {
  const m = model(['linux/amd64'])
  // a command that leaves a child behind
  const d = dist(m, gzipSync('#!/bin/sh\nsleep 30 &\nsleep 30\n'))
  const started = Date.now()
  const r = await runDistVersion({ model: m, dist: d, command: 'hello', version: '1.2.3', platform: 'linux/amd64', timeout: 300 })
  assert.deepEqual(r, { status: 'no-version', output: 'timed out' })
  assert.ok(Date.now() - started < 10_000, 'the pipes closed: no child kept them open')
  const t = await run('/bin/sh', ['-c', 'sleep 30 & sleep 30'], { env: { PATH: '/usr/bin:/bin' }, timeout: 300 })
  assert.equal(t.timedOut, true)
})

test('a descendant that leaves the group with the pipes open does not hold the run; a child of the group does not outlive it', async () => {
  const d = mkdtempSync(join(tmpdir(), 'version-test-'))
  const marker = join(d, 'alive')
  const pidfile = join(d, 'pid')
  try {
    // perl's setsid: a new session, the pipes still open; the shell waits
    // until the new session is there before it prints the version and exits
    const started = Date.now()
    const r = await run(
      '/bin/sh',
      ['-c', `perl -e 'use POSIX; if (fork) { exit } POSIX::setsid(); open P, ">${pidfile}.tmp"; print P $$; close P; rename "${pidfile}.tmp", "${pidfile}"; sleep 5' & while [ ! -s ${pidfile} ]; do sleep 0.05; done; echo hello 1.2.3`],
      { env: { PATH: '/usr/bin:/bin' }, timeout: 3000 },
    )
    assert.equal(r.code, 0)
    assert.equal(r.timedOut, false)
    assert.match(r.stdout, /hello 1\.2\.3/)
    assert.ok(existsSync(pidfile), 'the descendant left the group before the exit')
    assert.ok(Date.now() - started < 2500, `${Date.now() - started} ms: the exit decides, not the pipes`)
    // a background child of the group is killed at the exit
    const g = await run('/bin/sh', ['-c', `(sleep 1; : > ${marker}.group) & echo done`], { env: { PATH: '/usr/bin:/bin' } })
    assert.equal(g.code, 0)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    assert.ok(!existsSync(`${marker}.group`), 'the background child of the group was killed')
  } finally {
    // the descendant in its own session is the test's to end
    try {
      process.kill(Number(readFileSync(pidfile, 'utf8')), 'SIGKILL')
    } catch {}
    rmSync(d, { recursive: true, force: true })
  }
})
