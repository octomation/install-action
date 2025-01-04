// The commands of bin/install-action.mjs: render prints the installer of a
// release, from a GoReleaser dist directory or from the release itself,
// shared with the action's command render; check checks the records of a
// catalog, with the functions publish runs before its commit; preview is
// the check of a publisher; link prints the link of the channel.

import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'

import { readFileSync } from 'node:fs'

import { readDist, RefusedError, UsageError } from './artifacts.mjs'
import { checkCatalog } from './check.mjs'
import { EventInputError } from './event.mjs'
import { fromEnv } from './offline.mjs'
import { preview } from './preview.mjs'
import { GORELEASER, makeModel } from './config.mjs'
import { ensureCue } from '@octolab/hugs/cue'
import { client } from './github.mjs'
import { checkName, defaultName, render, REPOSITORY } from './installer.mjs'
import { checkShowcase, hubLinks, link } from './link.mjs'
import { sourceConfig, sourceRelease } from './publish.mjs'
import { verifyPublished } from './published.mjs'
import { compareVersions, parseVersion } from './record.mjs'
import { verifyDist } from './version.mjs'

export const USAGE = `usage: install-action render [--dist DIR | --release TAG [--config PATH] | --config FILE --tag TAG]
                             [--repository OWNER/NAME] [--name NAME] [--ids ID,...]
                             [--since TAG] [--output FILE]
       install-action check [--root DIR]
       install-action preview (--event-file FILE|- | --repository-file FILE|-)
                              [--path DIR] [--repository OWNER/NAME] [--name NAME]
                              [--config PATH] [--ids ID,...] [--since TAG]
                              [--version-command CMD] [--notice TEXT]
       install-action verify-dist --dist DIR [--path DIR] [--config PATH]
                                  [--ids ID,...] [--version-command CMD]
       install-action link --catalog-repository OWNER/NAME [--tag TAG] [--repository OWNER/NAME]
                           [--name NAME] [--since TAG] [--config PATH] [--ids ID,...]
                           [--output FILE]
       install-action link --hub DIR --catalog-repository OWNER/NAME [--output FILE]

Prints the installer of a project's GoReleaser releases, made from its
GoReleaser configuration and checked against what GoReleaser built: the
config.yaml of a dist directory (default dist) with its metadata.json and
artifacts.json, or the configuration of the repository at TAG (--config
names its path), checked against the assets of the GitHub release TAG and
the sums of its checksums file. --config FILE --tag TAG makes a
preview from a local file with the defaults of GoReleaser ${GORELEASER},
compared with nothing. The installer is the one a catalog would get,
whatever the catalog: it names no address. --since is the oldest release
it installs, the tag of the release by default: a preview reads no
history. --repository defaults to GITHUB_REPOSITORY, then to the origin
remote; --name to the repository name. GITHUB_TOKEN, if set, reads the
release.

check checks the records of a catalog at DIR (default .): ownership.yml at
its root holds the installer names, one line per name, <name>:
{"<repository id>": "owner/repo"}, sorted, nothing else; every directory
catalog/<name>/ holds index.json and install.sh, and icon.svg when the
record names it; the record passes #InstallRecord of the contract
(schema/hugs/) and agrees with its installer; every file of
history/<name>/ passes #InstallVersion and names an installer that
installs its version. A file of the previous contract (publisher, link or
install in it) is refused with the fix. An installer downloads from the
record's repository, or from an earlier name that GitHub confirms is the
same repository: GET /repos/OWNER/REPO with GITHUB_TOKEN or GH_TOKEN when
set, else without a token; a name GitHub cannot confirm, the network down
included, is a problem. An installer name belongs to the repository of its
line in ownership.yml: a name with a record or a history and no line is a
problem, and so is a record or a file of the history of another
repository_id than its line; a line without records reserves the name.
check reads no organization variable: PUB_INSTALL admits publishers, and
only publish reads it, and the gate never reads ownership.yml. Each problem is
one line on stderr, each warning a line "warning: ..."; exit 1 when there
is a problem.

preview is the pure, zero-network check of a publisher before its tag, the
action's command: check: it reads repository metadata from an explicit local
JSON input (--event-file for a GitHub Actions event payload with .repository,
or --repository-file for a bare GitHub repository object; pass - for stdin),
reads README.md, docs/public/icon.svg, .github/hugs.json and the GoReleaser
configuration of the working copy at DIR (default .) in pure JS without cue
or network calls, and prints the record the catalog would get without the
fields of the release, and the warnings; exit 1 on a form error of the card,
a repository identity mismatch against --repository / GITHUB_REPOSITORY or
GITHUB_REPOSITORY_ID, a kind against the service block of brews, a
configuration the model does not read, a version-command that does not match
the binaries, or a --since that is no release tag.

verify-dist checks a local GoReleaser snapshot dist directory (--dist DIR,
after goreleaser release --snapshot --clean) against the working copy's
GoReleaser configuration and, when --version-command is given, unpacks the
archive for this machine and verifies that the command prints the snapshot
version. Exit 0 on pass, 1 on refusal, 2 on usage.

link prints the link the other channels of the release put into their
records about this installer, #InstallRef of the contract, one JSON
object: the type install, the showcase (--catalog-repository), the name of
the installer there, the tag, the input --since or null, and the platforms
of the GoReleaser configuration at TAG, read through the API (GITHUB_TOKEN,
if set); without --tag, the latest stable release. It holds no address and
no command. No link prints nothing, writes no --output and says why on
stderr, exit 0: a private repository, a tag that is no stable vX.Y.Z, a
release that is missing, a draft or a prerelease. link --hub reads the
records of a working copy of the showcase at DIR and prints the links of
all of them by repository_id, each of the tag and the since of its record;
a repository with several names gives the link of its main one (the name
equal to the repository's, else the newest tag), and a notice names the
others.`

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
// dist, release, config, tag, repository, name, ids, since, cwd,
// generator; deps.sourceClient and deps.cue in tests.
export async function renderCommand(opts, deps = {}) {
  const env = deps.env || process.env
  const repository = opts.repository || env.GITHUB_REPOSITORY || originRepository(opts.cwd || process.cwd())
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`--repository: ${repository || 'unknown'} is not owner/name`)
  if (opts.dist && opts.release) throw new UsageError('--dist and --release exclude each other')
  const preview = opts.config && !opts.release
  if (preview && opts.dist) throw new UsageError('--config FILE makes a preview; --dist reads the config.yaml GoReleaser wrote there')
  if (preview && !opts.tag) throw new UsageError('--config FILE needs --tag TAG: the release the preview names its files after')
  if (opts.tag && !preview) throw new UsageError('--tag goes with --config FILE; --dist and --release take the tag of the release')
  if (opts.tag && !parseVersion(opts.tag)) throw new UsageError(`--tag ${opts.tag}: release tags look like vX.Y.Z`)
  const name = checkName(opts.name || defaultName(repository.split('/')[1]))
  if (opts.since && !parseVersion(opts.since)) throw new UsageError(`--since ${opts.since}: release tags look like vX.Y.Z`)
  let source
  if (preview) {
    let text
    try {
      text = readFileSync(opts.config, 'utf8')
    } catch (err) {
      throw new UsageError(`${opts.config}: ${err.code === 'ENOENT' ? 'not found' : err.message}`)
    }
    source = { config: { text, file: opts.config }, tag: opts.tag }
  } else if (opts.release) {
    // as publish: the configuration at the tag, held against the assets and
    // the checksums of the release
    const src = deps.sourceClient || client(env.GITHUB_TOKEN)
    const release = await sourceRelease(src.rest, repository, opts.release)
    const config = await sourceConfig(src.rest, repository, opts.release, opts.config)
    const cue = deps.cue || (() => ensureCue({ env }))
    const model = await makeModel({ config, tag: opts.release }, { ids: opts.ids, cue })
    await verifyPublished({ src, repository, release, model })
    // held against the published release: no preview any more
    model.preview = false
    const since = opts.since || model.tag
    if (opts.since && compareVersions(opts.since, model.tag) > 0) throw new UsageError(`--since ${opts.since} is later than ${model.tag}`)
    const script = render(model, { repository, name, generator: opts.generator, since })
    return { script, model, name, repository, since }
  } else {
    const dir = opts.dist || 'dist'
    source = readDist(dir)
    if (!source.config) throw new RefusedError(`${dir}/config.yaml: not found; GoReleaser v2 writes it beside metadata.json`)
  }
  const model = await makeModel(source, { ids: opts.ids, allowSnapshot: true, cue: deps.cue || (() => ensureCue({ env })) })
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
  if (command === 'link') return linkCommand(rest, { out, err, env: io.env || process.env, deps: io.deps })
  if (command === 'preview') return previewCommand(rest, { out, err, env: io.env || process.env, deps: io.deps, stdin: io.stdin })
  if (command === 'verify-dist') return verifyDistCommand(rest, { out, err, env: io.env || process.env, deps: io.deps })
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
        config: { type: 'string' },
        tag: { type: 'string' },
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
    if (model.preview) {
      err.write(`preview: the installer of ${model.tag} made from ${values.config} with the defaults of GoReleaser ${GORELEASER}; nothing GoReleaser built is compared with it\n`)
    }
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
    const { records, problems, warnings } = await checkCatalog({ root: values.root || '.', env, ...(cue && { cue }) })
    for (const p of problems) err.write(`${p}\n`)
    for (const w of warnings) err.write(`warning: ${w}\n`)
    if (problems.length) return 1
    out.write(`${records} record(s): each a whole pair, each name of one repository\n`)
    return 0
  } catch (e) {
    err.write(`${e.message}\n`)
    return 1
  }
}

