#!/usr/bin/env node
// revoke takes names out of an install hub: the
// owner asks the agent, the script works through the GitHub API with the
// owner's own credentials (gh; the token needs to write the organization's
// variables) and the owner's git.
//
//   node revoke.mjs <name>... --reason TEXT [--hub DIR] [--dry-run]
//                   [--no-push] [--hub-repository OWNER/NAME] [--catalog-url URL]
//
// In this order:
//   1. the names leave PUB_INSTALL (PATCH, read back); a value is never
//      printed;
//   2. in one commit of the hub: catalog/<name>/ (the record, install.sh,
//      icon.svg) and history/<name>/ are deleted; the check of the hub, the
//      same command the hub runs before it deploys, passes first, with the
//      new PUB_INSTALL; the message names what is revoked and why (the
//      commit is the audit);
//   3. the commit is pushed to main.
// A second run finishes an interrupted one: a name already out of the
// variable, or already out of the hub, is not an error. --hub takes a clone
// of the hub, clean and on main; without it the hub is cloned into a
// temporary directory. --dry-run prints the plan (the change of the
// variable, the directories deleted, the commit message) and writes
// nothing, on GitHub or in git. --no-push commits in the clone and stops
// there: a run without it pushes that commit. --hub-repository names the
// hub, octolab/install by default, and --catalog-url the address of its
// site, which its check holds every card's link to: https://install.octolab.org
// for the default hub, required for any other.
//
// The installer a user already downloaded stays theirs: /<name> of
// the hub answers nothing after the deploy.
//
// The environment, for a dry run against a fake GitHub: GITHUB_API_URL,
// GH_TOKEN (else `gh auth token`), INSTALL_ACTION_BIN (the check: a path to
// bin/install-action.mjs; else npx of the commit of this skill's version,
// read with git ls-remote, or of its tag without the network).

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { REMOTE, tagCommit } from './connect.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const VARIABLE = 'PUB_INSTALL'
const NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/

const version = () => /^\s*version:\s*"?([0-9.]+)"?/m.exec(readFileSync(join(here, '../SKILL.md'), 'utf8'))[1]

export class RevokeError extends Error {}
const fail = (m) => {
  throw new RevokeError(m)
}
// misuse is an error of the command line: exit 2
const misuse = (m) => {
  throw Object.assign(new RevokeError(m), { usage: true })
}

// api calls GitHub with the owner's token.
function apiOf(env) {
  const base = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '')
  let token = env.GH_TOKEN || env.GITHUB_TOKEN
  if (!token) {
    const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8' })
    token = r.status === 0 ? r.stdout.trim() : ''
  }
  if (!token) fail('no token: sign in with gh auth login, as an owner of the organization of the hub')
  return async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    })
    if (res.status === 404 && method === 'GET') return null
    if (!res.ok) fail(`${method} ${path}: HTTP ${res.status}`)
    return res.status === 204 ? {} : res.json()
  }
}

const git = (dir, ...args) => {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (err) {
    const why = String(err.stderr || err.message).trim().split('\n').at(-1)
    fail(`git ${args[0]} failed (${why})${args[0] === 'push' ? '; the commit stays local: run again, it pushes it' : ''}`)
  }
}

const HUB = 'octolab/install'
const HUB_URL = 'https://install.octolab.org'

