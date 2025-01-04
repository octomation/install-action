// Pure, zero-network check of a publisher before its tag: command: check of
// the action and install-action preview [--path DIR] of the CLI are this one
// function. It reads repository metadata from an explicit local JSON input
// (event-file or repository-file, with no implicit fallback to
// GITHUB_EVENT_PATH), reads README.md, docs/public/icon.svg, .github/hugs.json
// and the GoReleaser configuration from the working copy (parsed in pure JS
// with zero network calls and no cue binary), and prints the preview: the
// record a catalog would get without the fields of the release (tag, sha,
// published_at, slogan, links.release), without profile, written_by and
// neighbors. It refuses a form error of the card (after a line about how many
// of the 20 topics are taken, for the topics), a repository identity mismatch
// against GITHUB_REPOSITORY or GITHUB_REPOSITORY_ID, a kind declared against
// the fact of the channel, a configuration the model does not read, a
// malformed since or notice, or a version-command that does not match the
// binaries of the configuration. It never executes snapshot binaries (use
// install-action verify-dist locally on a snapshot dist), never calls the
// GitHub API, never reads PUB_INSTALL, and never reads ownership.yml.

import { workingGuide } from '@octolab/hugs/project'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { layoutOf, RefusedError, UsageError } from './artifacts.mjs'
import { isTopicsError, kindAgainstFact, noticeProblem, occupancy, say, serviceOf, versionCommandProblem } from './card.mjs'
import { CONFIG_NAMES, makeModel, parseConfigYaml } from './config.mjs'
import { axisLines, coreOf } from './core.mjs'
import { checkRepositoryIdentity, EventInputError, loadRepository, validateRepository } from './event.mjs'
import { checkName, defaultName, REPOSITORY } from './installer.mjs'
import { commands, parseVersion, SCRIPT_FILE } from './record.mjs'
export { runDistVersion } from './version.mjs'

// the tag a preview names its files after: the layout does not depend on it
const PREVIEW_TAG = 'v0.0.0'
const read = (path) => (existsSync(path) && statSync(path).isFile() ? readFileSync(path) : null)

// checkPreview is the preview of the card for a snapshot of a
// working copy ({ repo, readme, icon }; a release in it is not read) and a
// name: { preview, diagnostics }, the pairs of its fields only.
export function checkPreview(snapshot, name) {
  // A terminal preview uses the checkout. Offline previews supply the file in the snapshot.
  const { root, guideFile, ...files } = snapshot
  const previewGuide = () => (root ? workingGuide(root) : guideFile)
  const { core, diagnostics } = coreOf({ ...files, previewGuide, release: null })
  const preview = {
    repository_id: core.repository_id,
    repository: core.repository,
    project: { name, ...core.project },
    icon: core.icon,
  }
  const fields = new Set(['tag', 'sha', 'published_at', 'slogan', 'links.release'])
  return { preview, diagnostics: diagnostics.filter((d) => !fields.has(d.field)) }
}

