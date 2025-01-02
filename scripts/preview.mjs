// The check of a publisher before its tag: command: check of the action and install-action preview
// [--path DIR] of the CLI are this one function. It reads the working copy
// (README.md, docs/public/icon.svg and the GoReleaser configuration, as
// they are) and the API's answer about the repository, and prints the
// preview: the record a catalog would get without the fields of the release
// (tag, sha, published_at, slogan, links.release), without profile,
// written_by and neighbors. It refuses a form error of the card (after a line about how
// many of the 20 topics are taken, for the topics), a kind declared against
// the fact of the channel, a configuration the model does not read, a
// version-command that prints no version (when dist holds an archive for
// the runner's platform), and, when the catalog token is given, what would
// refuse the publication in the catalog: a repository its gate PUB_INSTALL
// does not admit (by the repository id). With the catalog, it says where
// the installer name stands in its ownership.yml: yours, free (the first
// publication claims it) or held by another repository, a refusal; the
// public file is read without a token, else through the API with the
// token the command has, and a file it cannot read is said, never passed.

import { workingGuide } from '@octolab/hugs/project'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { expand, layoutOf, readDist, RefusedError, UsageError } from './artifacts.mjs'
import { isTopicsError, kindAgainstFact, noticeProblem, occupancy, say, serviceOf, versionCommandProblem, versionIn } from './card.mjs'
import { CONFIG_NAMES, makeModel, parseConfig } from './config.mjs'
import { axisLines, coreOf } from './core.mjs'
import { CueError, ensureCue } from '@octolab/hugs/cue'
import { admitted, VARIABLE } from './gate.mjs'
import { earlyCheck, FILE as OWNERSHIP, readShowcaseFile } from './ownership.mjs'
import { client, encodePath } from './github.mjs'
import { checkName, defaultName, REPOSITORY } from './installer.mjs'
import { commands, parseVersion, SCRIPT_FILE } from './record.mjs'
import { platformFor, runCommand, runnerPlatform } from './version.mjs'

// the tag a preview names its files after: the layout does not depend on it
const PREVIEW_TAG = 'v0.0.0'
const read = (path) => (existsSync(path) && statSync(path).isFile() ? readFileSync(path) : null)

