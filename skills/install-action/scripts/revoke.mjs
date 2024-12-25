#!/usr/bin/env node
// revoke takes names out of an install hub: the owner asks the agent, the
// script works with the owner's git.
//
//   node revoke.mjs <name>... --hub-repository OWNER/NAME --reason TEXT
//                   [--hub DIR] [--dry-run] [--no-push]
//
// In this order:
//   1. in one commit of the hub: catalog/<name>/ (the record, install.sh,
//      icon.svg) and history/<name>/ are deleted; the check of the hub, the
//      same command the hub runs before it deploys, passes first; the
//      message names what is revoked and why (the commit is the audit);
//   2. the commit is pushed to main.
// The gate PUB_INSTALL is not touched: it admits publishers by their
// repository id, not names. Whether the publisher of a revoked name stays
// admitted is the owner's separate decision: revoke prints the command that
// removes its key, and does not run it; it stops every installer of that
// repository, not only the revoked names. While the publisher stays
// admitted, its next release publishes the name again. The line of the
// name in ownership.yml stays: revoke does not free a name, no other
// repository may claim it; removing its line does, a maintainer's commit.
// A second run finishes an
// interrupted one: a name already out of the hub is not an error, and the
// publisher is read from the commit before the one that removed it. --hub
// takes a clone of the hub, clean and on main; without it the hub is cloned
// into a temporary directory. --dry-run prints the plan (the directories
// deleted, the commit message, the note on the gate) and writes nothing, on
// GitHub or in git. --no-push commits in the clone and stops
// there: a run without it pushes that commit. --hub-repository names the
// hub, the showcase the names are revoked from: the skill knows no hub of
// its own.
//
// The installer a user already downloaded stays theirs: /<name> of
// the hub answers nothing after the deploy.
//
// The environment, for a dry run: INSTALL_ACTION_BIN (the check: a path to
// bin/install-action.mjs; else npx of the commit of this skill's version,
// read with git ls-remote, or of its tag without the network).

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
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

const git = (dir, ...args) => {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (err) {
    const why = String(err.stderr || err.message).trim().split('\n').at(-1)
    fail(`git ${args[0]} failed (${why})${args[0] === 'push' ? '; the commit stays local: run again, it pushes it' : ''}`)
  }
}

export async function revoke({ names, reason, catalog, hub, dryRun = false, push = true, env = process.env, log = console.log }) {
  // the hub is named, never assumed
  if (!catalog) misuse('--hub-repository OWNER/NAME: the hub the names are revoked from')
  if (!names.length || names.some((n) => !NAME.test(n))) misuse(`names: the names of the hub as arguments, such as maintainer; got ${names.map((n) => JSON.stringify(n)).join(' ') || 'none'}`)
  if (!reason || /[\r\n]/.test(reason)) misuse('--reason: one line, why the names are revoked; the commit keeps it')
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(catalog)) misuse(`--hub-repository ${catalog}: OWNER/NAME`)
  const org = catalog.split('/')[0]

  // 1. the hub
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
    // the clone is of the hub named, both ways: where it fetches from and where it pushes to, on GitHub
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
    if (!paths.length) {
      // the names left the hub before: their publishers are read from the
      // commit before the one that removed them
      const { publishers, unknown } = publishersOf(dir, names, { before: true })
      gateNote({ org, catalog, publishers, unknown, log })
    }
    if (!paths.length && ahead.length) {
      if (!push) {
        log(`${catalog}: the revoke commit is in ${dir} already, not pushed (--no-push); run again without it to push`)
        return { changed: false }
      }
      // the hub may have moved since: the commit goes on top of it, checked again
      git(dir, 'rebase', '--quiet', 'origin/main')
      const again = checkHub(dir, env, log)
      if (again.status !== 0) fail(`the check of the hub refuses the hub without ${names.join(', ')}; the revoke commit stays local, not pushed:\n${again.output.trim()}`)
      git(dir, 'push', '--quiet', 'origin', 'main')
      log(`${catalog}: the revoke commit of an interrupted run is pushed now (${git(dir, 'rev-parse', '--short', 'HEAD')})`)
      return { changed: true }
    }
    if (!paths.length) {
      log(`${catalog}: holds none of ${names.join(', ')}; nothing to commit`)
      return { changed: false }
    }
    // the publishers of the names, by the records the hub holds: the gate
    // admits them, and stays as it is
    // a name that left the hub before is read from the commit before the
    // one that removed it, the others from the clone
    const { publishers, unknown } = mergePublishers(names.map((n) => publishersOf(dir, [n], { before: !paths.includes(`catalog/${n}`) && !paths.includes(`history/${n}`) })))
    const message = [
      `chore(${names.join(', ')}): revoke`,
      '',
      `${reason}`,
      '',
      `Deleted: ${paths.join(', ')}.`,
      '',
      ...names.map((n) => `Revoked: ${n}`),
      `Publisher: octomation/install-action@v${version()} (revoke)`,
    ].join('\n')
    if (dryRun) {
      log(`${catalog}: would delete ${paths.join(', ')} in one commit, after the check of the hub (the clone as it is, not fetched)${push ? ', and push it' : ', not pushed (--no-push)'}; the message:\n${message.replace(/^/gm, '  ')}`)
      gateNote({ org, catalog, publishers, unknown, log })
      return { changed: false }
    }
    git(dir, 'rm', '-r', '--quiet', ...paths)
    const check = checkHub(dir, env, log)
    if (check.status !== 0) {
      git(dir, 'reset', '--quiet', '--hard', 'HEAD')
      fail(`the check of the hub refuses the hub without ${names.join(', ')}; nothing committed:\n${check.output.trim()}`)
    }
    git(dir, 'commit', '--quiet', '-m', message)
    gateNote({ org, catalog, publishers, unknown, log })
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

