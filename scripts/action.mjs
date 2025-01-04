#!/usr/bin/env node
// The action's entry point: maps the inputs from action.yml to check,
// publish, link or render, writes the outputs and the step summary.
// Every warning of the run, a note that asks the owner or a maintainer to
// do something, is an annotation and a bullet of the block "Needs
// attention", written first in the step summary (scripts/attention.mjs).
// INSTALL_ACTION_OFFLINE names the file of the mode without the network
// (scripts/offline.mjs): the API answered from directories, the commit
// written to one. Exit codes: 0 success or
// nothing to do, 1 refused or an API failure, 2 usage.

import { appendFileSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { RefusedError, UsageError } from './artifacts.mjs'
import { collector, TITLE } from './attention.mjs'
import { checkCatalog } from './check.mjs'
import { renderCommand, splitIds } from './cli.mjs'
import { EventInputError } from './event.mjs'
import { client } from './github.mjs'
import { REPOSITORY } from './installer.mjs'
import { link } from './link.mjs'
import { fromEnv } from './offline.mjs'
import { preview } from './preview.mjs'
import { latestRelease, publish } from './publish.mjs'
import { scriptPath } from './record.mjs'

// VERSION is the action's own version, from package.json: written_by of its
// records, the Publisher of its commits, and the # generator: line of its installers,
// whatever ref the workflow pins (a tag, a commit, a branch). cd refuses a
// tag that differs from it.
export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

// input reads an action input the way @actions/core does.
const input = (name, env = process.env) => (env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`] || '').trim()

// escape keeps a message on one workflow command line.
export const escape = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

const OUTPUTS = ['decision', 'changed', 'catalog-commit', 'name', 'script-path', 'script-file', 'version', 'link']

function writeOutputs(out, env) {
  if (!env.GITHUB_OUTPUT) return
  const lines = OUTPUTS.filter((k) => out[k] !== undefined).map((k) => `${k}=${String(out[k]).replace(/[\r\n]/g, ' ')}\n`)
  appendFileSync(env.GITHUB_OUTPUT, lines.join(''))
}

// writeSummary writes the block of the warnings, then the table of the
// installer.
function writeSummary(out, env, dryRun, catalog, notes) {
  if (!env.GITHUB_STEP_SUMMARY) return
  const cell = (s) => String(s ?? '').replace(/[|\r\n<>`]/g, ' ')
  const rows = [
    '| Installer | Release | Decision | Platforms |',
    '|:--|:--|:--|:--|',
    `| ${cell(out['script-path'])} | ${cell(out.version)} | ${cell(out.decision)}${dryRun ? ' (dry run)' : ''} | ${cell(out.platforms) || '—'} |`,
  ]
  appendFileSync(env.GITHUB_STEP_SUMMARY, `${notes.take()}### ${cell(catalog || 'Installer')}\n\n${rows.join('\n')}\n`)
}

// writeAttention writes the warnings not written yet, alone: of a command
// with no table of its own, or of a run that failed.
function writeAttention(env, notes) {
  const block = notes.take()
  if (block && env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, block)
}

const boolean = (name, env) => {
  const v = input(name, env) || 'false'
  if (!['true', 'false'].includes(v)) throw new UsageError(`${name} must be true or false, not ${v}`)
  return v === 'true'
}

// The input tag is the released tag; empty, publish, link and render take
// the latest stable release of the repository, read through the API.
const tagOf = (env) => input('tag', env)

// Inputs a command does not take: given, they are a usage error (exit 2).
// github-token is omitted from check because action.yml defaults it to
// github.token; check ignores it and makes zero network calls.
const FOREIGN = {
  check: ['catalog-repository', 'token', 'tag', 'dry-run', 'links', 'link-file', 'repository', 'dist'],
  publish: ['event-file', 'repository-file'],
  link: ['event-file', 'repository-file'],
  render: ['event-file', 'repository-file'],
}

