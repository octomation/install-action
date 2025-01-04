// The check of the input version-command: install the release for the
// runner's platform with the installer and run the command in a temporary
// directory, with a clean environment and a time limit, then look for the
// version in what it prints.
//
// The boundary of trust: the publisher's binary runs in the step that holds
// the catalog token. A clean environment does not hide it from a process of
// the same user; the publisher mints that token for its own release, and the
// binary is its own code.

import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { expand, layoutOf, readDist, RefusedError, UsageError } from './artifacts.mjs'
import { versionCommandProblem, versionIn } from './card.mjs'
import { CONFIG_NAMES, makeModel, parseConfigYaml } from './config.mjs'
import { render } from './installer.mjs'
import { commands } from './record.mjs'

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

// findFile finds a file by its base name under a directory.
function findFile(dir, base, depth = 0) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isFile() && e.name === base) return p
    if (e.isDirectory() && depth < 4) {
      const found = findFile(p, base, depth + 1)
      if (found) return found
    }
  }
  return null
}

// unpack puts the files of an archive of the given format into a directory,
// as the installer does: a gz file is the one binary, named after it.
function unpack(file, format, into, binary) {
  if (format === 'zip') execFileSync('unzip', ['-q', file, '-d', into])
  else if (format === 'binary') writeFileSync(join(into, binary), readFileSync(file))
  else if (format === 'gz') writeFileSync(join(into, binary), gunzipSync(readFileSync(file)))
  else if (format === 'tar.zst' || format === 'tzst') {
    execFileSync('zstd', ['-dq', '-o', join(into, '..', 'archive.tar'), file])
    execFileSync('tar', ['-xf', join(into, '..', 'archive.tar'), '-C', into])
  } else execFileSync('tar', ['-xf', file, '-C', into])
}

// runDistVersion unpacks the archive a dist directory holds for the runner,
// the platform the installer would pick (the machine's own, then the older
// arm, then the universal os/all), and runs the command with a clean
// environment: { status: 'ok' | 'no-version' | 'no-archive', output }.
export async function runDistVersion({ model, dist, command, version, platform = runnerPlatform(), timeout }) {
  const picked = platformFor(model, platform)
  const p = picked && model.platforms.find((x) => x.platform === picked)
  const file = p && join(dist, expand(p.file, model.tag, model.version))
  if (!p || !existsSync(file)) return { status: 'no-archive', output: '' }
  const dir = mkdtempSync(join(tmpdir(), 'install-preview-'))
  const name = command.split(' ')[0]
  try {
    const x = join(dir, 'x')
    mkdirSync(x)
    // a gz file or an uploaded binary is the one binary of its platform
    unpack(file, p.format, x, p.format === 'gz' || p.format === 'binary' ? p.binaries[0].split('/').pop() : name)
    const bin = findFile(x, name)
    if (!bin) return { status: 'no-version', output: `no ${name} in ${file}` }
    chmodSync(bin, 0o755)
    const r = await runCommand(dir, join(bin, '..'), command, timeout ? { timeout } : {})
    if (r.code !== 0) return { status: 'no-version', output: r.timedOut ? 'timed out' : `exit ${r.code}: ${r.output.trim().slice(0, 300)}` }
    return { status: versionIn(r.output, version) ? 'ok' : 'no-version', output: r.output.trim().slice(0, 300) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// verifyDist checks a local GoReleaser snapshot dist directory against the
// working copy's GoReleaser configuration and optionally executes
// version-command from the unpacked archive for this machine. Makes zero
// network calls and does not invoke cue.
export async function verifyDist(opts = {}, deps = {}) {
  const log = deps.log || console.log
  const warn = deps.warn || ((m) => log(`warning: ${m}`))
  const path = opts.path || '.'
  if (!opts.dist) throw new UsageError('--dist DIR is required: a dist directory of goreleaser release --snapshot --clean')
  const configPath = opts.config ? join(path, opts.config) : CONFIG_NAMES.map((n) => join(path, n)).find((p) => existsSync(p))
  if (!configPath || !existsSync(configPath) || !statSync(configPath).isFile()) {
    throw new RefusedError(
      opts.config
        ? `${join(path, opts.config)}: not found`
        : `${path}: no GoReleaser configuration (${CONFIG_NAMES.join(', ')}); set --config to its path`,
    )
  }
  const cfg = parseConfigYaml(readFileSync(configPath, 'utf8'), configPath)
  const model = await makeModel({ config: { data: cfg, file: configPath }, tag: 'v0.0.0' }, { ids: opts.ids || [], allowSnapshot: true })

  const source = readDist(opts.dist)
  if (!source.config) throw new RefusedError(`${opts.dist}/config.yaml: not found; GoReleaser v2 writes it beside metadata.json`)
  const distCfg = parseConfigYaml(source.config.text, source.config.file)
  const built = await makeModel({ ...source, config: { data: distCfg, file: source.config.file, resolved: true } }, { ids: opts.ids || [], allowSnapshot: true })

  const warnings = []
  const problems = []
  const warning = (m) => {
    warnings.push(m)
    warn(m)
  }

  const same = (m) => JSON.stringify([layoutOf(m), commands(m)])
  const stale = same(built) !== same(model)
  if (stale) {
    warning(`${opts.dist} is stale: what GoReleaser built there is not what ${configPath} makes; run goreleaser release --snapshot --clean again`)
  }

  const versionCommand = opts.versionCommand || null
  let versionResult = null
  if (versionCommand) {
    const why = versionCommandProblem(versionCommand, commands(model))
    if (why) {
      problems.push(why)
    } else {
      versionResult = await (deps.runDistVersion || runDistVersion)({ model: built, dist: opts.dist, command: versionCommand, version: built.version })
      if (versionResult.status === 'no-archive') {
        warning(`version-command ${JSON.stringify(versionCommand)} is not checked: ${opts.dist} has no archive for the platform of the runner`)
      } else if (versionResult.status !== 'ok') {
        problems.push(`version-command ${JSON.stringify(versionCommand)} printed no version ${built.version}${versionResult.output ? ` (${versionResult.output.split('\n')[0]})` : ''}`)
      }
    }
  }
  return { model, built, stale, versionResult, warnings, problems }
}
