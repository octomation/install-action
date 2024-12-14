// The commands of bin/install-action.mjs: render prints the installer of a
// release, from a GoReleaser dist directory or from the release itself,
// shared with the action's command render; check checks the records of a
// catalog, with the functions publish runs before its commit.

import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'

import { readDist, releaseModel, UsageError } from './artifacts.mjs'
import { checkCatalog } from './check.mjs'
import { client } from './github.mjs'
import { checkName, defaultName, render, REPOSITORY } from './installer.mjs'
import { releaseMeta, sourceRelease } from './publish.mjs'
import { compareVersions, parseVersion } from './record.mjs'

export const USAGE = `usage: install-action render [--dist DIR | --release TAG] [--repository OWNER/NAME]
                             [--name NAME] [--ids ID,...] [--since TAG] [--output FILE]
       install-action check [--root DIR] [--gate required]

Prints the installer of a GoReleaser release: from the metadata.json and
artifacts.json of a dist directory (default dist), or downloaded from the
GitHub release TAG (release.include_meta). The installer is the one a
catalog would get, whatever the catalog: it names no address. --since is
the oldest release it installs, the tag of the release by default: a
preview reads no history. --repository defaults to GITHUB_REPOSITORY, then
to the origin remote; --name to the repository name. GITHUB_TOKEN, if set,
reads the release.

check checks the records of a catalog at DIR (default .): every directory
catalog/<name>/ holds exactly index.json and install.sh, the record passes
schema/install.cue and agrees with its installer. With PUB_INSTALL in the
environment, every record not written by hand is admitted for its
repository_id; --gate required fails without PUB_INSTALL. Each problem is
one line on stderr; exit 1 when there is one.`

// originRepository reads owner/name from the origin remote of a checkout.
export function originRepository(cwd) {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    return url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] || null
  } catch {
    return null
  }
}

export const splitIds = (s) =>
  (s || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)

// renderCommand returns { script, model, name, repository, since }. opts:
// dist, release, repository, name, ids, since, cwd, generator;
// deps.sourceClient in tests.
export async function renderCommand(opts, deps = {}) {
  const env = deps.env || process.env
  const repository = opts.repository || env.GITHUB_REPOSITORY || originRepository(opts.cwd || process.cwd())
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`--repository: ${repository || 'unknown'} is not owner/name`)
  if (opts.dist && opts.release) throw new UsageError('--dist and --release exclude each other')
  const name = checkName(opts.name || defaultName(repository.split('/')[1]))
  if (opts.since && !parseVersion(opts.since)) throw new UsageError(`--since ${opts.since}: release tags look like vX.Y.Z`)
  let dist
  if (opts.release) {
    const src = deps.sourceClient || client(env.GITHUB_TOKEN)
    dist = await releaseMeta(src, repository, await sourceRelease(src.rest, repository, opts.release))
  } else {
    dist = readDist(opts.dist || 'dist')
  }
  const model = releaseModel(dist, { ids: opts.ids, allowSnapshot: true })
  // the tag of the dist, a snapshot's too
  const since = opts.since || model.tag
  if (opts.since && parseVersion(model.tag) && compareVersions(opts.since, model.tag) > 0) throw new UsageError(`--since ${opts.since} is later than ${model.tag}`)
  const script = render(model, { repository, name, generator: opts.generator, since })
  return { script, model, name, repository, since }
}

// cli runs bin/install-action.mjs: exit 0 done, 1 refused, 2 usage.
export async function cli(argv, io = {}) {
  const out = io.stdout || process.stdout
  const err = io.stderr || process.stderr
  const [command, ...rest] = argv
  if (!command || command === '-h' || command === '--help' || command === 'help') {
    out.write(`${USAGE}\n`)
    return command ? 0 : 2
  }
  if (command === 'check') return checkCommand(rest, { out, err, env: io.env, cue: io.cue })
  if (command !== 'render') {
    err.write(`unknown command ${command}\n${USAGE}\n`)
    return 2
  }
  let values
  try {
    ;({ values } = parseArgs({
      args: rest,
      options: {
        dist: { type: 'string' },
        release: { type: 'string' },
        repository: { type: 'string' },
        name: { type: 'string' },
        ids: { type: 'string' },
        since: { type: 'string' },
        output: { type: 'string', short: 'o' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
    }))
  } catch (e) {
    err.write(`${e.message}\n${USAGE}\n`)
    return 2
  }
  if (values.help) {
    out.write(`${USAGE}\n`)
    return 0
  }
  try {
    const { script, model } = await renderCommand({ ...values, ids: splitIds(values.ids) }, io.deps)
    if (model.snapshot) err.write(`note: ${model.version} is a snapshot of ${model.tag}; the installer names files by the version of the release it installs\n`)
    if (values.output) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(values.output, script, { mode: 0o755 })
    } else {
      out.write(script)
    }
    return 0
  } catch (e) {
    err.write(`${e.message}\n`)
    return e instanceof UsageError ? 2 : 1
  }
}

// checkCommand runs install-action check: exit 0 when every record passes,
// 1 with a problem, 2 for usage.
async function checkCommand(args, { out, err, env = process.env, cue }) {
  let values
  try {
    ;({ values } = parseArgs({
      args,
      options: {
        root: { type: 'string' },
        gate: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
    }))
    if (values.gate !== undefined && values.gate !== 'required') throw new UsageError(`--gate takes required, not ${values.gate}`)
  } catch (e) {
    err.write(`${e.message}\n${USAGE}\n`)
    return 2
  }
  if (values.help) {
    out.write(`${USAGE}\n`)
    return 0
  }
  try {
    const { records, problems } = await checkCatalog({ root: values.root || '.', gate: values.gate, env, ...(cue && { cue }) })
    for (const p of problems) err.write(`${p}\n`)
    if (problems.length) return 1
    out.write(`${records} record(s): each a whole pair${env.PUB_INSTALL ? ', admitted by PUB_INSTALL' : ''}\n`)
    return 0
  } catch (e) {
    err.write(`${e.message}\n`)
    return 1
  }
}
