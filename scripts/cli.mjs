// The render command: prints the installer of a release, from a GoReleaser
// dist directory or from the release itself. Shared by the action's command
// render and bin/install-action.mjs.

import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'

import { readDist, RefusedError, releaseModel, UsageError } from './artifacts.mjs'
import { client } from './github.mjs'
import { checkName, defaultName, render, REPOSITORY, scriptURL } from './installer.mjs'
import { catalogSite, releaseMeta, siteNotice, sourceRelease } from './publish.mjs'

export const USAGE = `usage: install-action render (--catalog OWNER/NAME | --catalog-url URL)
                              [--dist DIR | --release TAG] [--repository OWNER/NAME]
                              [--name NAME] [--ids ID,...] [--output FILE]

Prints the installer of a GoReleaser release: from the metadata.json and
artifacts.json of a dist directory (default dist), or downloaded from the
GitHub release TAG (release.include_meta). The installer names where it is
served: <website><name>, the website of the --catalog repository on GitHub,
else its raw dist/<name>. --catalog-url names another site instead, for a
preview without GitHub. --repository defaults to GITHUB_REPOSITORY, then to
the origin remote; --name to the repository name. GITHUB_TOKEN, if set,
reads the release and the catalog.`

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

// renderCommand returns { script, model, name, repository, url, notice }:
// notice says why the URL is the raw file on GitHub. opts: dist,
// release, repository, name, ids, catalog, site, names (how the caller spells
// the catalog's inputs in messages), cwd, generator; deps.sourceClient in
// tests.
export async function renderCommand(opts, deps = {}) {
  const env = deps.env || process.env
  const repository = opts.repository || env.GITHUB_REPOSITORY || originRepository(opts.cwd || process.cwd())
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`--repository: ${repository || 'unknown'} is not owner/name`)
  if (opts.dist && opts.release) throw new UsageError('--dist and --release exclude each other')
  const names = opts.names
  const catalogWord = names?.catalog || 'catalog-repository'
  if (opts.catalog && !REPOSITORY.test(opts.catalog)) throw new UsageError(`${catalogWord} ${opts.catalog} is not owner/name`)
  const name = checkName(opts.name || defaultName(repository.split('/')[1]))
  let src = deps.sourceClient
  const github = () => (src ||= client(env.GITHUB_TOKEN))
  // the site the catalog names on GitHub, unless the caller names one
  let site = opts.site
  let notice = null
  if (!site && opts.catalog) {
    const where = await catalogSite(github().rest, opts.catalog)
    if (!where.readable) throw new RefusedError(`${opts.catalog}: the catalog is not readable on GitHub${env.GITHUB_TOKEN ? ' with the token' : '; set GITHUB_TOKEN for a private one'}`)
    site = where.site
    if (!site) notice = siteNotice(opts.catalog, where, scriptURL(name, { catalog: opts.catalog }))
  }
  const url = scriptURL(name, { catalog: opts.catalog, site, ...(names && { names }) })
  let dist
  if (opts.release) {
    src = github()
    dist = await releaseMeta(src, repository, await sourceRelease(src.rest, repository, opts.release))
  } else {
    dist = readDist(opts.dist || 'dist')
  }
  const model = releaseModel(dist, { ids: opts.ids, allowSnapshot: true })
  const script = render(model, { repository, name, generator: opts.generator, url })
  return { script, model, name, repository, url, notice }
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
        catalog: { type: 'string' },
        'catalog-url': { type: 'string' },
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
    const { script, model, notice } = await renderCommand({ ...values, site: values['catalog-url'], names: { site: '--catalog-url', catalog: '--catalog' }, ids: splitIds(values.ids) }, io.deps)
    if (notice) err.write(`note: ${notice}\n`)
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