export async function revoke({ names, reason, catalog = HUB, catalogUrl, hub, dryRun = false, push = true, env = process.env, log = console.log }) {
  // the site of the default hub is known; another hub names its own
  if (catalogUrl === undefined) {
    if (catalog !== HUB) misuse(`--hub-repository ${catalog} needs --catalog-url URL, the https address of that hub's site, which its check holds every card to`)
    catalogUrl = HUB_URL
  }
  if (!names.length || names.some((n) => !NAME.test(n))) misuse(`names: the names of the hub as arguments, such as maintainer; got ${names.map((n) => JSON.stringify(n)).join(' ') || 'none'}`)
  if (!reason || /[\r\n]/.test(reason)) misuse('--reason: one line, why the names are revoked; the commit keeps it')
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(catalog)) misuse(`--hub-repository ${catalog}: OWNER/NAME`)
  if (!/^https:\/\/[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?\/?$/.test(catalogUrl)) misuse(`--catalog-url ${catalogUrl}: the https address of the hub's site, with no path`)
  const org = catalog.split('/')[0]
  const api = apiOf(env)

  // 1. the variable
  const variable = await api('GET', `/orgs/${org}/actions/variables/${VARIABLE}`)
  let gate = {}
  if (variable) {
    try {
      gate = JSON.parse(variable.value)
    } catch {
      fail(`${VARIABLE} of ${org} is not JSON; fix it by hand first (its value is not shown here)`)
    }
  }
  const listed = names.filter((n) => Object.hasOwn(gate, n))
  const next = Object.fromEntries(Object.entries(gate).filter(([n]) => !names.includes(n)))
  if (!variable) log(`${VARIABLE} of ${org}: none; nothing to take out`)
  else if (!listed.length) log(`${VARIABLE} of ${org}: admits none of ${names.join(', ')} already`)
  else if (dryRun) log(`${VARIABLE} of ${org}: would take out ${listed.join(', ')}`)
  else {
    await api('PATCH', `/orgs/${org}/actions/variables/${VARIABLE}`, { name: VARIABLE, value: JSON.stringify(next) })
    const back = await api('GET', `/orgs/${org}/actions/variables/${VARIABLE}`)
    let now
    try {
      now = JSON.parse(back?.value)
    } catch {
      now = null
    }
    if (!now || names.some((n) => Object.hasOwn(now, n))) fail(`${VARIABLE} of ${org}: read back, it still admits a name; nothing committed, run again`)
    log(`${VARIABLE} of ${org}: took out ${listed.join(', ')} (read back)`)
  }

  // 2. the hub
  let dir = hub
  let temp = null
  if (!dir) {
    temp = mkdtempSync(join(tmpdir(), 'revoke-'))
    dir = join(temp, 'hub')
    execFileSync('git', ['clone', '--quiet', `https://github.com/${catalog}.git`, dir], { stdio: ['ignore', 'pipe', 'pipe'] })
  }
  try {
    if (git(dir, 'status', '--porcelain')) fail(`${dir}: not clean; commit or stash first, nothing changed in git`)
    if (git(dir, 'rev-parse', '--abbrev-ref', 'HEAD') !== 'main') fail(`${dir}: not on main`)
    // the clone is of the hub whose variable this run changes
    // both ways: where it fetches from and where it pushes to, on GitHub
    for (const [how, url] of [['fetches from', git(dir, 'remote', 'get-url', 'origin')], ['pushes to', git(dir, 'remote', 'get-url', '--push', '--all', 'origin')]]) {
      for (const u of url.split('\n').filter(Boolean)) if (!isHub(u, catalog, env)) fail(`${dir}: origin ${how} ${u}, not ${catalog} on github.com; nothing changed in git`)
    }
    // a dry run reads the clone as it is: no fetch, no pull
    if (!dryRun) git(dir, 'fetch', '--quiet', 'origin', 'main')
    const ahead = dryRun ? [] : git(dir, 'rev-list', '--reverse', 'origin/main..main').split('\n').filter(Boolean)
    // commits ahead of origin are only this revoke's, left by a push that
    // failed: anything else is the user's and is never pushed by this run
    const isOurs = (c) => {
      const body = git(dir, 'log', '-1', '--format=%B', c)
      return /^chore\([^)]*\): revoke\n/.test(body) && names.every((n) => body.includes(`Revoked: ${n}`))
    }
    const foreign = ahead.filter((c) => !isOurs(c))
    if (foreign.length) fail(`${dir}: main has ${foreign.length} commit(s) ahead of origin that are not this revoke; push or drop them first, nothing changed in git`)
    if (!dryRun && !ahead.length) git(dir, 'merge', '--quiet', '--ff-only', 'origin/main')
    const paths = names.flatMap((n) => [`catalog/${n}`, `history/${n}`]).filter((p) => existsSync(join(dir, p)))
    if (!paths.length && ahead.length) {
      if (!push) {
        log(`${catalog}: the revoke commit is in ${dir} already, not pushed (--no-push); run again without it to push`)
        return { changed: false }
      }
      // the hub may have moved since: the commit goes on top of it, checked again
      git(dir, 'rebase', '--quiet', 'origin/main')
      const again = checkHub(dir, JSON.stringify(next), catalogUrl, env, log)
      if (again.status !== 0) fail(`the check of the hub refuses the hub without ${names.join(', ')}; the revoke commit stays local, not pushed:\n${again.output.trim()}`)
      git(dir, 'push', '--quiet', 'origin', 'main')
      log(`${catalog}: the revoke commit of an interrupted run is pushed now (${git(dir, 'rev-parse', '--short', 'HEAD')})`)
      return { changed: true }
    }
    if (!paths.length) {
      log(`${catalog}: holds none of ${names.join(', ')}; nothing to commit`)
      return { changed: false }
    }
    const message = [
      `chore(${names.join(', ')}): revoke`,
      '',
      `${reason}`,
      '',
      `Deleted: ${paths.join(', ')}; ${VARIABLE} no longer admits ${names.join(', ')}.`,
      '',
      ...names.map((n) => `Revoked: ${n}`),
      `Publisher: octomation/install-action@v${version()} (revoke)`,
    ].join('\n')
    if (dryRun) {
      log(`${catalog}: would delete ${paths.join(', ')} in one commit, after the check of the hub (the clone as it is, not fetched)${push ? ', and push it' : ', not pushed (--no-push)'}; the message:\n${message.replace(/^/gm, '  ')}`)
      return { changed: false }
    }
    git(dir, 'rm', '-r', '--quiet', ...paths)
    const check = checkHub(dir, JSON.stringify(next), catalogUrl, env, log)
    if (check.status !== 0) {
      git(dir, 'reset', '--quiet', '--hard', 'HEAD')
      fail(`the check of the hub refuses the hub without ${names.join(', ')}; nothing committed:\n${check.output.trim()}`)
    }
    git(dir, 'commit', '--quiet', '-m', message)
    if (!push) {
      log(`${catalog}: deleted ${paths.join(', ')} in ${git(dir, 'rev-parse', '--short', 'HEAD')} in ${dir}, not pushed (--no-push); run again without it to push`)
      return { changed: true }
    }
    git(dir, 'push', '--quiet', 'origin', 'main')
    log(`${catalog}: deleted ${paths.join(', ')} in ${git(dir, 'rev-parse', '--short', 'HEAD')}, pushed; the hub deploys it after its own check`)
    return { changed: true }
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true })
  }
}

