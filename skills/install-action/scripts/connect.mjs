#!/usr/bin/env node
// connect connects a repository to an install hub, the showcase --catalog
// names: it keeps the blocks of AGENTS.md (the common block
// hub:presentation word for word and the block hub:install), puts the areas
// of the channel into .github/workflows/cd.hub.yml (the step Link <channel>,
// which writes the link to .hub-links/<channel>.json, and the job
// <channel>), calls cd.hub.yml from the release workflow (the job hub), puts
// the check of the channel into the CI (the job hub-check), and drops
// release.include_meta from the GoReleaser configuration. The channel is
// install unless --channel names another: two install hubs are two
// channels. The skill knows no hub of its own: --catalog is required. It
// writes nothing with --dry-run, and nothing at all when one of the files
// cannot take its part: the reason and the line are told. It reads and
// writes only files of the repository at --repo.
//
//   node connect.mjs --catalog OWNER/NAME [--repo DIR] [--channel NAME]
//                    [--name N] [--since vX.Y.Z] [--version-command CMD]
//                    [--notice TEXT] [--dry-run]

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { insertBlocks, parseBlock } from './blocks.mjs'
import { appendJob, diff, jobsOf, placeArea, placeMerge, triggers } from './workflows.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const skill = join(here, '..')
const template = (f) => readFileSync(join(skill, 'templates', f), 'utf8')

// the channel of a hub of the type install, unless the publisher names
// another
export const CHANNEL = 'install'
export const CHANNEL_NAME = /^[a-z][a-z0-9-]*$/
// the jobs of cd.hub.yml and of the release and CI workflows, and the
// channels of the other hub types, whose areas are theirs
const RESERVED = ['tag', 'links', 'hub', 'hub-check', 'brew', 'skills', 'vanity', 'changelog']
const channelProblem = (c) =>
  !CHANNEL_NAME.test(c) ? `channel ${JSON.stringify(c)}: lowercase letters, digits and -, a letter first` : RESERVED.includes(c) ? `channel ${JSON.stringify(c)}: the name of a job of the workflows or of the channel of another hub type (${RESERVED.join(', ')})` : null
