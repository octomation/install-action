// The skill install-action: the blocks it keeps in a publisher's AGENTS.md,
// on files made up here (no publisher's repository is read), and connect,
// which also adds the publish workflow.

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { insertBlocks, parseBlock } from '../skills/install-action/scripts/blocks.mjs'
import { connect, tagCommit, version } from '../skills/install-action/scripts/connect.mjs'

// the hub the tests connect to: the skill knows none of its own
const CATALOG = 'example/install'

// the tags of install-action, read by connect with git ls-remote: a local
// repository here, never the network. TAGS holds the tag of the skill's
// version, annotated; PIN is the line the areas take.
const git = (dir, ...a) => {
  const r = spawnSync('git', ['-c', 'tag.gpgSign=false', '-c', 'commit.gpgSign=false', '-C', dir, ...a], { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}
const tagsRepo = ({ annotated = true, tag = `v${version()}` } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'skill-tags-'))
  git(dir, 'init', '-q')
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'release')
  const commit = git(dir, 'rev-parse', 'HEAD')
  if (tag) git(dir, 'tag', ...(annotated ? ['-a', '-m', tag] : []), tag)
  return { dir, commit, object: tag ? git(dir, 'rev-parse', tag) : null }
}
const TAGS = tagsRepo()
process.env.INSTALL_ACTION_PIN_REMOTE = TAGS.dir
const PIN = `octomation/install-action@${TAGS.commit} # v${version()}`
process.on('exit', () => rmSync(TAGS.dir, { recursive: true, force: true }))

const skill = new URL('../skills/install-action/', import.meta.url)
const common = parseBlock(readFileSync(new URL('blocks/presentation.md', skill), 'utf8'))
const install = parseBlock(readFileSync(new URL('blocks/install.md', skill), 'utf8'))
// a channel block of another hub, as its skill would write it
const other = (name, version = 1, line = `${name} specifics.`) =>
  parseBlock(`<!-- hub:${name} v${version} -->\n### ${name}\n\n- ${line}\n<!-- /hub:${name} -->\n`)

const run = (text, channel = install) => insertBlocks(text, { common, channel })
const blockOf = (text, name) => {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => new RegExp(`^<!-- hub:${name} v\\d+ -->$`).test(l))
  const end = lines.indexOf(`<!-- /hub:${name} -->`)
  return start < 0 ? null : lines.slice(start, end + 1).join('\n')
}

const RELEASING = `# Agent guide

Read this first.

## Releasing

1. Write the release note.
2. Tag: \`git tag -s vX.Y.Z\`.

## Other

Text.
`

test('the common block is the canonical text, word for word', (t) => {
  const canonical = process.env.PRESENTATION_BLOCK
  if (!canonical) return t.skip('PRESENTATION_BLOCK names no file with the canonical common block')
  assert.ok(existsSync(canonical), `PRESENTATION_BLOCK=${canonical}: no such file`)
  const md = readFileSync(canonical, 'utf8')
  const fenced = md.split('````markdown\n')[1].split('\n````')[0]
  assert.equal(common.lines.join('\n'), fenced)
})

test('an empty file gets the section "## Before a release" and both blocks', () => {
  const { text, notes } = run('')
  assert.ok(text.startsWith('## Before a release\n\n<!-- hub:presentation v1 -->\n### How the hubs present this project\n'))
  assert.ok(text.endsWith('<!-- /hub:install -->\n'))
  assert.ok(text.indexOf('<!-- /hub:presentation -->\n\n<!-- hub:install v1 -->') > 0)
  assert.ok(notes.some((n) => n.includes('Before a release')))
  assert.equal(blockOf(text, 'presentation'), common.lines.join('\n'))
})

test('a file with a section about the release gets the blocks right after its heading, before the tag step', () => {
  const { text } = run(RELEASING)
  const lines = text.split('\n')
  const h = lines.indexOf('## Releasing')
  assert.equal(lines[h + 1], '')
  assert.equal(lines[h + 2], '<!-- hub:presentation v1 -->')
  assert.ok(text.indexOf('<!-- /hub:install -->\n\n1. Write the release note.') > 0)
  assert.ok(text.indexOf('<!-- hub:install') < text.indexOf('git tag'))
  // headings inside the blocks sit one level below the section
  assert.ok(text.includes('\n### How the hubs present this project\n'))
  assert.ok(text.endsWith('## Other\n\nText.\n'))
})

test('the headings follow the section level, and a heading in code is not a section', () => {
  const md = '# Guide\n\n```md\n## Releasing\n```\n\n### Release steps\n\nTag it.\n'
  const { text } = run(md)
  assert.ok(text.includes('### Release steps\n\n<!-- hub:presentation v1 -->\n#### How the hubs present this project\n'))
  assert.ok(text.includes('\n#### Install script\n'))
  assert.ok(text.includes('```md\n## Releasing\n```'))
})

test('a second run changes nothing', () => {
  for (const md of ['', RELEASING, '# Only a title\n']) {
    const once = run(md).text
    const twice = run(once)
    assert.equal(twice.text, once)
    assert.deepEqual(twice.notes, [])
  }
})