// preview runs one pure, zero-network check. opts:
// - path: working copy directory (default '.')
// - eventFile / repositoryFile (mutually exclusive) or repo (pre-parsed object)
// - allowStdin, stdin: enable '-' for eventFile/repositoryFile in CLI
// - repository: optional owner/name cross-check (GITHUB_REPOSITORY / --repository)
// - repositoryId: optional numeric id cross-check (GITHUB_REPOSITORY_ID)
// - name, config, ids, since, versionCommand, notice
// Returns { preview, warnings, problems }: problems empty when the check passes.
export async function preview(opts = {}, deps = {}) {
  const log = deps.log || console.log
  const warn = deps.warn || ((m) => log(`warning: ${m}`))
  const path = opts.path || '.'

  if (opts.dist) {
    throw new UsageError('dist is gone from check; run install-action verify-dist locally on a snapshot dist instead')
  }
  if (opts.catalog) {
    throw new UsageError('catalog-repository is not taken by check; check makes zero network calls and reads no catalog')
  }
  if (opts.token) {
    throw new UsageError('token is not taken by check; check makes zero network calls')
  }
  if (opts.repository && !REPOSITORY.test(opts.repository)) {
    throw new UsageError(`the repository ${opts.repository} is not owner/name`)
  }

  let repo
  try {
    if (opts.repo !== undefined) {
      if (opts.eventFile || opts.repositoryFile) {
        throw new UsageError('repo cannot be combined with event-file or repository-file')
      }
      repo = validateRepository(opts.repo, 'repository')
    } else {
      repo = loadRepository({
        eventFile: opts.eventFile,
        repositoryFile: opts.repositoryFile,
        cwd: path,
        allowStdin: opts.allowStdin === true,
        stdin: opts.stdin,
      })
    }
  } catch (err) {
    if (err instanceof EventInputError) throw new UsageError(err.message)
    throw err
  }

  const name = checkName(opts.name || defaultName(repo.full_name.split('/')[1]))
  const problems = []
  const warnings = []
  const warning = (m, o) => {
    warnings.push(m)
    warn(m, o)
  }

  // explicit identity cross-checks against workflow environment / CLI flag
  problems.push(
    ...checkRepositoryIdentity(repo, {
      repository: opts.repository,
      repositoryId: opts.repositoryId,
    }),
  )

  const { preview: view, diagnostics } = checkPreview(
    { repo, root: path, readme: read(join(path, 'README.md')), icon: read(join(path, 'docs/public/icon.svg')) },
    name,
  )
  for (const d of diagnostics) (d.class === 'form-error' ? problems : warnings).push(say(d))
  for (const d of diagnostics) if (d.class !== 'form-error') warn(say(d))
  // the axes read from the topics; a value outside the values in use is a
  // note, neither a refusal nor a warning
  for (const line of axisLines(view.project)) log(line)
  if (diagnostics.some(isTopicsError)) {
    // before the refusal: the places taken, and the topics still to add
    log(occupancy(repo.topics, diagnostics.filter((d) => d.code === 'no-declaration').length))
  }
  if (repo.fork && !view.project.upstream) {
    log('note: project.upstream is null: repository is a fork, but parent.full_name is not in the input; publish reads it from the GitHub API')
  }

  // the model and the fact of the channel: the configuration of the working
  // copy, parsed purely in JS with zero network calls and no cue binary
  let model = null
  let cfg = null
  const configPath = opts.config ? join(path, opts.config) : CONFIG_NAMES.map((n) => join(path, n)).find((p) => existsSync(p))
  try {
    if (!configPath) throw new RefusedError(`${path}: no GoReleaser configuration (${CONFIG_NAMES.join(', ')}); set the input config to its path`)
    if (!existsSync(configPath) || !statSync(configPath).isFile()) throw new RefusedError(`${configPath}: not found`)
    cfg = parseConfigYaml(readFileSync(configPath, 'utf8'), configPath)
    model = await makeModel({ config: { data: cfg, file: configPath }, tag: PREVIEW_TAG }, { ids: opts.ids || [], allowSnapshot: true })
  } catch (err) {
    if (!(err instanceof RefusedError)) throw err
    problems.push(`the GoReleaser configuration: ${err.message}`)
  }
  if (cfg) {
    const against = kindAgainstFact(view.project.kind, serviceOf(cfg))
    if (against) problems.push(against)
  }

  if (opts.since && !parseVersion(opts.since)) problems.push(`since ${opts.since}: release tags look like vX.Y.Z`)
  const versionCommand = opts.versionCommand || null
  const notice = opts.notice || null
  if (notice && noticeProblem(notice)) problems.push(noticeProblem(notice))
  if (versionCommand && model) {
    const why = versionCommandProblem(versionCommand, commands(model))
    if (why) problems.push(why)
    else log(`note: version-command ${JSON.stringify(versionCommand)} matches the binaries; run install-action verify-dist locally on a snapshot dist to execute it`)
  }

  const out = { ...view }
  if (model) {
    Object.assign(out, {
      since: opts.since || null,
      platforms: [...new Set(model.platforms.map((p) => p.platform))].sort(),
      binaries: commands(model),
      checksum: model.algorithm,
      layout: layoutOf(model),
      script: SCRIPT_FILE,
    })
  }
  out.version_command = versionCommand
  out.notice = notice
  return { preview: out, warnings, problems }
}
