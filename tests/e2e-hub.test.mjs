// The hub end to end, without the network (tests/hub.mjs): publish of the
// four installers of the hub on their tags gives the records of
// tests/fixtures/hub/examples/target, the catalog they make, with the file
// of each version in history/<name>/, the links of the other hubs become
// the neighbors of a record, the check of a working copy prints its
// preview, and the check of the hub passes on both states. The mode of the
// action (INSTALL_ACTION_OFFLINE) runs the same from its entry point, link
// --hub included.

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkCatalog } from '../scripts/check.mjs'
import { ensureCue } from '../scripts/cue.mjs'
import { SCHEMAS } from '../scripts/schema.mjs'
import { CATALOG, EXAMPLES, GATE, mixedState, NOW, OVERLAY, PROJECTS, publishAll, PUBLISHER, SNAPSHOTS, WITNESSES } from './hub.mjs'
import { scratch } from './fake.mjs'

const BIN = fileURLToPath(new URL('../bin/install-action.mjs', import.meta.url))
const ACTION = fileURLToPath(new URL('../scripts/action.mjs', import.meta.url))
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const dir = (root, name) => join(root, 'catalog', name)
const ls = (d) => readdirSync(d).sort()

const target = scratch('hub-target-')
const published = await publishAll(target)

test('publish of the four installers gives the records of the examples, value for value, and their icons byte for byte', () => {
  for (const { name, out } of published.runs) {
    assert.equal(out.decision, 'publish', name)
    assert.equal(out.changed, true, name)
    const example = dir(join(EXAMPLES, 'target'), name)
    assert.deepStrictEqual(json(join(dir(target, name), 'index.json')), json(join(example, 'index.json')), name)
    const icon = existsSync(join(example, 'icon.svg'))
    assert.deepEqual(ls(dir(target, name)), icon ? ['icon.svg', 'index.json', 'install.sh'] : ['index.json', 'install.sh'], name)
    if (icon) assert.ok(readFileSync(join(dir(target, name), 'icon.svg')).equals(readFileSync(join(example, 'icon.svg'))), `${name}: icon.svg`)
  }
  assert.equal(published.messages.length, 4, 'one commit per publication')
  for (const [i, m] of published.messages.entries()) {
    const p = PROJECTS[i]
    const sha = json(join(SNAPSHOTS, p.repository.replace('/', '__'), 'release.json')).sha
    assert.equal(m, `chore(${p.name}): install ${p.tag}\n\nPlatforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64\nSource: ${p.repository}@${sha}\nPublisher: ${PUBLISHER}`)
  }
  // a whole card warns of no more than the pairs of 2.7 of its snapshot,
  // and of the links these runs do not pass
  const noLinks = 'warning: links: none given; the record goes without neighbors'
  for (const r of published.runs) assert.ok(r.lines.includes(noLinks), r.name)
  const warnings = Object.fromEntries(published.runs.map((r) => [r.name, r.lines.filter((l) => l.startsWith('warning: ') && l !== noLinks)]))
  assert.deepEqual(warnings.maintainer, ['warning: octomation/maintainer v0.6.2: project.description: warning, no-paragraph: put one paragraph under the heading of README.md'])
  assert.deepEqual(warnings.reminders, ['warning: tact-app/reminders v0.1.0: icon: warning, no-file: add docs/public/icon.svg'])
  assert.deepEqual([warnings.indexit, warnings.pulse], [[], []])
})

test('each publication writes the file of its version, the record\'s fields and the current installer', () => {
  for (const p of PROJECTS) {
    const record = json(join(dir(target, p.name), 'index.json'))
    assert.deepEqual(ls(join(target, 'history', p.name)), [`${p.tag}.json`], p.name)
    assert.deepStrictEqual(json(join(target, 'history', p.name, `${p.tag}.json`)), {
      schema: 1,
      repository_id: record.repository_id,
      tag: record.tag,
      sha: record.sha,
      published_at: record.published_at,
      listed_at: NOW.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      slogan: record.slogan,
      links: { release: record.links.release },
      profile: 'published',
      publisher: record.publisher,
      platforms: record.platforms,
      layout: record.layout,
      installer: `catalog/${p.name}/install.sh`,
    })
  }
})