const AREA_VERSION = 1
const WORKFLOWS = '.github/workflows'
const HUB = `${WORKFLOWS}/cd.hub.yml`
// the inputs a project may set, the same in check, link and publish, in
// this order
const INPUTS = ['name', 'since', 'version-command', 'notice']
// the steps that make a release: the job that has one is the one hub needs
const RELEASER = /uses:\s*["']?(goreleaser\/goreleaser-action|softprops\/action-gh-release|ncipollo\/release-action)@|\bgh release create\b|\bgoreleaser release\b/

// pin is the reference of this action the areas take: the commit of
// the tag of this skill's version, @<sha> # vX.Y.Z, resolved by tagCommit at
// every run; without the network or the tag, the tag itself marked on the
// same line, @vX.Y.Z # pin: sha after release, and a note: the next run
// with the network pins the commit. In the repository of
// this action itself the areas call it by path, ./: the code of the
// commit the release is made from, which no SHA of that same commit could
// name. The block hub:install takes the same commit for its npx command,
// in the repository of this action too. { uses, npx: { tag, sha }, note }
export const PIN_MARK = '# pin: sha after release'
export function pin({ self = false, remote } = {}) {
  const tag = `v${version()}`
  const r = tagCommit(tag, { remote })
  const npx = { tag, sha: r.sha }
  if (r.sha) return { uses: self ? './' : `octomation/install-action@${r.sha} # ${tag}`, npx, note: null }
  const why = `the tag, not its commit: ${r.why}; run the skill again with the network to pin the commit`
  if (self) return { uses: './', npx, note: `the block hub:install runs npx github:octomation/install-action#${tag}, ${why}` }
  return { uses: `octomation/install-action@${tag} ${PIN_MARK}`, npx, note: `the areas take octomation/install-action@${tag} ${PIN_MARK}, ${why}` }
}

// pinNpx pins the npx commands of a text of the skill: #vX.Y.Z of
// github:octomation/install-action becomes the commit of the tag, with
// # vX.Y.Z at the end of the command, before the closing backtick of
// inline code; without the commit, the tag of the skill's version.
export function pinNpx(text, { tag, sha }) {
  return text.replace(/(github:octomation\/install-action)#v\d+\.\d+\.\d+\b([^`\n]*)/g, (_, a, rest) => (sha ? `${a}#${sha}${rest.replace(/\s+$/, '')} # ${tag}` : `${a}#${tag}${rest}`))
}

// REMOTE: where the tags of this action are read; INSTALL_ACTION_PIN_REMOTE
// names another repository (a path in the tests).
export const REMOTE = 'https://github.com/octomation/install-action.git'

// tagCommit reads the commit a tag points to with git ls-remote, a read:
// an annotated tag is peeled to its commit (the line ^{}), never the tag
// object; a lightweight tag is the commit itself. { sha } or { sha: null,
// why }.
export function tagCommit(tag, { remote = process.env.INSTALL_ACTION_PIN_REMOTE || REMOTE } = {}) {
  // a remote that reads as an option would be one (--upload-pack=…)
  if (String(remote).startsWith('-')) return { sha: null, why: `${remote}: not a repository` }
  let out
  try {
    out = execFileSync('git', ['-c', 'protocol.ext.allow=never', 'ls-remote', '--tags', remote, `refs/tags/${tag}`, `refs/tags/${tag}^{}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    })
  } catch (e) {
    const why = String(e.stderr || e.message || '').trim().split('\n').filter(Boolean).pop() || 'failed'
    return { sha: null, why: `git ls-remote ${remote}: ${why}` }
  }
  const refs = new Map(
    out
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t'))
      .map(([sha, ref]) => [ref, sha]),
  )
  const sha = refs.get(`refs/tags/${tag}^{}`) ?? refs.get(`refs/tags/${tag}`)
  if (!sha) return { sha: null, why: `no tag ${tag} in ${remote}` }
  if (!/^[0-9a-f]{40}$/.test(sha)) return { sha: null, why: `git ls-remote ${remote}: ${tag} is ${sha}, not a commit` }
  return { sha }
}

// SELF: the repository of this action; isSelf tells it by action.yml at the
// root and an origin on github.com of this name, every fetch and push URL.
export const SELF = 'octomation/install-action'
export function isSelf(repo) {
  if (!existsSync(join(repo, 'action.yml'))) return false
  const git = (...args) => {
    try {
      return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return ''
    }
  }
  const ours = (u) => {
    const m = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(u)
    return !!m && m[1].toLowerCase() === SELF
  }
  // every URL counts: a second push URL to a fork is not this repository
  const all = (...a) => git('remote', 'get-url', '--all', ...a, 'origin').split('\n').filter(Boolean)
  const urls = [...all(), ...all('--push')]
  return urls.length > 0 && urls.every(ours)
}

export function connect({ repo = '.', catalog, channel = CHANNEL, inputs = {}, dryRun = false, pinRemote } = {}) {
  if (!catalog || !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(catalog)) throw new Error(`catalog: OWNER/NAME of the hub, the showcase this repository publishes to; got ${JSON.stringify(catalog ?? null)}`)
  if (channelProblem(channel)) throw new Error(channelProblem(channel))
  const notes = []
  const writes = new Map()
  const read = (f) => (writes.has(f) ? writes.get(f) : existsSync(join(repo, f)) ? readFileSync(join(repo, f), 'utf8') : null)
  const refuse = (why) => ({ changed: false, refused: true, notes: [...notes, why] })

  const self = isSelf(repo)
  const pinned = pin({ self, remote: pinRemote })

  // AGENTS.md: the blocks, and og.png as thumb.png; the npx command of the
  // block hub:install pinned by the commit like the areas
  const common = parseBlock(readFileSync(join(skill, 'blocks/presentation.md'), 'utf8'))
  const block = parseBlock(pinNpx(readFileSync(join(skill, 'blocks/install.md'), 'utf8'), pinned.npx))
  const before = read('AGENTS.md') ?? ''
  if (read('AGENTS.md') === null) notes.push('AGENTS.md: created')
  const blocks = insertBlocks(before, { common, channel: block })
  notes.push(...blocks.notes.map((n) => `AGENTS.md: ${n}`))
  if (blocks.refused) return refuse('nothing written: fix AGENTS.md first')
  if (blocks.text !== before) writes.set('AGENTS.md', blocks.text)
  else notes.push('AGENTS.md: unchanged')

  // the inputs: the flags, else those the areas already hold
  const held = heldInputs(read(HUB), channel)
  const set = Object.fromEntries(INPUTS.map((k) => [k, inputs[k] ?? held[k]]).filter(([, v]) => v))
  const withLines = (indent) =>
    Object.entries(set)
      .map(([k, v]) => `${' '.repeat(indent)}${k}: ${yamlScalar(v)}\n`)
      .join('')
  const [owner, name] = catalog.split('/')
  if (self) notes.push(`the repository of ${SELF} itself: its areas call the action by path, uses: ./, the code of the release commit`)
  if (pinned.note) notes.push(pinned.note)
  const fill = (t) =>
    t
      .replaceAll('__PIN__', pinned.uses)
      .replaceAll('__CHANNEL_TITLE__', channel[0].toUpperCase() + channel.slice(1))
      .replaceAll('__CHANNEL__', channel)
      .replaceAll('__CATALOG_OWNER__', owner)
      .replaceAll('__CATALOG_NAME__', name)
      .replaceAll('__CATALOG__', catalog)
      .replaceAll('__INPUTS_LINK__\n', withLines(10))
      .replaceAll('__INPUTS_PUBLISH__\n', withLines(10))
      .replaceAll('__INPUTS_CHECK__\n', withLines(10))
      .replaceAll('__INPUTS_LINK__', withLines(10))
      .replaceAll('__INPUTS_PUBLISH__', withLines(10))
      .replaceAll('__INPUTS_CHECK__', withLines(10))

  // cd.hub.yml: the skeleton, the step Link <channel>, the job <channel>
  let hub = read(HUB)
  if (hub === null) {
    hub = template('cd.hub.yml')
    notes.push(`${HUB}: created from the skeleton hub:cd.hub v1`)
  } else if (!/^# hub:cd\.hub v1 /.test(hub)) {
    notes.push(`${HUB}: its first line is not the one of the skeleton hub:cd.hub v1; the areas go between its markers all the same`)
  }
  for (const [region, kind, file] of [
    ['links', 'link', 'area.link.yml'],
    ['publish', 'publish', 'area.publish.yml'],
  ]) {
    const r = placeArea(hub, { region, kind, channel, version: AREA_VERSION, area: fill(template(file)) })
    if (r.refusal) return refuse(`${HUB}: ${r.refusal}; nothing written`)
    hub = r.text
    notes.push(`${HUB}: ${r.note}`)
  }
  // the step that gathers the link files: the array of the skeleton
  const skeletonMerge = /^ *- name: Merge the links\n(?: {8,}.*\n)+/m.exec(template('cd.hub.yml'))[0]
  const merged = placeMerge(hub, skeletonMerge)
  if (merged.refusal) return refuse(`${HUB}: ${merged.refusal}; the job links gathers the link files with the step of templates/cd.hub.yml; nothing written`)
  hub = merged.text
  if (!merged.note.endsWith('unchanged')) notes.push(`${HUB}: ${merged.note}`)
  if (hub !== read(HUB)) writes.set(HUB, hub)

  // the release workflow: the job hub after the job that makes the release
  const files = existsSync(join(repo, WORKFLOWS))
    ? readdirSync(join(repo, WORKFLOWS))
        .filter((f) => /\.ya?ml$/.test(f) && f !== 'cd.hub.yml')
        .sort()
    : []
  const wf = (f) => `${WORKFLOWS}/${f}`
  const releases = files.filter((f) => triggers(read(wf(f)).split('\n')).pushTags)
  const withHub = releases.filter((f) => jobsOf(read(wf(f)).split('\n')).some((j) => j.id === 'hub'))
  if (withHub.length) {
    for (const f of withHub) {
      const text = read(wf(f))
      if (!/uses:\s*\.\/\.github\/workflows\/cd\.hub\.yml/.test(text)) notes.push(`${wf(f)}: has a job hub that does not call ./.github/workflows/cd.hub.yml; left as it is, show it to the user`)
      else notes.push(`${wf(f)}: the job hub is there; unchanged`)
    }
  } else if (!releases.length) {
    return refuse(`no release workflow: no workflow in ${WORKFLOWS} starts on a push of tags. The hub installs from the release GoReleaser publishes, its archives and checksums: add a workflow on a push of tags v* with a job that runs goreleaser/goreleaser-action (goreleaser release --clean), then run connect again, and it adds the job hub after that job; nothing written`)
  } else {
    const found = releases.flatMap((f) => {
      const lines = read(wf(f)).split('\n')
      return jobsOf(lines)
        .filter((j) => RELEASER.test(lines.slice(j.start, j.end).join('\n')))
        .map((j) => ({ f, id: j.id }))
    })
    if (found.length !== 1) {
      const where = found.length ? found.map((j) => `${wf(j.f)} job ${j.id}`).join(', ') : `none of ${releases.map(wf).join(', ')}`
      notes.push(`the release workflow: the job that makes the release is not one (${where}); add the job hub of templates/hub.job.yml with that job in needs, by hand; no release workflow changed`)
    } else {
      const { f, id } = found[0]
      const text = appendJob(read(wf(f)), '\n' + template('hub.job.yml').replaceAll('__JOB__', id))
      writes.set(wf(f), text)
      notes.push(`${wf(f)}: the job hub added, after the job ${id}\n${diff([], template('hub.job.yml').replaceAll('__JOB__', id).replace(/\n$/, '').split('\n'))}`)
    }
  }

  // CI: the job hub-check and the area check:<channel>
  const ci = files.filter((f) => triggers(read(wf(f)).split('\n')).pullRequest)
  const withCheck = ci.filter((f) => jobsOf(read(wf(f)).split('\n')).some((j) => j.id === 'hub-check'))
  let target = withCheck[0] || (ci.length === 1 ? ci[0] : ci.find((f) => /^ci\.ya?ml$/.test(f)))
  if (!target && ci.length) {
    notes.push(`CI: ${ci.map(wf).join(', ')} all run on pull requests and none is ci.yml; the job hub-check goes into .github/workflows/ci.hub.yml`)
  }
  let text
  if (!target) {
    target = 'ci.hub.yml'
    text = read(wf(target)) ?? template('ci.hub.yml')
    if (read(wf(target)) === null) notes.push(`${wf(target)}: created (pull requests and pushes to main)`)
  } else {
    text = read(wf(target))
    if (!withCheck.length) {
      text = appendJob(text, '\n' + template('hub-check.job.yml'))
      notes.push(`${wf(target)}: the job hub-check added`)
    }
  }
  const r = placeArea(text, { region: 'check', kind: 'check', channel, version: AREA_VERSION, area: fill(template('area.check.yml')) })
  if (r.refusal) return refuse(`${wf(target)}: ${r.refusal}; nothing written`)
  notes.push(`${wf(target)}: ${r.note}`)
  if (r.text !== read(wf(target))) writes.set(wf(target), r.text)

  // the old path: install-action outside cd.hub.yml (describe, publish with
  // dist), named and left to the user
  for (const f of files) {
    const body = writes.get(wf(f)) ?? read(wf(f))
    const lines = body.split('\n')
    const old = lines.flatMap((l, i) => (/uses:\s*["']?octomation\/install-action[@/]/.test(l) && !insideArea(lines, i) ? [i + 1] : []))
    if (old.length) notes.push(`${wf(f)}: uses octomation/install-action outside the hub: areas (line ${old.join(', ')}); cd.hub.yml and hub-check do its work now: remove these steps (describe is gone since v0.3.1, publish takes no dist)`)
  }

  // the GoReleaser configuration: include_meta and its comment go
  for (const f of ['.goreleaser.yml', '.goreleaser.yaml', 'goreleaser.yml', 'goreleaser.yaml']) {
    const cfg = read(f)
    if (cfg === null) continue
    const out = dropIncludeMeta(cfg)
    if (out.text !== cfg) {
      writes.set(f, out.text)
      notes.push(`${f}: release.include_meta removed; the action checks the archives against the assets and the checksums of the release\n${out.diff}`)
    }
    break
  }

  notes.push(`left to the owner of ${owner}: admit this repository in PUB_INSTALL, {"<repository id>": "owner/repo"}, one key for every installer it publishes (none if it is admitted already); the refusal of the first publish prints the command`)
  if (!dryRun) {
    for (const [f, t] of writes) {
      mkdirSync(dirname(join(repo, f)), { recursive: true })
      writeFileSync(join(repo, f), t)
    }
  }
  return { changed: writes.size > 0, files: [...writes.keys()], notes }
}

// heldInputs reads the inputs of the channel's areas already in cd.hub.yml:
// the project's own values survive a run without flags.
function heldInputs(text, channel) {
  if (!text) return {}
  const lines = text.split('\n')
  const out = {}
  let inside = false
  for (const l of lines) {
    if (new RegExp(`^\\s*# hub:(link|publish):${channel} v\\d+\\s*$`).test(l)) inside = true
    else if (new RegExp(`^\\s*# /hub:(link|publish):${channel}\\s*$`).test(l)) inside = false
    else if (inside) {
      const m = /^\s{10}(name|since|version-command|notice):\s*(.*?)\s*$/.exec(l)
      if (m && !(m[1] in out)) out[m[1]] = unquote(m[2])
    }
  }
  return out
}

function insideArea(lines, i) {
  let open = false
  for (let k = 0; k <= i; k++) {
    if (/^\s*# hub:[a-z]+:[a-z0-9-]+ v\d+\s*$/.test(lines[k])) open = true
    else if (/^\s*# \/hub:[a-z]+:[a-z0-9-]+\s*$/.test(lines[k])) open = false
  }
  return open
}

// yamlScalar writes an input value: plain when YAML reads it back as the
// same string, else in double quotes.
function yamlScalar(v) {
  const s = String(v)
  if (/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s) && !/^(true|false|null|yes|no|on|off|~)$/i.test(s) && !/\s$/.test(s) && !/^[0-9.]+$/.test(s)) return s
  return JSON.stringify(s)
}
const unquote = (s) => (/^".*"$/.test(s) ? JSON.parse(s) : /^'.*'$/.test(s) ? s.slice(1, -1).replaceAll("''", "'") : s)

// dropIncludeMeta removes include_meta under release: with the comment
// lines right above it at its indentation, and release: itself when nothing
// else is left under it: { text, diff }.
export function dropIncludeMeta(text) {
  const lines = text.split('\n')
  const rel = lines.findIndex((l) => /^release:\s*(#.*)?$/.test(l))
  if (rel < 0) return { text, diff: '' }
  let end = rel + 1
  while (end < lines.length && (lines[end].trim() === '' || /^\s/.test(lines[end]))) end++
  const at = lines.findIndex((l, i) => i > rel && i < end && /^\s+include_meta:\s*\S/.test(l))
  if (at < 0) return { text, diff: '' }
  const indent = /^(\s*)/.exec(lines[at])[1]
  let from = at
  while (from - 1 > rel && lines[from - 1].startsWith(indent + '#')) from--
  const removed = lines.slice(from, at + 1)
  lines.splice(from, at + 1 - from)
  end -= removed.length
  const rest = lines.slice(rel + 1, end).filter((l) => l.trim() && !/^\s*#/.test(l))
  if (!rest.length) {
    // release: has nothing left: it goes with its comments, the empty line
    // after it stays as the separator it was
    const gone = lines.slice(rel, end).filter((l) => l.trim())
    lines.splice(rel, end - rel, ...lines.slice(rel, end).filter((l) => !l.trim()).slice(0, 1))
    return { text: lines.join('\n'), diff: diff([...gone.slice(0, 1), ...removed, ...gone.slice(1)], []) }
  }
  return { text: lines.join('\n'), diff: diff(removed, []) }
}

// version is the version of this skill: the pin its workflows take.
export function version() {
  return /^\s*version:\s*"?([0-9.]+)"?/m.exec(readFileSync(join(skill, 'SKILL.md'), 'utf8'))[1]
}

// isMain: run as a script, also through a symbolic link (a skill directory
// is often one): argv[1] is the link, import.meta.url the real file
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
  const VALUED = ['--repo', '--catalog', '--channel', ...INPUTS.map((k) => `--${k}`)]
  const usage = `usage: node connect.mjs --catalog OWNER/NAME [--repo DIR] [--channel NAME] [--name N] [--since vX.Y.Z] [--version-command CMD] [--notice TEXT] [--dry-run]`
  if (args.includes('--help') || args.includes('-h')) {
    console.log(usage)
    process.exit(0)
  }
  const opts = {}
  for (let i = 0; i < args.length; i++) {
    if (VALUED.includes(args[i])) {
      if (!args[i + 1] || args[i + 1].startsWith('--')) {
        console.error(`${args[i]} needs a value; ${usage}`)
        process.exit(2)
      }
      opts[args[i]] = args[++i]
    } else if (args[i] !== '--dry-run') {
      console.error(`${usage}; unknown: ${args[i]}`)
      process.exit(2)
    }
  }
  const repoDir = opts['--repo'] ?? '.'
  if (!existsSync(join(repoDir, '.git')) && !['.goreleaser.yml', '.goreleaser.yaml', 'goreleaser.yml', 'goreleaser.yaml'].some((f) => existsSync(join(repoDir, f)))) {
    console.error(`${repoDir}: not the root of a repository (no .git, no GoReleaser configuration); nothing written`)
    process.exit(2)
  }
  if (opts['--catalog'] === undefined) {
    console.error(`--catalog OWNER/NAME is required: the hub this repository publishes to; ${usage}`)
    process.exit(2)
  }
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(opts['--catalog'])) {
    console.error(`--catalog ${opts['--catalog']}: OWNER/NAME; nothing written`)
    process.exit(2)
  }
  if (opts['--channel'] !== undefined && channelProblem(opts['--channel'])) {
    console.error(`--${channelProblem(opts['--channel'])}; nothing written`)
    process.exit(2)
  }
  if (opts['--since'] !== undefined && !/^v\d+\.\d+\.\d+$/.test(opts['--since'])) {
    console.error(`--since ${opts['--since']}: vX.Y.Z; nothing written`)
    process.exit(2)
  }
  const inputs = Object.fromEntries(INPUTS.filter((k) => opts[`--${k}`] !== undefined).map((k) => [k, opts[`--${k}`]]))
  const r = connect({
    repo: repoDir,
    catalog: opts['--catalog'],
    channel: opts['--channel'] ?? CHANNEL,
    inputs,
    dryRun: args.includes('--dry-run'),
  })
  for (const n of r.notes) (r.refused ? console.error : console.log)(n)
  if (r.refused) process.exitCode = 1
}