// publishersOf reads the publishers of the names: { publishers: [{ id,
// repository, names }], one per repository_id, unknown: [names] }. A name's
// record, else a file of its history, gives its repository_id: in the clone
// as it is, or, with before, at the parent of the last commit that touched
// the name's directories (the revoke that removed them). A name of which
// nothing reads is unknown.
export function publishersOf(dir, names, { before = false } = {}) {
  const by = new Map()
  const unknown = []
  const quiet = (...args) => {
    try {
      return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      return null
    }
  }
  const idOf = (text) => {
    try {
      const r = JSON.parse(text)
      return Number.isSafeInteger(r?.repository_id) && r.repository_id > 0 ? { id: r.repository_id, repository: typeof r.repository === 'string' ? r.repository : null } : null
    } catch {
      return null
    }
  }
  for (const n of names) {
    const paths = [`catalog/${n}/index.json`]
    let read
    if (before) {
      const last = quiet('log', '-1', '--format=%H', '--', `catalog/${n}`, `history/${n}`)?.trim()
      const rev = last ? `${last}^` : null
      if (rev) paths.push(...(quiet('ls-tree', '--name-only', rev, `history/${n}/`) || '').split('\n').filter((f) => f.endsWith('.json')))
      read = (p) => (rev ? quiet('show', `${rev}:${p}`) : null)
    } else {
      const h = join(dir, 'history', n)
      if (existsSync(h)) paths.push(...readdirSync(h).filter((f) => f.endsWith('.json')).map((f) => `history/${n}/${f}`))
      read = (p) => {
        try {
          return readFileSync(join(dir, p), 'utf8')
        } catch {
          return null
        }
      }
    }
    let found = null
    for (const p of paths) {
      const text = read(p)
      found = text === null ? null : idOf(text)
      if (found) break
    }
    if (!found) {
      unknown.push(n)
      continue
    }
    const p = by.get(found.id) ?? { id: found.id, repository: found.repository, names: [] }
    p.names.push(n)
    by.set(found.id, p)
  }
  return { publishers: [...by.values()], unknown }
}

// mergePublishers joins the results of publishersOf, one per repository_id.
function mergePublishers(results) {
  const by = new Map()
  const unknown = []
  for (const r of results) {
    unknown.push(...r.unknown)
    for (const p of r.publishers) {
      const q = by.get(p.id)
      if (q) q.names.push(...p.names)
      else by.set(p.id, { ...p, names: [...p.names] })
    }
  }
  return { publishers: [...by.values()], unknown }
}

// DEL is the jq program of the removal, the action's own (scripts/gate.mjs):
// it fails unless the value is of the form, so it never writes over a
// broken gate or one of both forms.
const DEL = `if type=="object" and all(keys[]; test("^[1-9][0-9]*$")) and all(.[]; type=="string") then del(.[$id]) else error("${VARIABLE} is not in the form {\\"<repository id>\\": \\"owner/repo\\"}") end`

// removal is the command that takes a repository out of the gate, read
// back: the owner runs it, revoke never does.
export function removal(org, id) {
  return (
    `v="$(gh variable get ${VARIABLE} --org ${org})" ` +
    `&& v="$(printf '%s' "$v" | jq -ce --arg id ${id} '${DEL}')" ` +
    `&& gh api -X PATCH orgs/${org}/actions/variables/${VARIABLE} -f value="$v" ` +
    `&& gh variable get ${VARIABLE} --org ${org} | jq -e '.["${id}"] == null'`
  )
}

// gateNote says that the gate stays, what that means for the names, and how
// its owner takes a publisher out if that is the decision.
function gateNote({ org, catalog, publishers, unknown = [], log }) {
  for (const p of publishers) {
    const who = p.repository ?? 'the repository'
    log(
      `${VARIABLE} of ${org} is not changed: it admits publishers, not names, and ${who} (repository ${p.id}) stays admitted. ` +
        `So ${p.names.join(', ')} can come back: the next release of ${who} publishes ${p.names.length > 1 ? 'them' : 'it'} again unless it drops its install step or its key is removed, and the line of ${p.names.length > 1 ? 'each' : 'it'} in ownership.yml stays: revoke does not free a name; removing its line does, a maintainer's commit. ` +
        `If ${who} should publish no installer to ${catalog} any more, the owner of ${org} removes its key; this also stops every other installer of ${who}, not only ${p.names.join(', ')}: ` +
        removal(org, p.id),
    )
  }
  if (unknown.length) {
    log(`${VARIABLE} of ${org} is not changed; the publisher of ${unknown.join(', ')} is not known here: no record or file of the history of ${unknown.length > 1 ? 'them' : 'it'} could be read, so no command to remove its key is given`)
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
// deploys; it reads no gate.
export function checkHub(dir, env, log) {
  const cmd = checkCommand(['check', '--root', dir], env, log)
  const r = spawnSync(cmd[0], cmd[1], { env, encoding: 'utf8' })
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
  const usage = 'usage: node revoke.mjs <name>... --hub-repository OWNER/NAME --reason TEXT [--hub DIR] [--dry-run] [--no-push]'
  const opts = {}
  const names = []
  for (let i = 0; i < args.length; i++) {
    if (['--reason', '--hub', '--hub-repository'].includes(args[i])) {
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
    await revoke({ names, reason: opts['--reason'], catalog: opts['--hub-repository'], hub: opts['--hub'], dryRun: Boolean(opts['--dry-run']), push: !opts['--no-push'] })
  } catch (err) {
    if (!(err instanceof RevokeError)) throw err
    console.error(err.message)
    process.exitCode = err.usage ? 2 : 1
  }
}