test('a file with the common block of another channel: install joins the group in alphabetical order', () => {
  // brew came first: common block, then hub:brew
  const brew = insertBlocks(RELEASING, { common, channel: other('brew') }).text
  const { text, notes } = run(brew)
  assert.deepEqual(notes, ['inserted hub:install v1'])
  assert.ok(text.indexOf('<!-- /hub:brew -->\n\n<!-- hub:install v1 -->') > 0)
  // skills came first: install goes before it, right after the common block
  const skills = insertBlocks(RELEASING, { common, channel: other('skills') }).text
  const t2 = run(skills).text
  assert.ok(t2.indexOf('<!-- /hub:presentation -->\n\n<!-- hub:install v1 -->') > 0)
  assert.ok(t2.indexOf('<!-- /hub:install -->\n\n<!-- hub:skills v1 -->') > 0)
})

// the neighbours' channel blocks, copies of what their skills write:
// tests/skill/neighbours, or INSTALL_NEIGHBOURS, another directory with the
// same files
const NEIGHBOURS = process.env.INSTALL_NEIGHBOURS || new URL('skill/neighbours/', import.meta.url).pathname
const neighbour = (file) => parseBlock(readFileSync(join(NEIGHBOURS, file), 'utf8'))

test('four channels in any order give one file', () => {
  const channels = [neighbour('homebrew-tap.md'), install, neighbour('skills.md'), neighbour('vanity.md')]
  const perms = (xs) => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])))
  for (const start of ['', RELEASING]) {
    const results = new Set(perms(channels).map((order) => order.reduce((md, channel) => insertBlocks(md, { common, channel }).text, start)))
    assert.equal(results.size, 1)
    const [one] = results
    const order = [...one.matchAll(/^<!-- hub:([a-z]+) v\d+ -->$/gm)].map((m) => m[1])
    assert.deepEqual(order, ['presentation', 'brew', 'install', 'skills', 'vanity'])
  }
})

test('a block of any other version, lower or higher, is replaced whole', () => {
  const old = run(RELEASING).text.replace('<!-- hub:install v1 -->', '<!-- hub:install v0 -->').replace('Keep `.goreleaser.yml`', 'Old text')
  const { text, notes } = run(old)
  assert.equal(blockOf(text, 'install'), install.lines.join('\n'))
  assert.ok(notes.includes('replaced hub:install v0 with hub:install v1'))
  // a block of the earlier contracts, v2, is replaced as well
  const earlier = run(RELEASING).text.replace('<!-- hub:presentation v1 -->', '<!-- hub:presentation v2 -->').replace('<!-- hub:install v1 -->', '<!-- hub:install v2 -->')
  const r = run(earlier)
  assert.equal(r.text, run(RELEASING).text)
  assert.deepEqual(r.notes, ['replaced hub:presentation v2 with hub:presentation v1', 'replaced hub:install v2 with hub:install v1'])
  assert.ok(!r.notes.some((n) => n.startsWith('kept')))
})

test('text changed by hand between the markers is replaced, and the change is told', () => {
  const edited = run(RELEASING).text.replace('Every hub shows it.', 'Every hub shows it, we hope.')
  const { text, notes } = run(edited)
  assert.equal(blockOf(text, 'presentation'), common.lines.join('\n'))
  assert.ok(notes[0].includes('changed by hand'))
  assert.ok(notes.some((n) => n.includes('we hope')))
})

test('og.png becomes thumb.png outside the blocks, code included, with a diff; a second run changes nothing; a size is named', () => {
  const md = '## Releasing\n\n- Update `docs/public/og.png` (1733×908).\n\n```python\nb = Image.open("docs/public/og.png")\nassert b.size == (1733, 908)\n```\n\nNot blog.png, nor og.pngx.\n'
  const { text, notes } = run(md)
  assert.ok(text.includes('- Update `docs/public/thumb.png` (1733×908).'))
  assert.ok(text.includes('b = Image.open("docs/public/thumb.png")'))
  assert.ok(text.includes('Not blog.png, nor og.pngx.'))
  assert.ok(notes.some((n) => n.includes('og.png is thumb.png') && n.includes('- - Update `docs/public/og.png`') && n.includes('+ - Update `docs/public/thumb.png`')))
  assert.equal(notes.filter((n) => /1733×908 against docs\/public\/thumb\.png/.test(n)).length, 2)
  const again = run(text)
  assert.equal(again.text, text)
  assert.ok(!again.notes.some((n) => n.includes('og.png is thumb.png')))
  // inside a block of another channel og.png stays
  const inBlock = '## Releasing\n\n<!-- hub:brew v1 -->\nUpdate og.png.\n<!-- /hub:brew -->\n'
  assert.ok(run(inBlock).text.includes('Update og.png.'))
})