test('the links of the other hubs become neighbors, cut down to what the catalog declares; the same links again write nothing', async () => {
  const root = scratch('hub-neighbors-')
  const links = {
    brew: { url: 'https://brew.octolab.org/maintainer/', install: [{ id: 'brew', command: 'brew install octolab/tap/maintainer' }, { id: 'Bad Id', command: 'x' }], name: 'maintainer', service: true, service_url: 'http://localhost:17841/' },
    install: { url: 'https://install.octolab.org/catalog/maintainer/' },
    skills: { url: 'ftp://skills.octolab.org/maintainer' },
    vanity: { url: 'https://go.octolab.org/maintainer/', install: [{ id: 'go-install', command: 'go install go.octolab.org/toolset/maintainer@v0.6.2' }], service: 'yes' },
    changelog: { url: 'https://kamil.samigullin.info/changelog/2026-11-27-maintainer-v0.6.2/', slogan: 'Room to breathe' },
    pages: { url: 'https://example.org/' },
  }
  const run = await publishAll(root, { links: { maintainer: JSON.stringify(links) } })
  const m = run.runs.find((r) => r.name === 'maintainer')
  const record = json(join(dir(root, 'maintainer'), 'index.json'))
  assert.deepStrictEqual(record.neighbors, {
    brew: { url: links.brew.url, install: [links.brew.install[0]], name: 'maintainer', service: true },
    vanity: { url: links.vanity.url, install: links.vanity.install },
    changelog: links.changelog,
  })
  assert.deepEqual(
    m.lines.filter((l) => l.startsWith('warning: links')),
    ['warning: links.skills: no https url of one line and at most 2048 characters; the link is dropped', 'warning: links.vanity.service: not a value a link takes; the fact is dropped'],
  )
  assert.deepEqual(json(join(root, 'history/maintainer/v0.6.2.json')).notes, { url: links.changelog.url, slogan: 'Room to breathe' })
  // an indexit without links goes without neighbors, with a warning
  assert.equal('neighbors' in json(join(dir(root, 'indexit'), 'index.json')), false)
  assert.ok(run.runs.find((r) => r.name === 'indexit').lines.includes('warning: links: none given; the record goes without neighbors'))
  const again = await publishAll(root, { links: { maintainer: JSON.stringify(links) } })
  for (const { name, out } of again.runs) assert.equal(out.decision, 'unchanged', name)
  // links that are not JSON: a warning, the record without neighbors
  const broken = await publishAll(root, { links: { maintainer: '{' } })
  assert.equal(broken.runs[0].out.decision, 'publish')
  assert.equal('neighbors' in json(join(dir(root, 'maintainer'), 'index.json')), false)
  assert.ok(broken.runs[0].lines.some((l) => /^warning: links: not JSON/.test(l)))
})

test('publish again over its own catalog writes nothing', async () => {
  const again = await publishAll(target)
  for (const { name, out } of again.runs) assert.equal(out.decision, 'unchanged', name)
  assert.equal(again.messages.length, 0)
})