export async function main(env = process.env, deps = {}) {
  const command = input('command', env) || 'publish'
  const workspace = env.GITHUB_WORKSPACE || process.cwd()
  const at = (p) => (p ? (isAbsolute(p) ? p : resolve(workspace, p)) : '')
  const writtenBy = `${env.GITHUB_ACTION_REPOSITORY || 'octomation/install-action'}@v${VERSION}`
  const notes = collector({ title: TITLE, log: deps.log || console.log, warn: deps.warn })
  deps = { ...deps, warn: notes.warn }
  try {
    if (command === 'vet') {
      const result = await checkCatalog({ root: at(input('path', env) || '.'), env, ...(deps.cue && { cue: deps.cue }) })
      for (const warning of result.warnings) notes.warn(warning)
      if (result.problems.length) throw new RefusedError(result.problems.join('\n'))
      writeOutputs({ decision: 'pass', changed: false }, env)
      console.log(`${result.records} record(s): each a whole pair, each name of one repository`)
      writeAttention(env, notes)
      return 0
    }
    if (FOREIGN[command]) {
      const foreign = FOREIGN[command].filter((n) => input(n, env) && !(n === 'dry-run' && input(n, env) === 'false'))
      if (foreign.length) {
        const hint = command === 'check' && foreign.includes('dist') ? '; run install-action verify-dist locally on a snapshot dist instead' : ''
        throw new UsageError(`${command} does not take the input(s): ${foreign.join(', ')}${hint}`)
      }
    }
    if (command !== 'check') {
      const offline = fromEnv(env)
      if (offline) {
        // no network: the public ownership.yml is not fetched, the catalog client answers it
        deps = { sourceClient: offline.sourceClient, catalogClient: offline.catalogClient, fetch: async () => ({ ok: false, status: 503 }), ...deps }
        console.log(`offline: the API from ${offline.config.snapshots}, the catalog written to ${offline.config.out}`)
      }
    }
    switch (command) {
      case 'publish': {
        const missing = ['token', 'catalog-repository'].filter((n) => !input(n, env))
        if (missing.length) throw new UsageError(`publish needs the input(s): ${missing.join(', ')}`)
        if (input('dist', env)) throw new UsageError('publish takes no dist since v0.3.1: the model is the one of .goreleaser.yml at the tag, checked against the assets and the checksums of the release; remove the input and the upload of dist')
        const dryRun = boolean('dry-run', env)
        const out = await publish(
          {
            token: input('token', env),
            githubToken: input('github-token', env),
            tag: tagOf(env),
            callerRepository: env.GITHUB_REPOSITORY,
            catalog: input('catalog-repository', env),
            repositoryId: env.GITHUB_REPOSITORY_ID,
            name: input('name', env),
            since: input('since', env),
            versionCommand: input('version-command', env),
            notice: input('notice', env),
            config: input('config', env),
            ids: splitIds(input('ids', env)),
            links: input('links', env),
            dryRun,
            writtenBy,
          },
          deps,
        )
        writeOutputs(out, env)
        writeSummary(out, env, dryRun, input('catalog-repository', env), notes)
        break
      }
      case 'link': {
        // the link of this installer for the other channels: no link, no file
        const file = input('link-file', env)
        const r = await link(
          {
            catalog: input('catalog-repository', env),
            repository: env.GITHUB_REPOSITORY,
            tag: tagOf(env),
            name: input('name', env),
            since: input('since', env),
            config: input('config', env),
            ids: splitIds(input('ids', env)),
            githubToken: input('github-token', env),
          },
          deps,
        )
        if (!r.link) {
          console.log(`::notice::${escape(`no link: ${r.why}`)}`)
          writeOutputs({ decision: 'none', changed: false, link: '' }, env)
          break
        }
        const text = JSON.stringify(r.link)
        console.log(JSON.stringify(r.link, null, 2))
        if (file) {
          const { mkdirSync } = await import('node:fs')
          const { dirname } = await import('node:path')
          mkdirSync(dirname(at(file)), { recursive: true })
          writeFileSync(at(file), `${text}\n`)
        }
        writeOutputs({ decision: 'link', changed: false, link: text }, env)
        break
      }
      case 'check': {
        const r = await preview(
          {
            path: workspace,
            eventFile: input('event-file', env),
            repositoryFile: input('repository-file', env),
            // identity cross-checks against the workflow environment
            repository: env.GITHUB_REPOSITORY || undefined,
            repositoryId: env.GITHUB_REPOSITORY_ID || undefined,
            name: input('name', env),
            config: input('config', env),
            ids: splitIds(input('ids', env)),
            since: input('since', env),
            versionCommand: input('version-command', env),
            notice: input('notice', env),
          },
          deps,
        )
        console.log(`preview of ${r.preview.project.name}, as the catalog would get it without the release:\n${JSON.stringify(r.preview, null, 2)}`)
        writeOutputs({ decision: r.problems.length ? 'refuse' : 'pass', changed: false, name: r.preview.project.name, 'script-path': scriptPath(r.preview.project.name) }, env)
        if (r.problems.length) throw new RefusedError(`check refuses:\n${r.problems.join('\n')}`)
        break
      }
      case 'render': {
        // the dist directory when given, else the release of the tag: the
        // latest stable one when the input is empty
        const dist = input('dist', env)
        const repository = input('repository', env) || env.GITHUB_REPOSITORY
        let tag = tagOf(env)
        if (!dist && !tag) {
          if (!REPOSITORY.test(repository || '')) throw new UsageError(`render needs the dist or the tag input, or the repository (owner/name) to read its latest release, not ${repository || 'none'}`)
          tag = await latestRelease((deps.sourceClient || client(input('github-token', env))).rest, repository)
          if (!tag) throw new RefusedError(`${repository} has no stable vX.Y.Z release to render`)
          console.log(`tag: empty input, the latest stable release of ${repository} is ${tag}`)
        }
        const { script, model, name, since } = await renderCommand(
          {
            dist: at(dist),
            release: dist ? '' : tag,
            config: dist ? '' : input('config', env),
            repository,
            name: input('name', env),
            ids: splitIds(input('ids', env)),
            since: input('since', env),
            generator: writtenBy,
          },
          { env: { ...env, GITHUB_TOKEN: input('github-token', env) }, ...deps },
        )
        const file = join(env.RUNNER_TEMP || workspace, `install-${name}.sh`)
        writeFileSync(file, script, { mode: 0o755 })
        console.log(`${name}: ${model.project} ${model.tag}${model.snapshot ? ` (snapshot ${model.version})` : ''} from ${since}, ${model.platforms.map((p) => p.platform).join(' ')}`)
        console.log(`wrote ${file}`)
        const out = {
          decision: 'render',
          changed: false,
          name,
          'script-path': scriptPath(name),
          'script-file': file,
          version: model.tag,
          platforms: model.platforms.map((p) => p.platform).join(' '),
        }
        writeOutputs(out, env)
        writeSummary(out, env, false, '', notes)
        break
      }
      default:
        throw new UsageError(`command must be check, publish, link, render or vet, not ${command}${command === 'describe' ? ': install-action has no describe since v0.3.1; to update the record without a release, publish the tag again (workflow_dispatch of cd.hub.yml)' : ''}`)
    }
    writeAttention(env, notes)
    return 0
  } catch (err) {
    if (command === 'vet') writeOutputs({ decision: 'refuse', changed: false }, env)
    console.log(`::error::${escape(err.message)}`)
    writeAttention(env, notes)
    return err instanceof UsageError || err instanceof EventInputError ? 2 : 1
  }
}

// isMain compares real paths: a file URL built from argv by hand breaks on
// spaces, non-ASCII and symlinked install paths.
function isMain() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMain()) process.exitCode = await main()
