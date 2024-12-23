#!/usr/bin/env node
// The action's entry point: maps the inputs from action.yml to check,
// publish, link or render, writes the outputs and the step summary.
// INSTALL_ACTION_OFFLINE names the file of the mode without the network
// (scripts/offline.mjs): the API answered from directories, the commit
// written to one. Exit codes: 0 success or
// nothing to do, 1 refused or an API failure, 2 usage.

import { appendFileSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { RefusedError, UsageError } from './artifacts.mjs'
import { renderCommand, splitIds } from './cli.mjs'
import { client } from './github.mjs'
import { REPOSITORY } from './installer.mjs'
import { link } from './link.mjs'
import { fromEnv } from './offline.mjs'
import { preview } from './preview.mjs'
import { latestRelease, publish } from './publish.mjs'
import { scriptPath } from './record.mjs'

// VERSION is the action's own version, from package.json: the Publisher of
// its commits and records, and the # generator: line of its installers,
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

function writeSummary(out, env, dryRun, catalog) {
  if (!env.GITHUB_STEP_SUMMARY) return
  const cell = (s) => String(s ?? '').replace(/[|\r\n<>`]/g, ' ')
  const rows = [
    '| Installer | Release | Decision | Platforms |',
    '|:--|:--|:--|:--|',
    `| ${cell(out['script-path'])} | ${cell(out.version)} | ${cell(out.decision)}${dryRun ? ' (dry run)' : ''} | ${cell(out.platforms) || '—'} |`,
  ]
  appendFileSync(env.GITHUB_STEP_SUMMARY, `### ${cell(catalog || 'Installer')}\n\n${rows.join('\n')}\n`)
}

const boolean = (name, env) => {
  const v = input(name, env) || 'false'
  if (!['true', 'false'].includes(v)) throw new UsageError(`${name} must be true or false, not ${v}`)
  return v === 'true'
}

// The input tag is the released tag; empty, publish, link and render take
// the latest stable release of the repository, read through the API.
const tagOf = (env) => input('tag', env)

export async function main(env = process.env, deps = {}) {
  const command = input('command', env) || 'publish'
  const workspace = env.GITHUB_WORKSPACE || process.cwd()
  const at = (p) => (p ? (isAbsolute(p) ? p : resolve(workspace, p)) : '')
  const publisher = `${env.GITHUB_ACTION_REPOSITORY || 'octomation/install-action'}@v${VERSION}`
  try {
    const offline = fromEnv(env)
    if (offline) {
      deps = { sourceClient: offline.sourceClient, catalogClient: offline.catalogClient, ...deps }
      console.log(`offline: the API from ${offline.config.snapshots}, the catalog written to ${offline.config.out}`)
    }
    switch (command) {
      case 'publish': {
        const missing = ['token', 'catalog-repository', 'catalog-url'].filter((n) => !input(n, env))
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
            catalogUrl: input('catalog-url', env),
            repositoryId: env.GITHUB_REPOSITORY_ID,
            name: input('name', env),
            since: input('since', env),
            versionCommand: input('version-command', env),
            notice: input('notice', env),
            config: input('config', env),
            ids: splitIds(input('ids', env)),
            links: input('links', env),
            dryRun,
            publisher,
          },
          deps,
        )
        writeOutputs(out, env)
        writeSummary(out, env, dryRun, input('catalog-repository', env))
        break
      }
      case 'link': {
        // the link of this installer for the other hubs: no link, no file
        const file = input('link-file', env)
        const r = await link(
          {
            catalogUrl: input('catalog-url', env),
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
        // the address publish needs, asked before the tag: a workflow that
        // lacks it fails on its pull request, not after the release
        if (!input('catalog-url', env)) throw new UsageError("check needs the input catalog-url: the https address of the catalog's site, such as https://install.octolab.org, the same as link and publish take; the card carries its link there")
        const r = await preview(
          {
            path: workspace,
            // the repository the workflow runs in, its id checked as publish
            // checks it; the input repository is render's only
            repository: env.GITHUB_REPOSITORY,
            repositoryId: env.GITHUB_REPOSITORY_ID,
            name: input('name', env),
            config: input('config', env),
            dist: at(input('dist', env)),
            ids: splitIds(input('ids', env)),
            since: input('since', env),
            versionCommand: input('version-command', env),
            notice: input('notice', env),
            catalog: input('catalog-repository', env),
            catalogUrl: input('catalog-url', env),
            token: input('token', env),
            githubToken: input('github-token', env),
          },
          { warn: (m) => console.log(`::warning::${escape(m)}`), ...deps },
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
            generator: publisher,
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
        writeSummary(out, env, false, '')
        break
      }
      default:
        throw new UsageError(`command must be check, publish, link or render, not ${command}${command === 'describe' ? ': install-action has no describe since v0.3.1; to update the record without a release, publish the tag again (workflow_dispatch of cd.hub.yml)' : ''}`)
    }
    return 0
  } catch (err) {
    console.log(`::error::${escape(err.message)}`)
    return err instanceof UsageError ? 2 : 1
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
