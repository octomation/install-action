#!/usr/bin/env node
// The action's entry point: maps the inputs from action.yml to publish or
// render, writes the outputs and the step summary. Exit codes: 0 success or
// nothing to do, 1 refused or an API failure, 2 usage.

import { appendFileSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { UsageError } from './artifacts.mjs'
import { renderCommand, splitIds } from './cli.mjs'
import { publish } from './publish.mjs'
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

const OUTPUTS = ['decision', 'changed', 'catalog-commit', 'name', 'script-path', 'script-file', 'version']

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

export async function main(env = process.env, deps = {}) {
  const command = input('command', env) || 'publish'
  const workspace = env.GITHUB_WORKSPACE || process.cwd()
  const at = (p) => (p ? (isAbsolute(p) ? p : resolve(workspace, p)) : '')
  const publisher = `${env.GITHUB_ACTION_REPOSITORY || 'octomation/install-action'}@v${VERSION}`
  try {
    switch (command) {
      case 'publish': {
        const missing = ['token', 'catalog-repository', 'source-tag'].filter((n) => !input(n, env))
        if (missing.length) throw new UsageError(`publish needs the input(s): ${missing.join(', ')}`)
        const dryRun = boolean('dry-run', env)
        const out = await publish(
          {
            token: input('token', env),
            githubToken: input('github-token', env),
            sourceTag: input('source-tag', env),
            callerRepository: env.GITHUB_REPOSITORY,
            catalog: input('catalog-repository', env),
            repositoryId: env.GITHUB_REPOSITORY_ID,
            name: input('name', env),
            since: input('since', env),
            dist: at(input('dist', env)),
            config: input('config', env),
            ids: splitIds(input('ids', env)),
            dryRun,
            publisher,
          },
          deps,
        )
        writeOutputs(out, env)
        writeSummary(out, env, dryRun, input('catalog-repository', env))
        break
      }
      case 'render': {
        // the dist directory when given, else the release of source-tag
        const dist = input('dist', env)
        const tag = input('source-tag', env)
        if (!dist && !tag) throw new UsageError('render needs the dist or the source-tag input')
        const { script, model, name, since } = await renderCommand(
          {
            dist: at(dist),
            release: dist ? '' : tag,
            config: dist ? '' : input('config', env),
            repository: input('repository', env) || env.GITHUB_REPOSITORY,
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
        throw new UsageError(`command must be publish or render, not ${command}`)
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