test('the check of the hub passes on target and mixed: cue vet of #Record and install-action check --root', async () => {
  const mixed = scratch('hub-mixed-check-')
  mixedState(mixed, target)
  const cue = await ensureCue()
  for (const root of [target, mixed]) {
    const records = PROJECTS.map((p) => join(dir(root, p.name), 'index.json'))
    execFileSync(cue, ['vet', '-c', '-d', '#Record', ...SCHEMAS, ...records], { stdio: 'pipe' })
    const r = spawnSync(process.execPath, [BIN, 'check', '--root', root, '--gate', 'required'], { env: { PATH: process.env.PATH, PUB_INSTALL: GATE }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stdout, '4 record(s): each a whole pair, admitted by PUB_INSTALL\n')
    assert.deepEqual((await checkCatalog({ root, gate: 'required', env: { PUB_INSTALL: GATE } })).problems, [])
  }
})

test('the check of the hub checks the history: the schema of each file, its tag and repository, the file of the record\'s tag against the record, the installer', async () => {
  const env = { PUB_INSTALL: GATE }
  const broken = async (edit) => {
    const root = scratch('hub-history-')
    cpSync(target, root, { recursive: true })
    edit(root)
    return (await checkCatalog({ root, gate: 'required', env })).problems
  }
  const file = (root) => join(root, 'history/maintainer/v0.6.2.json')
  const change = (root, f) => {
    const v = json(file(root))
    f(v)
    writeFileSync(file(root), JSON.stringify(v, null, 2) + '\n')
  }
  assert.deepEqual(await broken(() => {}), [])
  let p = await broken((root) => change(root, (v) => (v.schema = 2)))
  assert.match(p.join('\n'), /^history\/maintainer\/v0\.6\.2\.json does not pass #Version of schema\/install\.cue/m)
  p = await broken((root) => change(root, (v) => (v.tag = 'v0.6.1')))
  assert.match(p.join('\n'), /^history\/maintainer\/v0\.6\.2\.json: the file of v0\.6\.1$/m)
  p = await broken((root) => change(root, (v) => (v.slogan = 'Another slogan')))
  assert.match(p.join('\n'), /^history\/maintainer\/v0\.6\.2\.json does not agree with the record: slogan$/m)
  // notes is the record's changelog neighbour; profile is common too
  p = await broken((root) => change(root, (v) => (v.notes = { url: 'https://example.org/changelog/v0.6.2/' })))
  assert.match(p.join('\n'), /^history\/maintainer\/v0\.6\.2\.json does not agree with the record: notes$/m)
  p = await broken((root) => change(root, (v) => (v.profile = 'derived')))
  assert.match(p.join('\n'), /^history\/maintainer\/v0\.6\.2\.json does not agree with the record: profile$/m)
  p = await broken((root) => change(root, (v) => (v.repository_id = 1)))
  assert.match(p.join('\n'), /^history\/maintainer\/v0\.6\.2\.json: repository 1, the record is of repository 325270885$/m)
  p = await broken((root) => change(root, (v) => (v.installer = `history/maintainer/install.${'a'.repeat(64)}.sh`)))
  assert.match(p.join('\n'), /^history\/maintainer\/v0\.6\.2\.json: installer history\/maintainer\/install\.a{64}\.sh does not exist$/m)
  p = await broken((root) => writeFileSync(join(root, 'history/maintainer/notes.txt'), 'x\n'))
  assert.match(p.join('\n'), /^history\/maintainer\/notes\.txt: a file the contract does not name/m)
  p = await broken((root) => {
    mkdirSync(join(root, 'history/gone'), { recursive: true })
    writeFileSync(join(root, 'history/gone/v1.0.0.json'), '{}\n')
  })
  assert.match(p.join('\n'), /^history\/gone: a history without a record catalog\/gone; revoke removes both$/m)
  // a record without the file of its tag: a warning, as after a publication by an older pin
  const root = scratch('hub-history-')
  cpSync(target, root, { recursive: true })
  rmSync(file(root))
  const r = await checkCatalog({ root, gate: 'required', env })
  assert.deepEqual(r.problems, [])
  assert.ok(r.warnings.includes('history/maintainer: no file of v0.6.2, the version of the record: the record was written without its version file (a run on an older pin, or before the history was filled); publish v0.6.2 again'), r.warnings.join('\n'))
})

// workingCopy writes the working copy of maintainer from its snapshot:
// README.md, docs/public/icon.svg and the configuration GoReleaser ran with.
function workingCopy() {
  const d = scratch('maintainer-')
  const snap = join(SNAPSHOTS, 'octomation__maintainer')
  mkdirSync(join(d, 'docs/public'), { recursive: true })
  cpSync(join(snap, 'README.md'), join(d, 'README.md'))
  cpSync(join(snap, 'icon.svg'), join(d, 'docs/public/icon.svg'))
  cpSync(join(WITNESSES, 'maintainer', 'config.yaml'), join(d, '.goreleaser.yml'))
  return d
}
function offlineFile(overlay) {
  const d = scratch('offline-')
  const file = join(d, 'offline.json')
  writeFileSync(file, JSON.stringify({ snapshots: SNAPSHOTS, witnesses: WITNESSES, overlay, catalog: CATALOG, out: join(d, 'out'), gate: GATE }))
  return file
}
const previewOf = (args, overlay) =>
  spawnSync(process.execPath, [BIN, 'preview', '--repository', 'octomation/maintainer', ...args], { env: { PATH: process.env.PATH, INSTALL_ACTION_OFFLINE: offlineFile(overlay) }, encoding: 'utf8' })

test('check of the working copy of maintainer prints the preview and the warnings', () => {
  const wc = workingCopy()
  let r = previewOf(['--path', wc], null)
  assert.equal(r.status, 0, r.stderr)
  const view = JSON.parse(r.stdout)
  const example = json(join(dir(join(EXAMPLES, 'target'), 'maintainer'), 'index.json'))
  for (const k of ['profile', 'publisher', 'tag', 'sha', 'published_at', 'slogan', 'links', 'schema']) assert.ok(!(k in view), k)
  assert.deepEqual(Object.keys(view), ['repository_id', 'repository', 'project', 'icon', 'since', 'platforms', 'binaries', 'checksum', 'layout', 'script', 'version_command', 'notice'])
  for (const k of ['repository_id', 'repository', 'icon', 'platforms', 'binaries', 'checksum', 'layout', 'script']) assert.deepEqual(view[k], example[k], k)
  assert.deepEqual({ ...view.project, kind: 'service', theme: 'dev-workflow', family: 'octolab' }, example.project, 'as-is: no axes yet')
  assert.deepEqual(r.stderr.trim().split('\n'), [
    'warning: project.kind: warning, no-declaration: add one topic kind--<kind> to the repository',
    'warning: project.theme: warning, no-declaration: add one topic theme--<theme> to the repository',
    'warning: project.description: warning, no-paragraph: put one paragraph under the heading of README.md',
    'axis kind: —',
    'axis theme: —',
    'axis family: —',
    'axis status: active',
  ])
  // the target topics: the preview is the example's, but the release
  r = previewOf(['--path', wc], OVERLAY)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout).project, example.project)
  assert.match(r.stderr, /^axis kind: service\naxis theme: dev-workflow\naxis family: octolab\naxis status: active$/m)
  // a value outside the values in use is a note, not a warning
  r = previewOf(['--path', wc], { projects: { 'octomation/maintainer': { add_topics: ['kind--service', 'theme--dev-tools'] } } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /^axis theme: dev-tools\nnote: theme dev-tools is not one of the values in use/m)
  assert.doesNotMatch(r.stderr, /warning: project\.theme/)
  // a version-command with no dist is not checked: a warning
  r = previewOf(['--path', wc, '--version-command', 'maintainer version'], OVERLAY)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /version-command "maintainer version" is not checked: no dist/)
  assert.equal(JSON.parse(r.stdout).version_command, 'maintainer version')
})

