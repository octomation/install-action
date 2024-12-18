// The check of the input version-command: install the release for the
// runner's platform with the installer and run the command in a temporary
// directory, with a clean environment and a time limit, then look for the
// version in what it prints.
//
// The boundary of trust: the publisher's binary runs in the step that holds
// the catalog token. A clean environment does not hide it from a process of
// the same user; the publisher mints that token for its own release, and the
// binary is its own code.

import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { versionIn } from './card.mjs'
import { render } from './installer.mjs'

export const TIMEOUT = 30_000
const ARCH = { x64: 'amd64', arm64: 'arm64', ia32: '386', arm: 'armv7', loong64: 'loong64' }
const LIMIT = 1024 * 1024

// runnerPlatform is the platform of this machine as GoReleaser names it.
export const runnerPlatform = () => `${process.platform}/${ARCH[process.arch] || process.arch}`

// platformFor picks the platform of a model the installer would install on
// a machine, in its order: the machine's own, armv7 then armv6 and armv5,
// armv6 then armv5, and last the universal binary os/all. null when none.
export function platformFor(model, platform = runnerPlatform()) {
  const [os] = platform.split('/')
  const fallbacks = { armv7: ['armv6', 'armv5'], armv6: ['armv5'] }
  const arch = platform.split('/')[1]
  const order = [platform, ...(fallbacks[arch] || []).map((a) => `${os}/${a}`), `${os}/all`]
  const have = new Set(model.platforms.map((p) => p.platform))
  return order.find((p) => have.has(p)) ?? null
}

// GRACE is how long the output may still arrive after the program exits.
const GRACE = 500

// run runs a program in its own process group and kills the whole group
// when it exits, and when the time is up: a command that forks does not
// outlive the check. The result comes at the exit, the output read until
// then and a short grace after: a descendant that left the group with the
// pipes open (setsid) cannot hold a publication.
export function run(file, args, { cwd, env, timeout = TIMEOUT }) {
  return new Promise((resolve) => {
    let out = ''
    let timedOut = false
    let done = false
    let child
    try {
      child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (err) {
      resolve({ code: -1, timedOut: false, stdout: '', stderr: err.message })
      return
    }
    const take = (d) => {
      if (out.length < LIMIT) out += d
    }
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    const killGroup = () => {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {}
    }
    const finish = (code, stderr = '') => {
      if (done) return
      done = true
      clearTimeout(timer)
      killGroup()
      child.stdout.destroy()
      child.stderr.destroy()
      resolve({ code, timedOut, stdout: out, stderr })
    }
    const timer = setTimeout(() => {
      timedOut = true
      killGroup()
      setTimeout(() => finish(-1), GRACE)
    }, timeout)
    child.on('error', (err) => finish(-1, err.message))
    child.on('exit', (code) => {
      killGroup()
      // the rest of the output, if the pipes close soon
      const late = setTimeout(() => finish(code ?? -1), GRACE)
      child.on('close', () => {
        clearTimeout(late)
        finish(code ?? -1)
      })
    })
  })
}

// runCommand runs a command with a clean environment in a directory: {
// code, timedOut, output }.
export async function runCommand(dir, bin, command, opts = {}) {
  const [name, ...args] = command.split(' ')
  const home = join(dir, 'home')
  mkdirSync(home, { recursive: true })
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: home, TMPDIR: dir, LANG: 'C' }
  const r = await run(join(bin, name), args, { cwd: dir, env, ...opts })
  return { code: r.code, timedOut: r.timedOut, output: `${r.stdout}${r.stderr}` }
}

// runVersion is the default deps.runVersion of publish: { status, output }.
// status: 'ok', 'no-version' (the command failed or printed no version),
// 'no-platform' (the release has no archive the installer would take on the
// runner). opts: model, repository, name, command, version (what the output
// must hold), platform (the runner's by default), env: only
// INSTALLER_GITHUB_URL of it, a mirror of github.com in tests, given
// explicitly; the environment of the process is never read.
export async function runVersion({ model, repository, name, command, version, platform = runnerPlatform(), env = {}, timeout = TIMEOUT }) {
  if (!platformFor(model, platform)) return { status: 'no-platform', output: '' }
  const dir = mkdtempSync(join(tmpdir(), 'install-version-'))
  try {
    const script = join(dir, 'install.sh')
    writeFileSync(script, render(model, { repository, name, generator: 'octomation/install-action@v0.0.0', since: model.tag }), { mode: 0o755 })
    const bin = join(dir, 'bin')
    const clean = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: dir, TMPDIR: dir, ...(env.INSTALLER_GITHUB_URL && { INSTALLER_GITHUB_URL: env.INSTALLER_GITHUB_URL }) }
    const installed = await run('sh', [script, '-b', bin, model.tag], { cwd: dir, env: clean, timeout })
    if (installed.code !== 0) return { status: 'no-version', output: `the installer failed: ${`${installed.stdout}${installed.stderr}`.trim().split('\n').slice(-3).join(' ')}` }
    const r = await runCommand(dir, bin, command, { timeout })
    if (r.code !== 0) return { status: 'no-version', output: r.timedOut ? `timed out after ${timeout / 1000} s` : `exit ${r.code}: ${r.output.trim().slice(0, 300)}` }
    return { status: versionIn(r.output, version) ? 'ok' : 'no-version', output: r.output.trim().slice(0, 300) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