// a project of its own: a release workflow with a GoReleaser job, a CI on
// pull requests, a GoReleaser configuration with include_meta
const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'skill-'))
  mkdirSync(join(dir, '.github/workflows'), { recursive: true })
  writeFileSync(join(dir, 'AGENTS.md'), RELEASING)
  writeFileSync(
    join(dir, '.github/workflows/cd.yml'),
    ['name: CD', 'on:', '  push:', "    tags: [ 'v*' ]", 'permissions:', '  contents: read', 'jobs:', '  release:', '    runs-on: ubuntu-24.04', '    steps:', '      - uses: goreleaser/goreleaser-action@a4f02ab5355a589de60d917a659ce617ed19b3de # v7.3.0', ''].join('\n'),
  )
  writeFileSync(join(dir, '.github/workflows/ci.yml'), ['name: CI', 'on:', '  pull_request:', 'jobs:', '  test:', '    runs-on: ubuntu-24.04', '    steps:', '      - run: go test ./...', ''].join('\n'))
  writeFileSync(
    join(dir, '.goreleaser.yml'),
    ['version: 2', '', 'release:', '  # metadata.json and artifacts.json beside the archives: octomation/install-action', '  # renders the installer at install.octolab.org from them', '  include_meta: true', '  # the title from the release note', '  name_template: "{{ .Tag }}"', '', 'checksum:', '  name_template: checksums.txt', ''].join('\n'),
  )
  return dir
}
const wf = (dir, f) => readFileSync(join(dir, '.github/workflows', f), 'utf8')
const template = (f) => readFileSync(new URL(`templates/${f}`, skill), 'utf8')