test('check with dist: the model of the working copy, dist for version-command only, a stale dist warned', () => {
  const dist = join(WITNESSES, 'maintainer')
  const wc = workingCopy()
  // dist of the same configuration: no warning about it; no archive in it
  let r = previewOf(['--path', wc, '--dist', dist, '--version-command', 'maintainer version'], OVERLAY)
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stderr, /is stale/)
  assert.match(r.stderr, /version-command "maintainer version" is not checked: .* has no archive for the platform of the runner/)
  // the working copy changed after the dist: the preview is of the working copy
  const config = join(wc, '.goreleaser.yml')
  writeFileSync(config, readFileSync(config, 'utf8').replace('algorithm: sha256', 'algorithm: sha512'))
  r = previewOf(['--path', wc, '--dist', dist], OVERLAY)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /is stale: what GoReleaser built there is not what .*\.goreleaser\.yml makes; run goreleaser release --snapshot --clean again/)
  assert.equal(JSON.parse(r.stdout).checksum, 'sha512')
  // the fact of the channel is the working copy's too: its service block
  // gone, kind--service is refused though the old dist has one
  const wc2 = workingCopy()
  const c2 = join(wc2, '.goreleaser.yml')
  writeFileSync(c2, readFileSync(c2, 'utf8').replace(/^ {4}service: \|\n(?: {6}.*\n)+/m, ''))
  assert.doesNotMatch(readFileSync(c2, 'utf8'), /^ {4}service:/m)
  r = previewOf(['--path', wc2, '--dist', dist], OVERLAY)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^refused: the repository declares kind--service, but the GoReleaser configuration has no service block in brews$/m)
  // since must be a release tag
  r = previewOf(['--path', wc, '--since', 'latest'], OVERLAY)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^refused: since latest: release tags look like vX\.Y\.Z$/m)
})