// previewCommand runs install-action preview: pure zero-network check.
// exit 0 when the check passes, 1 with a problem, 2 for usage.
async function previewCommand(args, { out, err, env, deps = {}, stdin }) {
  let values
  try {
    ;({ values } = parseArgs({
      args,
      options: {
        path: { type: 'string' },
        'event-file': { type: 'string' },
        'repository-file': { type: 'string' },
        repository: { type: 'string' },
        name: { type: 'string' },
        config: { type: 'string' },
        dist: { type: 'string' },
        ids: { type: 'string' },
        since: { type: 'string' },
        'version-command': { type: 'string' },
        notice: { type: 'string' },
        'catalog-repository': { type: 'string' },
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
  if (values.dist !== undefined) {
    err.write('--dist is gone from preview; use install-action verify-dist instead\n')
    return 2
  }
  if (values['catalog-repository'] !== undefined) {
    err.write('--catalog-repository is not taken by preview; preview makes zero network calls and reads no catalog\n')
    return 2
  }
  const path = values.path || '.'
  try {
    const r = await preview(
      {
        path,
        eventFile: values['event-file'],
        repositoryFile: values['repository-file'],
        allowStdin: true,
        stdin,
        repository: values.repository || env.GITHUB_REPOSITORY || undefined,
        repositoryId: env.GITHUB_REPOSITORY_ID || undefined,
        name: values.name,
        config: values.config,
        ids: splitIds(values.ids),
        since: values.since,
        versionCommand: values['version-command'],
        notice: values.notice,
      },
      { log: (m) => err.write(`${m}\n`), warn: (m) => err.write(`warning: ${m}\n`), ...deps },
    )
    out.write(`${JSON.stringify(r.preview, null, 2)}\n`)
    for (const p of r.problems) err.write(`refused: ${p}\n`)
    return r.problems.length ? 1 : 0
  } catch (e) {
    err.write(`${e.message}\n`)
    return e instanceof UsageError || e instanceof EventInputError ? 2 : 1
  }
}

// verifyDistCommand runs install-action verify-dist: verifies a local
// GoReleaser snapshot dist directory and optionally executes version-command.
// exit 0 on pass, 1 on refusal, 2 on usage.
async function verifyDistCommand(args, { out, err, deps = {} }) {
  let values
  try {
    ;({ values } = parseArgs({
      args,
      options: {
        dist: { type: 'string' },
        path: { type: 'string' },
        config: { type: 'string' },
        ids: { type: 'string' },
        'version-command': { type: 'string' },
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
    const r = await verifyDist(
      {
        dist: values.dist,
        path: values.path || '.',
        config: values.config,
        ids: splitIds(values.ids),
        versionCommand: values['version-command'],
      },
      { log: (m) => err.write(`${m}\n`), warn: (m) => err.write(`warning: ${m}\n`), ...deps },
    )
    for (const p of r.problems) err.write(`refused: ${p}\n`)
    if (r.problems.length) return 1
    out.write(
      `${r.built.project} ${r.built.version}: ${r.built.platforms.length} platform(s)` +
        (r.versionResult?.status === 'ok' ? `, version-command ok (${r.versionResult.output})` : '') +
        '\n',
    )
    return 0
  } catch (e) {
    err.write(`${e.message}\n`)
    return e instanceof UsageError ? 2 : 1
  }
}

// linkCommand runs install-action link: exit 0 with a link or none, 1 when
// the release cannot be read, 2 for usage.
async function linkCommand(args, { out, err, env, deps = {} }) {
  let values
  try {
    ;({ values } = parseArgs({
      args,
      options: {
        hub: { type: 'string' },
        'catalog-repository': { type: 'string' },
        tag: { type: 'string' },
        repository: { type: 'string' },
        name: { type: 'string' },
        since: { type: 'string' },
        config: { type: 'string' },
        ids: { type: 'string' },
        output: { type: 'string', short: 'o' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
    }))
    if (values.hub !== undefined) {
      const extra = ['tag', 'repository', 'name', 'since', 'config', 'ids'].filter((k) => values[k] !== undefined)
      if (extra.length) throw new UsageError(`--hub reads the records of the hub; it takes no ${extra.map((k) => `--${k}`).join(', ')}`)
      if (!values.hub) throw new UsageError('--hub: the root of a working copy of the hub')
    }
    if (!values.help) checkShowcase(values['catalog-repository'])
  } catch (e) {
    err.write(`${e.message}\n${USAGE}\n`)
    return 2
  }
  if (values.help) {
    out.write(`${USAGE}\n`)
    return 0
  }
  const write = async (value) => {
    const text = `${JSON.stringify(value, null, 2)}\n`
    if (values.output) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(values.output, text)
    } else {
      out.write(text)
    }
  }
  try {
    if (values.hub !== undefined) {
      const { links, skipped, notices } = hubLinks(values.hub, values['catalog-repository'])
      for (const s of skipped) err.write(`warning: ${s}\n`)
      for (const n of notices) err.write(`notice: ${n}\n`)
      await write(links)
      err.write(`${Object.keys(links).length} link(s)\n`)
      return 0
    }
    const offline = fromEnv(env)
    const r = await link(
      {
        catalog: values['catalog-repository'],
        tag: values.tag,
        repository: values.repository || env.GITHUB_REPOSITORY || originRepository(process.cwd()),
        name: values.name,
        since: values.since,
        config: values.config,
        ids: splitIds(values.ids),
        githubToken: env.GITHUB_TOKEN,
      },
      { ...(offline && { sourceClient: offline.sourceClient }), ...deps },
    )
    if (!r.link) {
      err.write(`no link: ${r.why}\n`)
      return 0
    }
    await write(r.link)
    return 0
  } catch (e) {
    err.write(`${e.message}\n`)
    return e instanceof UsageError ? 2 : 1
  }
}