test('connect: cd.hub.yml from the skeleton with the areas of install, the job hub after the release job, hub-check in CI, include_meta gone; a second run changes nothing', () => {
  const dir = project()
  try {
    const first = connect({ catalog: CATALOG, repo: dir, inputs: { since: 'v0.6.2', 'version-command': 'tool version' } })
    assert.ok(first.changed)
    // the npx command of the block hub:install is pinned like the areas
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
    assert.ok(agents.includes(`\`npx -y github:octomation/install-action#${TAGS.commit} preview --path . --dist dist # v${version()}\` with the same inputs.`), agents)
    const hub = wf(dir, 'cd.hub.yml')
    // the skeleton, byte for byte, around the areas
    const areas = /^ *# hub:(link|publish):install v1\n[\s\S]*?^ *# \/hub:\1:install\n/gm
    assert.equal(hub.replace(areas, ''), template('cd.hub.yml'))
    assert.match(hub, /      # hub:links begin\n      # hub:link:install v1\n      - name: Link install\n        continue-on-error: true\n/)
    assert.match(hub, /          link-file: \.hub-links\/install\.json\n          catalog-repository: example\/install\n          since: v0\.6\.2\n          version-command: tool version\n      # \/hub:link:install\n      # hub:links end/)
    assert.match(hub, /  # hub:publish begin\n  # hub:publish:install v1\n  install:\n    name: Install\n    needs: \[ tag, links \]\n    if: \$\{\{ !cancelled\(\) && needs\.tag\.result == 'success' \}\}/)
    assert.match(hub, /          tag: \$\{\{ needs\.tag\.outputs\.tag \}\}\n          links: \$\{\{ needs\.links\.outputs\.links \}\}\n/)
    // publish and link name the same hub; no address of it anywhere
    assert.match(hub, /          token: \$\{\{ steps\.hub\.outputs\.token \}\}\n          catalog-repository: example\/install\n          since: v0\.6\.2\n/)
    assert.match(hub, /          owner: example\n          repositories: install\n/)
    assert.ok(!/catalog-url|https:\/\/install\./.test(hub))
    // the job links merges the link files into one array, the input links of publish
    assert.ok(hub.includes(`          if ((\${#files[@]})); then links="$(jq -c -s '.' "\${files[@]}")"; fi\n          echo "links=\${links}" >> "\${GITHUB_OUTPUT}"\n`))
    assert.ok(hub.includes(`        uses: ${PIN}\n`))
    assert.ok(!hub.includes('pin: sha after release'))
    assert.ok(!/__[A-Z_]+__/.test(hub))
    assert.ok(!/upload-artifact|download-artifact|dist:/.test(hub), 'no witness: no dist, no metadata')
    const cd = wf(dir, 'cd.yml')
    assert.ok(cd.endsWith(`      - uses: goreleaser/goreleaser-action@a4f02ab5355a589de60d917a659ce617ed19b3de # v7.3.0\n\n${template('hub.job.yml').replaceAll('__JOB__', 'release')}`))
    assert.match(cd, /if: \$\{\{ !cancelled\(\) && needs\.release\.result == 'success' && startsWith\(github\.ref, 'refs\/tags\/'\) \}\}/)
    const ci = wf(dir, 'ci.yml')
    assert.match(ci, /\n\n  hub-check:\n    name: Hubs\n[\s\S]*      # hub:check begin\n      # hub:check:install v1\n      - name: Check install\n        if: \$\{\{ !cancelled\(\) \}\}\n[\s\S]*          command: check\n          catalog-repository: example\/install\n          since: v0\.6\.2\n          version-command: tool version\n      # \/hub:check:install\n      # hub:check end\n$/)
    assert.ok(!/continue-on-error/.test(ci))
    const cfg = readFileSync(join(dir, '.goreleaser.yml'), 'utf8')
    assert.ok(!cfg.includes('include_meta') && !cfg.includes('renders the installer'))
    assert.ok(cfg.includes('release:\n  # the title from the release note\n  name_template:'))
    assert.ok(first.notes.some((n) => n.includes('include_meta removed') && n.includes('-   include_meta: true')))
    // a second run, without the flags: the inputs stay, nothing changes
    const second = connect({ catalog: CATALOG, repo: dir })
    assert.equal(second.changed, false, second.notes.join('\n'))
    assert.ok(second.notes.includes('.github/workflows/cd.yml: the job hub is there; unchanged'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('connect in the repository of install-action itself: its areas call the action by path, ./; a fork among the push URLs, another name or no action.yml keep the pin ', () => {
  const pins = (dir) => [wf(dir, 'cd.hub.yml'), wf(dir, 'ci.yml')].join('').match(/^\s+uses: (?:\.\/|octomation\/install-action@)\S*.*$/gm)
  const cases = [
    ['https://github.com/octomation/install-action.git', null, true],
    ['git@github.com:Octomation/install-action', null, true],
    ['https://github.com/octomation/install-action', 'https://github.com/fork/install-action', false],
    ['https://github.com/octomation/install-action', ['https://github.com/octomation/install-action', 'https://github.com/fork/install-action'], false],
    ['https://github.com/octomation/vanity-action', null, false],
    ['https://gitlab.com/octomation/install-action.git', null, false],
    ['https://github.com/octomation/install-action', null, false, { noAction: true }],
  ]
  for (const [fetch, push, self, o = {}] of cases) {
    const dir = project()
    try {
      if (!o.noAction) writeFileSync(join(dir, 'action.yml'), 'name: install-action\nruns:\n  using: node24\n  main: scripts/action.mjs\n')
      git(dir, 'init', '-q')
      git(dir, 'remote', 'add', 'origin', fetch)
      if (push) for (const u of [].concat(push)) git(dir, 'remote', 'set-url', '--push', '--add', 'origin', u)
      const first = connect({ catalog: CATALOG, repo: dir })
      const uses = pins(dir)
      assert.equal(uses.length, 3, `${fetch}: ${uses}`)
      if (self) {
        assert.ok(uses.every((l) => l.trim() === 'uses: ./'), `${fetch}: ${uses}`)
        assert.ok(first.notes.some((n) => n.includes('uses: ./')))
      } else {
        assert.ok(uses.every((l) => l.trim() === `uses: ${PIN}`), `${fetch} ${push}: ${uses}`)
      }
      assert.equal(connect({ catalog: CATALOG, repo: dir }).changed, false, `${fetch}: a second run`)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('connect pins the commit of the tag: an annotated tag peeled, never the tag object; a lightweight tag as is', () => {
  const tag = `v${version()}`
  const light = tagsRepo({ annotated: false })
  try {
    assert.notEqual(TAGS.object, TAGS.commit, 'an annotated tag is an object of its own')
    assert.deepEqual(tagCommit(tag, { remote: TAGS.dir }), { sha: TAGS.commit })
    assert.equal(light.object, light.commit)
    assert.deepEqual(tagCommit(tag, { remote: light.dir }), { sha: light.commit })
    assert.equal(tagCommit(tag, { remote: '--upload-pack=touch /tmp/x' }).sha, null)
    for (const [remote, commit] of [[TAGS.dir, TAGS.commit], [light.dir, light.commit]]) {
      const dir = project()
      try {
        const first = connect({ catalog: CATALOG, repo: dir, pinRemote: remote })
        const uses = [wf(dir, 'cd.hub.yml'), wf(dir, 'ci.yml')].join('').match(/^\s+uses: octomation\/install-action\S*.*$/gm)
        assert.equal(uses.length, 3)
        assert.ok(uses.every((l) => l.trim() === `uses: octomation/install-action@${commit} # ${tag}`), uses.join('\n'))
        assert.ok(!first.notes.some((n) => n.includes('not its commit')))
        assert.equal(connect({ catalog: CATALOG, repo: dir, pinRemote: remote }).changed, false, 'a second run')
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  } finally {
    rmSync(light.dir, { recursive: true, force: true })
  }
})

test('connect without the network or the tag pins the tag and says so; a run that reads the tag pins the commit, and the next one changes nothing', () => {
  const tag = `v${version()}`
  const none = tagsRepo({ tag: null })
  try {
    for (const remote of [join(none.dir, 'no-such-repository'), none.dir]) {
      const dir = project()
      try {
        const first = connect({ catalog: CATALOG, repo: dir, pinRemote: remote })
        const hub = wf(dir, 'cd.hub.yml')
        assert.ok(readFileSync(join(dir, 'AGENTS.md'), 'utf8').includes(`\`npx -y github:octomation/install-action#${tag} preview --path . --dist dist\``))
        assert.equal(hub.match(/^\s+uses: octomation\/install-action@\S+ # pin: sha after release$/gm).length, 2)
        assert.ok(hub.match(/^\s+uses: octomation\/install-action\S*.*$/gm).every((l) => l.trim() === `uses: octomation/install-action@${tag} # pin: sha after release`))
        const note = first.notes.find((n) => n.includes('not its commit'))
        assert.ok(note && note.includes(remote === none.dir ? `no tag ${tag}` : 'git ls-remote'), first.notes.join('\n'))
        assert.equal(connect({ catalog: CATALOG, repo: dir, pinRemote: remote }).changed, false, 'the same fallback twice changes nothing')
        const online = connect({ catalog: CATALOG, repo: dir, pinRemote: TAGS.dir })
        assert.ok(online.changed)
        assert.ok(online.notes.some((n) => n.startsWith(".github/workflows/cd.hub.yml: the area hub:publish:install: replaced")), online.notes.join("\n"))
        assert.ok([wf(dir, 'cd.hub.yml'), wf(dir, 'ci.yml')].join('').match(/^\s+uses: octomation\/install-action\S*.*$/gm).every((l) => l.trim() === `uses: ${PIN}`))
        assert.equal(connect({ catalog: CATALOG, repo: dir, pinRemote: TAGS.dir }).changed, false)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  } finally {
    rmSync(none.dir, { recursive: true, force: true })
  }
})

test('the areas of one commit are the same bytes whichever run wrote them: two projects, one SHA, one area', () => {
  const a = project()
  const b = project()
  try {
    connect({ catalog: CATALOG, repo: a })
    connect({ catalog: CATALOG, repo: b, pinRemote: TAGS.dir })
    const area = (t) => t.match(/^ *# hub:publish:install v1\n[\s\S]*?^ *# \/hub:publish:install\n/m)[0]
    assert.equal(area(wf(a, 'cd.hub.yml')), area(wf(b, 'cd.hub.yml')))
  } finally {
    rmSync(a, { recursive: true, force: true })
    rmSync(b, { recursive: true, force: true })
  }
})

test('connect: no release workflow is refused with what to add, nothing written; no CI gives ci.hub.yml verbatim; --dry-run writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skill-'))
  try {
    writeFileSync(join(dir, 'AGENTS.md'), RELEASING)
    for (const dryRun of [true, false]) {
      const r = connect({ catalog: CATALOG, repo: dir, dryRun })
      assert.equal(r.refused, true)
      assert.match(r.notes.at(-1), /^no release workflow: .*goreleaser\/goreleaser-action.*run connect again.*nothing written$/)
      assert.equal(existsSync(join(dir, '.github')), false)
      assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), RELEASING)
    }
    // a workflow named cd.yml that no push of tags starts is no release workflow either
    mkdirSync(join(dir, '.github/workflows'), { recursive: true })
    const manual = 'name: CD\non:\n  workflow_dispatch:\njobs:\n  build:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: true\n'
    writeFileSync(join(dir, '.github/workflows/cd.yml'), manual)
    assert.equal(connect({ catalog: CATALOG, repo: dir }).refused, true)
    assert.equal(wf(dir, 'cd.yml'), manual)
    assert.equal(existsSync(join(dir, '.github/workflows/cd.hub.yml')), false)

    // with a release workflow and no CI: ci.hub.yml
    const p = project()
    try {
      rmSync(join(p, '.github/workflows/ci.yml'))
      assert.equal(connect({ catalog: CATALOG, repo: p, dryRun: true }).refused, undefined)
      assert.equal(existsSync(join(p, '.github/workflows/ci.hub.yml')), false)
      connect({ catalog: CATALOG, repo: p })
      const ci = wf(p, 'ci.hub.yml')
      assert.equal(ci.replace(/^ *# hub:check:install v1\n[\s\S]*?^ *# \/hub:check:install\n/m, ''), template('ci.hub.yml'))
      assert.equal(connect({ catalog: CATALOG, repo: p }).changed, false)
    } finally {
      rmSync(p, { recursive: true, force: true })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('connect: the areas keep the order of the channels, an older area is replaced, a newer one kept, an unclosed one refused', () => {
  const dir = project()
  try {
    connect({ catalog: CATALOG, repo: dir })
    const brew = '      # hub:link:brew v1\n      - name: Link brew\n        run: true\n      # /hub:link:brew\n'
    const vanity = '      # hub:link:vanity v1\n      - name: Link vanity\n        run: true\n      # /hub:link:vanity\n'
    let hub = wf(dir, 'cd.hub.yml').replace('      # hub:links begin\n', `      # hub:links begin\n${brew}`).replace('      # hub:links end\n', `${vanity}      # hub:links end\n`)
    writeFileSync(join(dir, '.github/workflows/cd.hub.yml'), hub)
    assert.equal(connect({ catalog: CATALOG, repo: dir }).changed, false)
    // the install area removed: it comes back between brew and vanity
    hub = hub.replace(/      # hub:link:install v1\n[\s\S]*?      # \/hub:link:install\n/, '')
    writeFileSync(join(dir, '.github/workflows/cd.hub.yml'), hub)
    connect({ catalog: CATALOG, repo: dir })
    assert.match(wf(dir, 'cd.hub.yml'), /# \/hub:link:brew\n      # hub:link:install v1\n[\s\S]*# \/hub:link:install\n      # hub:link:vanity v1\n/)
    // edited by hand: replaced with a diff
    writeFileSync(join(dir, '.github/workflows/cd.hub.yml'), wf(dir, 'cd.hub.yml').replace('      - name: Link install\n', '      - name: Link it\n'))
    const r = connect({ catalog: CATALOG, repo: dir })
    assert.ok(r.notes.some((n) => n.includes('hub:link:install: replaced') && n.includes('-       - name: Link it')))
    // newer: kept
    writeFileSync(join(dir, '.github/workflows/cd.hub.yml'), wf(dir, 'cd.hub.yml').replace('# hub:link:install v1', '# hub:link:install v2').replace('      - name: Link install\n', '      - name: Link v2\n'))
    const kept = wf(dir, 'cd.hub.yml')
    assert.ok(connect({ catalog: CATALOG, repo: dir }).notes.some((n) => n.includes('v2, newer than')))
    assert.equal(wf(dir, 'cd.hub.yml'), kept)
    // unclosed: nothing written anywhere
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
    writeFileSync(join(dir, '.github/workflows/cd.hub.yml'), kept.replace('      # /hub:link:install\n', ''))
    writeFileSync(join(dir, 'AGENTS.md'), agents.replace('<!-- hub:install v1 -->', '<!-- hub:install v0 -->'))
    const refused = connect({ catalog: CATALOG, repo: dir })
    assert.equal(refused.refused, true)
    assert.match(refused.notes.at(-1), /an area opens inside the area of install; nothing written/)
    assert.ok(readFileSync(join(dir, 'AGENTS.md'), 'utf8').includes('<!-- hub:install v0 -->'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('connect: the job goes at the end of jobs with one empty line before it, one before a following top-level key, and one newline at the end', async () => {
  const { appendJob } = await import('../skills/install-action/scripts/workflows.mjs')
  const job = '\n  hub:\n    x: 1\n'
  assert.equal(appendJob('on: push\njobs:\n  a:\n    b: 1\n\n\n', job), 'on: push\njobs:\n  a:\n    b: 1\n\n  hub:\n    x: 1\n')
  assert.equal(appendJob('on: push\njobs:\n  a:\n    b: 1', job), 'on: push\njobs:\n  a:\n    b: 1\n\n  hub:\n    x: 1\n')
  assert.equal(appendJob('jobs:\n  a:\n    b: 1\nenv:\n  X: 1\n', job), 'jobs:\n  a:\n    b: 1\n\n  hub:\n    x: 1\n\nenv:\n  X: 1\n')
  assert.equal(appendJob('jobs:\n  a:\n    b: 1\n\n\nenv:\n  X: 1\n', job), 'jobs:\n  a:\n    b: 1\n\n  hub:\n    x: 1\n\nenv:\n  X: 1\n')
})

test('connect: a second install hub is a second channel, with its own areas, link file and job; the inputs of each are its own', () => {
  const dir = project()
  try {
    connect({ catalog: CATALOG, repo: dir, inputs: { since: 'v0.6.2' } })
    const r = connect({ catalog: 'acme/install', channel: 'install-acme', repo: dir })
    assert.ok(r.changed, r.notes.join('\n'))
    const hub = wf(dir, 'cd.hub.yml')
    assert.match(hub, /      # \/hub:link:install\n      # hub:link:install-acme v1\n      - name: Link install-acme\n/)
    assert.match(hub, /          link-file: \.hub-links\/install-acme\.json\n          catalog-repository: acme\/install\n      # \/hub:link:install-acme\n/)
    assert.match(hub, /  # \/hub:publish:install\n  # hub:publish:install-acme v1\n  install-acme:\n    name: Install-acme\n/)
    assert.match(hub, /          owner: acme\n          repositories: install\n/)
    // the first channel keeps its hub and its inputs
    assert.match(hub, /          link-file: \.hub-links\/install\.json\n          catalog-repository: example\/install\n          since: v0\.6\.2\n/)
    assert.match(wf(dir, 'ci.yml'), /      # \/hub:check:install\n      # hub:check:install-acme v1\n      - name: Check install-acme\n/)
    assert.equal(connect({ catalog: 'acme/install', channel: 'install-acme', repo: dir }).changed, false)
    assert.throws(() => connect({ repo: dir }), /catalog: OWNER\/NAME of the hub/)
    assert.throws(() => connect({ catalog: CATALOG, channel: 'Install', repo: dir }), /channel "Install"/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('connect: the step Merge the links of the earlier skeleton becomes the array; none, or two, is refused with the line', () => {
  const dir = project()
  try {
    connect({ catalog: CATALOG, repo: dir })
    const skeleton = wf(dir, 'cd.hub.yml')
    const merge = /^ *- name: Merge the links\n(?: {8,}.*\n)+/m.exec(skeleton)[0]
    const old = [
      '      - id: merge',
      '        name: Merge the links',
      '        run: |',
      '          mkdir -p .hub-links',
      `          links=$(jq -cn 'reduce inputs as $l ({}; . + {(input_filename | split("/")[-1] | rtrimstr(".json")): $l})' .hub-links/*.json 2>/dev/null || echo '{}')`,
      '          echo "links=$links" >> "$GITHUB_OUTPUT"',
      '',
    ].join('\n')
    writeFileSync(join(dir, '.github/workflows/cd.hub.yml'), skeleton.replace(merge, old))
    const r = connect({ catalog: CATALOG, repo: dir })
    assert.ok(r.notes.some((n) => /the step Merge the links \(line \d+\): replaced with the array of the skeleton\n- {7}- id: merge/.test(n)), r.notes.join('\n'))
    assert.equal(wf(dir, 'cd.hub.yml'), skeleton)
    assert.equal(connect({ catalog: CATALOG, repo: dir }).changed, false)
    // no step, or two: nothing written
    for (const broken of [skeleton.replace(merge, ''), skeleton.replace(merge, merge + merge)]) {
      writeFileSync(join(dir, '.github/workflows/cd.hub.yml'), broken)
      const refused = connect({ catalog: CATALOG, repo: dir })
      assert.equal(refused.refused, true)
      assert.match(refused.notes.at(-1), /cd\.hub\.yml: (no step Merge the links|line \d+: a second step Merge the links)/)
      assert.equal(wf(dir, 'cd.hub.yml'), broken)
    }
    for (const c of ['tag', 'links', 'hub', 'hub-check', 'brew', 'changelog']) assert.throws(() => connect({ catalog: CATALOG, channel: c, repo: dir }), /the name of a job of the workflows or of the channel of another hub type/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('connect: an old install-action step outside the areas is named, not removed; two release jobs leave cd.yml to the user', () => {
  const dir = project()
  try {
    const old = wf(dir, 'cd.yml') + '  install:\n    runs-on: ubuntu-24.04\n    steps:\n      - uses: octomation/install-action@v0.3.0\n        with: { command: publish, dist: dist }\n'
    writeFileSync(join(dir, '.github/workflows/cd.yml'), old.replace('jobs:\n', 'jobs:\n  docs:\n    steps:\n      - run: gh release create x\n'))
    const r = connect({ catalog: CATALOG, repo: dir })
    assert.ok(r.notes.some((n) => n.includes('cd.yml: uses octomation/install-action outside the hub: areas')))
    assert.ok(r.notes.some((n) => n.includes('is not one') && n.includes('job docs') && n.includes('job release')))
    assert.ok(!wf(dir, 'cd.yml').includes('  hub:'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a Russian section about the release is found; a heading with a tab is not a section', () => {
  const ru = '# Гайд\n\n## Как выпустить релиз\n\nПоставить тег.\n'
  assert.ok(run(ru).text.includes('## Как выпустить релиз\n\n<!-- hub:presentation v1 -->'))
  const tab = '##\tReleasing\n\nTag.\n'
  assert.ok(run(tab).text.includes('## Before a release'))
})

test('the final newline stays as it was', () => {
  const without = '# Guide\n\n## Releasing\n\nTag.'
  const { text } = run(without)
  assert.ok(!text.endsWith('\n'))
  assert.equal(run(text).text, text)
  assert.ok(run(without + '\n').text.endsWith('Tag.\n'))
})

test('trailing blank lines stay as they were', () => {
  const once = run(RELEASING).text
  const padded = once + '\n\n'
  assert.equal(run(padded).text, padded)
  assert.ok(run(RELEASING + '\n\n').text.endsWith('Text.\n\n\n'))
})

test('a block of our version and text keeps its heading level', () => {
  const placed = run(RELEASING).text.replace('\n### How the hubs present this project\n', '\n#### How the hubs present this project\n')
  const r = run(placed)
  assert.equal(r.text, placed)
  assert.deepEqual(r.notes, [])
})

test('a file the blocks cannot go into is left as it is, with the reason and the line', () => {
  const cases = [
    ['## Releasing\n\n<!-- hub:presentation v1 -->\nhalf a block\n', 'line 3', '<!-- /hub:presentation -->'],
    ['# Guide\r\n\r\n## Releasing\r\n', 'line 1', 'carriage return'],
    ['# Guide\n\nText.\n\n```sh\nmake\n', 'line 5', 'never closed'],
    ['## Releasing\n\nText.\n<!-- /hub:install -->\n', 'line 4', 'without its pair'],
    ['## Releasing\n\n<!-- hub:presentation v1 -->\nText.\n<!-- /hub:install -->\n<!-- /hub:presentation -->\n', 'line 5', 'without its pair'],
    ['## Releasing\n\n<!-- hub:presentation v1 -->\n<!-- hub:install v1 -->\n<!-- /hub:presentation -->\n', 'line 4', 'without its pair'],
    ['## Releasing\n\n<!-- hub:brew v2 -->\n```sh\nbrew install x\n<!-- /hub:brew -->\n', 'line 4', 'never closed'],
    ['## Releasing\n<!-- hub:brew v2 -->\n```example```\n<!-- /hub:install -->\n```md\ntext\n```\n<!-- /hub:brew -->\n', 'line 4', 'without its pair'],
  ]
  const once = run(RELEASING).text
  const twice = once.replace('\n## Other', '\n' + blockOf(once, 'install') + '\n\n## Other')
  cases.push([twice, 'line ' + (twice.split('\n').lastIndexOf('<!-- hub:install v1 -->') + 1), 'a second time'])
  for (const [md, line, why] of cases) {
    const { text, notes } = run(md)
    assert.equal(text, md)
    assert.equal(notes.length, 1)
    assert.ok(notes[0].includes(line) && notes[0].includes(why) && notes[0].includes('nothing changed'), notes[0])
  }
  // a marker inside a code fence is text, not a block
  const fenced = '## Releasing\n\n```md\n<!-- /hub:install -->\n```\n'
  assert.ok(run(fenced).text.includes('<!-- hub:install v1 -->'))
})

test('no section about a release: the file\'s trailing empty lines stay before the new heading', () => {
  const three = '# Guide\n\nText.\n\n\n\n'
  const { text } = run(three)
  assert.ok(text.startsWith('# Guide\n\nText.\n\n\n\n## Before a release\n\n<!-- hub:presentation v1 -->\n'))
  assert.ok(text.endsWith('<!-- /hub:install -->\n'))
  assert.equal(run(text).text, text)
  // no empty line at the end: one is added; no final newline stays none
  assert.ok(run('# Guide\n\nText.\n').text.startsWith('# Guide\n\nText.\n\n## Before a release\n'))
  const bare = run('# Guide\n\nText.').text
  assert.ok(bare.startsWith('# Guide\n\nText.\n\n## Before a release\n') && bare.endsWith('<!-- /hub:install -->'))
})

test('a marker in closed code inside another block is text, not a refusal', () => {
  const source = '## Releasing\n\n<!-- hub:brew v1 -->\nExample:\n\n```md\n<!-- /hub:install -->\n<!-- hub:install v9 -->\n```\n<!-- /hub:brew -->\n'
  const r = run(source)
  assert.notEqual(r.refused, true, r.notes.join('; '))
  assert.ok(r.text.includes('<!-- hub:brew v1 -->\nExample:'))
  assert.equal(run(r.text).text, r.text)
})

test('inline code of three backticks outside blocks hides no section', () => {
  const source = '# Guide\n\n```example```\n\n## Releasing\n\nTag.\n'
  const r = run(source)
  assert.notEqual(r.refused, true, r.notes.join('; '))
  assert.ok(!r.text.includes('## Before a release'), 'the section after inline code is found')
  assert.ok(r.text.indexOf('<!-- hub:presentation') > r.text.indexOf('## Releasing'))
})

test('inline code of three backticks is not a fence', () => {
  const source = '## Releasing\n\n<!-- hub:brew v1 -->\n```example```\n<!-- /hub:brew -->\n'
  const r = run(source)
  assert.notEqual(r.refused, true, r.notes.join('; '))
  assert.equal(run(r.text).text, r.text)
})

test('connect refuses an argument it does not know and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skill-'))
  const cli = new URL('../skills/install-action/scripts/connect.mjs', import.meta.url).pathname
  try {
    mkdirSync(join(dir, '.git'))
    writeFileSync(join(dir, 'AGENTS.md'), '## Releasing\n')
    const hub = ['--catalog', CATALOG]
    for (const args of [['--repo=.', ...hub], ['--repo'], ['--repo', '', ...hub], ['--repo', dir, '--force', ...hub], ['--repo', dir, '--catalog', 'octolab'], ['--repo', join(dir, 'missing'), ...hub], ['--repo', dir], ['--repo', dir, ...hub, '--catalog-url', 'https://install.example.org'], ['--repo', dir, ...hub, '--channel', 'Install']]) {
      const r = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' })
      assert.equal(r.status, 2, args.join(' '))
      assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), '## Releasing\n')
      assert.equal(existsSync(join(dir, '.github')), false)
    }
    const empty = mkdtempSync(join(tmpdir(), 'skill-'))
    assert.equal(spawnSync(process.execPath, [cli, '--repo', empty, ...hub], { encoding: 'utf8' }).status, 2, 'not a repository')
    assert.equal(existsSync(join(empty, 'AGENTS.md')), false)
    rmSync(empty, { recursive: true, force: true })
    const help = spawnSync(process.execPath, [cli, '--help'], { cwd: dir, encoding: 'utf8' })
    assert.equal(help.status, 0)
    assert.match(help.stdout, /usage/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a file the blocks cannot go into, through connect: nothing is written, the workflow neither, and the run fails', () => {
  for (const inside of [
    '## Releasing\n\n<!-- hub:presentation v1 -->\nText.\n<!-- /hub:install -->\n<!-- /hub:presentation -->\n',
    '## Releasing\n\n<!-- hub:brew v2 -->\n```sh\nbrew install x\n<!-- /hub:brew -->\n',
  ]) {
    const d = mkdtempSync(join(tmpdir(), 'skill-'))
    try {
      writeFileSync(join(d, 'AGENTS.md'), inside)
      assert.equal(connect({ catalog: CATALOG, repo: d }).refused, true)
      assert.equal(readFileSync(join(d, 'AGENTS.md'), 'utf8'), inside)
      assert.equal(existsSync(join(d, '.github')), false)
    } finally {
      rmSync(d, { recursive: true, force: true })
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'skill-'))
  try {
    const broken = '## Releasing\r\n'
    writeFileSync(join(dir, 'AGENTS.md'), broken)
    const r = connect({ catalog: CATALOG, repo: dir })
    assert.equal(r.refused, true)
    assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), broken)
    assert.equal(existsSync(join(dir, '.github')), false)
    mkdirSync(join(dir, '.git'), { recursive: true })
    const cli = spawnSync(process.execPath, [new URL('../skills/install-action/scripts/connect.mjs', import.meta.url).pathname, '--repo', dir, '--catalog', CATALOG], { encoding: 'utf8' })
    assert.equal(cli.status, 1)
    assert.match(cli.stderr, /carriage return/)
    assert.equal(existsSync(join(dir, '.github')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