test('check refuses a kind against the service block, a form error after the line about topics, and a command of no binary', () => {
  const wc = workingCopy()
  let r = previewOf(['--path', wc], { projects: { 'octomation/maintainer': { add_topics: ['kind--cli'] } } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^refused: the GoReleaser configuration has a service block in brews, but the repository declares kind--cli; declare kind--service$/m)
  r = previewOf(['--path', wc], { projects: { 'octomation/maintainer': { add_topics: ['kind--service', 'theme--agents', 'theme--knowledge'] } } })
  assert.equal(r.status, 1)
  const lines = r.stderr.trim().split('\n')
  const at = lines.findIndex((l) => /^topics: 9 of 20 places taken/.test(l))
  assert.ok(at >= 0 && at < lines.findIndex((l) => l.startsWith('refused:')), r.stderr)
  assert.match(r.stderr, /^refused: project\.theme: form error, multiple-values \(agents, knowledge\)/m)
  r = previewOf(['--path', wc, '--version-command', 'sh -c id'], OVERLAY)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^refused: version-command "sh -c id" runs sh, which is not one of the binaries: maintainer$/m)
})

test('the action without the network: publish, link, check and link --hub from its entry point', () => {
  const d = scratch('action-offline-')
  const file = join(d, 'offline.json')
  const out = join(d, 'out')
  writeFileSync(file, JSON.stringify({ snapshots: SNAPSHOTS, witnesses: WITNESSES, overlay: OVERLAY, catalog: CATALOG, out, gate: GATE }))
  const run = (inputs, env = {}) =>
    spawnSync(process.execPath, [ACTION], {
      env: { PATH: process.env.PATH, INSTALL_ACTION_OFFLINE: file, ...Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])), ...env },
      encoding: 'utf8',
    })
  // dist is gone since v0.3.1: the model is held against the release
  let r = run({ command: 'publish', token: 't', 'catalog-repository': CATALOG, tag: 'v0.6.2', dist: 'dist' }, { GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /::error::publish takes no dist since v0.3.1/)
  r = run({ command: 'publish', token: 't', 'catalog-repository': CATALOG, tag: 'v0.6.2', 'version-command': 'maintainer version', notice: 'Runs a service on port 17841.' }, { GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885' })
  assert.equal(r.status, 0, r.stdout)
  const record = json(join(out, 'catalog/maintainer/index.json'))
  assert.equal(record.version_command, 'maintainer version', 'taken as given: publish runs no binary')
  assert.equal(record.notice, 'Runs a service on port 17841.')
  assert.doesNotMatch(r.stdout, /::warning::version-command/)
  assert.match(r.stdout, /version-command "maintainer version": taken as given; publish runs no binary of the release/)
  assert.ok(existsSync(join(out, 'history/maintainer/v0.6.2.json')))
  // describe is gone
  r = run({ command: 'describe', token: 't', 'catalog-repository': CATALOG }, { GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /::error::command must be check, publish, link or render, not describe: install-action has no describe since v0\.3\.1/)
  // link: the file and the output; no link, no file
  const linkFile = join(d, 'links/install.json')
  const outputs = join(d, 'outputs')
  r = run({ command: 'link', tag: 'v0.6.2', 'catalog-url': 'https://install.octolab.org', since: 'v0.6.2', 'link-file': linkFile }, { GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_OUTPUT: outputs })
  assert.equal(r.status, 0, r.stdout)
  const link = {
    url: 'https://install.octolab.org/catalog/maintainer/',
    install: [{ id: 'curl', command: 'curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin' }],
    since: 'v0.6.2',
    platforms: ['darwin/amd64', 'darwin/arm64', 'linux/amd64', 'linux/arm64'],
  }
  assert.deepStrictEqual(json(linkFile), link)
  assert.match(readFileSync(outputs, 'utf8'), /^link=\{"url":"https:\/\/install\.octolab\.org\/catalog\/maintainer\/"/m)
  assert.match(readFileSync(outputs, 'utf8'), /^decision=link\nchanged=false\n/m)
  // an empty tag: the latest stable release
  const latest = join(d, 'links/latest.json')
  r = run({ command: 'link', 'catalog-url': 'https://install.octolab.org', since: 'v0.6.2', 'link-file': latest }, { GITHUB_REPOSITORY: 'octomation/maintainer' })
  assert.equal(r.status, 0, r.stdout)
  assert.deepStrictEqual(json(latest), link)
  const none = join(d, 'links/none.json')
  const noneOutputs = join(d, 'none-outputs')
  r = run({ command: 'link', tag: 'v0.6.2-rc.1', 'catalog-url': 'https://install.octolab.org', 'link-file': none }, { GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_OUTPUT: noneOutputs })
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /::notice::no link: v0\.6\.2-rc\.1 is no stable vX\.Y\.Z/)
  assert.equal(existsSync(none), false)
  assert.equal(readFileSync(noneOutputs, 'utf8'), 'decision=none\nchanged=false\nlink=\n')
  r = run({ command: 'link', tag: 'v0.6.2', 'catalog-url': 'https://install.octolab.org/x' }, { GITHUB_REPOSITORY: 'octomation/maintainer' })
  assert.equal(r.status, 2)
  // link --hub over what publish wrote
  const hub = spawnSync(process.execPath, [BIN, 'link', '--hub', out, '--catalog-url', 'https://install.octolab.org'], { env: { PATH: process.env.PATH }, encoding: 'utf8' })
  assert.equal(hub.status, 0, hub.stderr)
  assert.deepStrictEqual(JSON.parse(hub.stdout), { 325270885: { repository: 'octomation/maintainer', ...link } })
  // check on the working copy
  const checkOutputs = join(d, 'check-outputs')
  r = run({ command: 'check' }, { GITHUB_WORKSPACE: workingCopy(), GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885', GITHUB_OUTPUT: checkOutputs })
  assert.equal(r.status, 0, r.stdout)
  assert.match(readFileSync(checkOutputs, 'utf8'), /^decision=pass\nchanged=false\n/)
  assert.match(r.stdout, /^preview of maintainer, as the catalog would get it without the release:\n\{/m)
  // a refusal fails the step and says refuse
  const refused = join(d, 'refused-outputs')
  r = run({ command: 'check', 'version-command': 'sh -c id' }, { GITHUB_WORKSPACE: workingCopy(), GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885', GITHUB_OUTPUT: refused })
  assert.equal(r.status, 1, r.stdout)
  assert.match(readFileSync(refused, 'utf8'), /^decision=refuse\nchanged=false\n/)
  // check is of the repository the workflow runs in: its id, as publish checks it;
  // the input repository is render's
  r = run({ command: 'check', repository: 'octopot/indexit' }, { GITHUB_WORKSPACE: workingCopy(), GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '42' })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /::error::octomation\/maintainer has id 325270885, but the workflow runs in repository 42/)
})