// isHub: a remote URL is the repository of the catalog on github.com, by
// https or ssh. REVOKE_REMOTE_ROOT, for a dry run only, is a directory whose
// <owner>/<name>.git stands for it.
export function isHub(url, catalog, env = process.env) {
  const [owner, repo] = catalog.toLowerCase().split('/')
  const path = `${owner}/${repo}`
  const u = url.toLowerCase().replace(/\/$/, '').replace(/\.git$/, '')
  if ([`https://github.com/${path}`, `git@github.com:${path}`, `ssh://git@github.com/${path}`].includes(u)) return true
  return Boolean(env.REVOKE_REMOTE_ROOT) && url.replace(/\/$/, '') === join(env.REVOKE_REMOTE_ROOT, `${owner}/${repo}.git`)
}

// checkCommand is the command of the check: INSTALL_ACTION_BIN, else npx of
// the commit of the skill's version, or of its tag with a line that says why.
export function checkCommand(args, env, log) {
  if (env.INSTALL_ACTION_BIN) return [process.execPath, [env.INSTALL_ACTION_BIN, ...args]]
  const tag = `v${version()}`
  const r = tagCommit(tag, { remote: env.INSTALL_ACTION_PIN_REMOTE || REMOTE })
  if (!r.sha) log(`the check runs octomation/install-action#${tag}, the tag, not its commit: ${r.why}`)
  return ['npx', ['-y', `github:octomation/install-action#${r.sha ?? tag}`, ...args]]
}

// checkHub runs the check of the hub, the command the hub runs before it
// deploys, with the gate and the site given.
export function checkHub(dir, gate, catalogUrl, env, log) {
  const cmd = checkCommand(['check', '--root', dir, '--gate', 'required', '--catalog-url', catalogUrl], env, log)
  const r = spawnSync(cmd[0], cmd[1], { env: { ...env, [VARIABLE]: gate }, encoding: 'utf8' })
  return { status: r.status, output: `${r.stdout || ''}${r.stderr || ''}` }
}

function isMain() {
  if (!process.argv[1]) return false
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMain()) {
  const args = process.argv.slice(2)
  const usage = 'usage: node revoke.mjs <name>... --reason TEXT [--hub DIR] [--dry-run] [--no-push] [--hub-repository OWNER/NAME] [--catalog-url URL]'
  const opts = {}
  const names = []
  for (let i = 0; i < args.length; i++) {
    if (['--reason', '--hub', '--hub-repository', '--catalog-url'].includes(args[i])) {
      if (!args[i + 1] || args[i + 1].startsWith('--')) {
        console.error(`${args[i]} needs a value; ${usage}`)
        process.exit(2)
      }
      opts[args[i]] = args[++i]
    } else if (args[i] === '--help' || args[i] === '-h') {
      console.log(usage)
      process.exit(0)
    } else if (args[i] === '--dry-run' || args[i] === '--no-push') {
      opts[args[i]] = true
    } else if (args[i].startsWith('-')) {
      console.error(`${usage}; unknown: ${args[i]}`)
      process.exit(2)
    } else {
      names.push(args[i])
    }
  }
  try {
    await revoke({ names, reason: opts['--reason'], catalog: opts['--hub-repository'], catalogUrl: opts['--catalog-url'], hub: opts['--hub'], dryRun: Boolean(opts['--dry-run']), push: !opts['--no-push'] })
  } catch (err) {
    if (!(err instanceof RevokeError)) throw err
    console.error(err.message)
    process.exitCode = err.usage ? 2 : 1
  }
}