// checkPreview is the preview of the card for a snapshot of a
// working copy ({ repo, readme, icon }; a release in it is not read) and a
// name: { preview, diagnostics }, the pairs of its fields only.
export function checkPreview(snapshot, name) {
  // A terminal preview uses the checkout. Offline previews supply the file in the snapshot.
  const { root, guideFile, ...files } = snapshot
  const previewGuide = () => root ? workingGuide(root) : guideFile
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

// runDistVersion is the default deps.runDistVersion: it unpacks the archive
// a dist directory holds for the runner, the platform the installer would
// pick (the machine's own, then the older arm, then the universal os/all),
// and runs the command with a clean environment: { status: 'ok' |
// 'no-version' | 'no-archive', output }.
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

// preview runs the check. opts: path (the working copy, default .),
// repository (owner/name), name, config (the path of the configuration in
// the working copy), dist, ids, versionCommand, notice, since, catalog,
// token (the catalog's, optional), githubToken, repositoryId
// (GITHUB_REPOSITORY_ID, when the repository is the workflow's). deps: sourceClient,
// catalogClient, cue, runDistVersion, log, warn, fetch (of the public
// ownership.yml). Returns { preview,
// warnings, problems }: problems empty when the check passes.
export async function preview(opts, deps = {}) {
  const log = deps.log || console.log
  const warn = deps.warn || ((m) => log(`warning: ${m}`))
  const cue = deps.cue || (() => ensureCue())
  const path = opts.path || '.'
  const repository = opts.repository
  if (!REPOSITORY.test(repository || '')) throw new UsageError(`the repository ${repository || 'unknown'} is not owner/name`)
  const name = checkName(opts.name || defaultName(repository.split('/')[1]))
  const src = deps.sourceClient || client(opts.githubToken)
  const repo = await src.rest('GET', `/repos/${encodePath(repository)}`)
  if (!repo) throw new RefusedError(`${repository}: the repository is not readable`)
  // the identity, as publish checks it: the repository the workflow runs in
  if (opts.repositoryId && Number(opts.repositoryId) !== repo.id) throw new RefusedError(`${repository} has id ${repo.id}, but the workflow runs in repository ${opts.repositoryId}`)
  const problems = []
  const warnings = []
  const warning = (m, o) => {
    warnings.push(m)
    warn(m, o)
  }

  const { preview: view, diagnostics } = checkPreview({ repo, root: path, readme: read(join(path, 'README.md')), icon: read(join(path, 'docs/public/icon.svg')) }, name)
  for (const d of diagnostics) (d.class === 'form-error' ? problems : warnings).push(say(d))
  for (const d of diagnostics) if (d.class !== 'form-error') warn(say(d))
  // the axes read from the topics; a value outside the values in use is a
  // note, neither a refusal nor a warning
  for (const line of axisLines(view.project)) log(line)
  if (diagnostics.some(isTopicsError)) {
    // before the refusal: the places taken, and the topics still to add
    log(occupancy(repo.topics, diagnostics.filter((d) => d.code === 'no-declaration').length))
  }

  // the model and the fact of the channel: the configuration of the working
  // copy, what the tag will release
  let model = null
  let cfg = null
  const configPath = opts.config ? join(path, opts.config) : CONFIG_NAMES.map((n) => join(path, n)).find((p) => existsSync(p))
  try {
    if (!configPath) throw new RefusedError(`${path}: no GoReleaser configuration (${CONFIG_NAMES.join(', ')}); set the input config to its path`)
    cfg = parseConfig(await cue(), readFileSync(configPath, 'utf8'), configPath)
    model = await makeModel({ config: { data: cfg, file: configPath }, tag: PREVIEW_TAG }, { ids: opts.ids || [], allowSnapshot: true, cue })
  } catch (err) {
    if (!(err instanceof RefusedError || err instanceof CueError)) throw err
    problems.push(`the GoReleaser configuration: ${err.message}`)
  }
  if (cfg) {
    const against = kindAgainstFact(view.project.kind, serviceOf(cfg))
    if (against) problems.push(against)
  }
  // dist, a snapshot run of GoReleaser, only for version-command: what it
  // built is compared with the model of the working copy
  let built = null
  const hasDist = opts.dist && existsSync(join(opts.dist, 'metadata.json'))
  if (hasDist && model) {
    try {
      const source = readDist(opts.dist)
      if (!source.config) throw new RefusedError(`${opts.dist}/config.yaml: not found; GoReleaser v2 writes it beside metadata.json`)
      built = await makeModel(source, { ids: opts.ids || [], allowSnapshot: true, cue })
      const same = (m) => JSON.stringify([layoutOf(m), commands(m)])
      if (same(built) !== same(model)) warning(`${opts.dist} is stale: what GoReleaser built there is not what ${configPath} makes; run goreleaser release --snapshot --clean again`)
    } catch (err) {
      if (!(err instanceof RefusedError || err instanceof CueError)) throw err
      warning(`${opts.dist}: ${err.message}`)
      built = null
    }
  }
  if (opts.since && !parseVersion(opts.since)) problems.push(`since ${opts.since}: release tags look like vX.Y.Z`)
  const versionCommand = opts.versionCommand || null
  const notice = opts.notice || null
  if (notice && noticeProblem(notice)) problems.push(noticeProblem(notice))
  if (versionCommand && model) {
    const why = versionCommandProblem(versionCommand, commands(model))
    if (why) problems.push(why)
    else if (built) {
      const r = await (deps.runDistVersion || runDistVersion)({ model: built, dist: opts.dist, command: versionCommand, version: built.version })
      if (r.status === 'no-archive') warning(`version-command ${JSON.stringify(versionCommand)} is not checked: ${opts.dist} has no archive for the platform of the runner`)
      else if (r.status !== 'ok') problems.push(`version-command ${JSON.stringify(versionCommand)} printed no version ${built.version}${r.output ? ` (${r.output.split('\n')[0]})` : ''}`)
    } else {
      warning(`version-command ${JSON.stringify(versionCommand)} is not checked: no dist with an archive for the platform of the runner (goreleaser release --snapshot --clean writes one)`)
    }
  }
  const cat = opts.token && opts.catalog ? deps.catalogClient || client(opts.token) : null
  if (cat) {
    const gate = await admitted({ rest: cat.rest, catalog: opts.catalog, repository, repositoryId: repo.id })
    if (gate.status !== 'admitted') problems.push(gate.reason)
    else if (gate.notice) warning(gate.notice, { title: VARIABLE, command: gate.command })
  }
  if (opts.catalog) {
    // where the name stands in ownership.yml of the catalog: the public file,
    // else the API with the catalog token, else with the github-token
    const read = await readShowcaseFile(opts.catalog, { fetch: deps.fetch, rest: (cat || src).rest })
    const early = earlyCheck(read, name, repo.id)
    if (early.refusal) problems.push(early.refusal)
    // no file, or one that cannot be read: a warning of its own, in Needs attention
    else if (early.warning) warning(early.warning, { title: OWNERSHIP })
    else log(`${OWNERSHIP}: ${early.note}`)
  } else log(`${OWNERSHIP} is not checked: no catalog-repository`)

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
