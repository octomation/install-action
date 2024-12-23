'use client'

// The illustrations of the landing page (content/index.mdx). They show sample
// runs: the commit hashes and the tool of the platform demo are made up; the
// release of octomation/maintainer is tests/fixtures/maintainer, and the
// decisions, messages, header lines and platform rules are the action's own
// (scripts/publish.mjs, scripts/config.mjs, scripts/gate.mjs,
// scripts/record.mjs, scripts/installer.mjs and scripts/installer.sh).
import { useState } from 'react'

/* ——— A command with a copy button ——— */

export function Command({ children, label, prompt = '$' }) {
  const [state, setState] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(children); setState('Copied') }
    catch { setState('Select and copy') }
    setTimeout(() => setState(''), 2000)
  }
  return (
    <div className="ia-command">
      <code tabIndex={0}>{prompt && <span aria-hidden="true">{prompt} </span>}{children}</code>
      <button type="button" onClick={copy}>{state || 'Copy'}<span className="demo-sr-only"> {label}</span></button>
      <span className="demo-sr-only" role="status">{state}</span>
    </div>
  )
}

/* ——— The hero: one release, from the tag to curl | sh ——— */

// In the order the action checks them (scripts/publish.mjs).
const CHECKS = [
  ['v0.6.1', 'a published release, not a prerelease'],
  ['.goreleaser.yml', '4 archives, checksums.txt, sha256, at v0.6.1'],
  ['assets', 'every archive it downloads is in the release'],
  ['checksums.txt', 'each archive has the sum the release gives'],
  ['index.json', 'the record passes schema/core.cue and install.cue'],
  ['PUB_INSTALL', 'octolab/install admits maintainer for this repository'],
  ['catalog/maintainer', 'no installer yet: since v0.6.1'],
  ['check', 'the pair passes install-action check'],
]

// Every element of the stage enters at its own beat (--d), in CSS: the page
// works without script, and reduced motion shows the finished run at once.
// Replay mounts the stage again, which restarts the animations.
export function ReleaseStage() {
  const [run, setRun] = useState(0)
  return (
    <figure className="ia-stage" aria-label="A sample release: GoReleaser publishes it, the action checks it and writes the installer to the catalog, and curl installs it">
      <div className="ia-stage-grid" key={run}>
        <section className="ia-pane">
          <header><span className="ia-dots" aria-hidden="true"><i /><i /><i /></span><span>octomation/maintainer</span></header>
          <div className="ia-term">
            <p className="ia-beat" style={{ '--d': 0 }}><b>$</b> git push origin v0.6.1</p>
            <p className="ia-beat ia-term-out" style={{ '--d': 0.6 }}>* [new tag] v0.6.1 → v0.6.1</p>
          </div>
          <div className="ia-job is-done ia-beat" style={{ '--d': 1.2 }}>
            <span className="ia-job-dot" aria-hidden="true" />
            <span><b>cd</b> · Releasing</span>
            <small>goreleaser release: 4 archives, checksums.txt</small>
          </div>
          <div className="ia-job ia-beat" style={{ '--d': 2 }}>
            <span className="ia-job-dot" aria-hidden="true" />
            <span><b>Hubs</b> · Install</span>
            <small>uses: octomation/install-action@v0.3.3</small>
          </div>
        </section>

        <section className="ia-pane is-action">
          <header><span className="ia-glyph" aria-hidden="true">📦</span><span>install-action · publish</span></header>
          <ol className="ia-checks">
            {CHECKS.map(([key, text], i) => (
              <li key={key} className="ia-beat" style={{ '--d': 2.8 + i * 0.6 }}>
                <span className="ia-tick" aria-hidden="true">✓</span>
                <code>{key}</code><span>{text}</span>
              </li>
            ))}
          </ol>
          <p className="ia-decision ia-beat" style={{ '--d': 7.8 }}>decision: <b>publish</b></p>
        </section>

        <section className="ia-pane">
          <header><span className="ia-dots" aria-hidden="true"><i /><i /><i /></span><span>octolab/install · main</span></header>
          <div className="ia-commit ia-beat" style={{ '--d': 8.5 }}>
            <p><b>chore(maintainer): install v0.6.1</b><span className="ia-verified">Verified</span></p>
            <small>octolab-releaser[bot] committed · 3b8e0c4</small>
          </div>
          <div className="ia-diff ia-beat" style={{ '--d': 9.1 }}>
            <p className="ia-diff-file">catalog/maintainer/index.json</p>
            <p className="is-add">+  "repository_id": 325270885,</p>
            <p className="is-add">+  "since": "v0.6.1",</p>
            <p className="ia-diff-file">catalog/maintainer/install.sh</p>
            <p className="is-add">+# source: octomation/maintainer</p>
            <p className="is-add">+# version: v0.6.1</p>
            <p className="is-add">+# generator: octomation/install-action@v0.3.3</p>
            <p className="ia-diff-file">history/maintainer/v0.6.1.json</p>
            <p className="is-add">+  "installer": "catalog/maintainer/install.sh"</p>
          </div>
          <p className="ia-tag ia-beat" style={{ '--d': 9.8 }}><span aria-hidden="true">⌁</span> install.octolab.org/maintainer</p>
        </section>
      </div>

      <div className="ia-goget">
        <p className="ia-beat" key={`get-${run}`} style={{ '--d': 10.6 }}><b>$</b> curl -sSf https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin</p>
        <p className="ia-beat ia-term-out" key={`added-${run}`} style={{ '--d': 11.2 }}>maintainer: installed /usr/local/bin/maintainer</p>
        <button type="button" className="ia-replay" onClick={() => setRun(run + 1)}>Run it again <span aria-hidden="true">↻</span></button>
      </div>
      <figcaption>A sample run of octomation/maintainer v0.6.1: the commit hash is made up; the checks, the commit, the record and the installer’s header are what the action writes.</figcaption>
    </figure>
  )
}

/* ——— The job, shortened ——— */

const k = (s) => <span className="k">{s}</span>
const s = (x) => <span className="s">{x}</span>

export function JobFigure() {
  return (
    <figure className="ia-tile" aria-label="The install job of cd.hub.yml, shortened">
      <pre className="ia-yaml" tabIndex={0}>
        {k('install')}:{'\n'}
        {'  '}{k('name')}: Install{'\n'}
        {'  '}{k('needs')}: [ tag, links ]{'\n'}
        {'  '}{k('runs-on')}: ubuntu-24.04{'\n'}
        {'  '}{k('steps')}:{'\n'}
        {'    '}- {k('id')}: hub{'\n'}
        {'      '}{k('uses')}: {s('actions/create-github-app-token@f418cff… # v3.4.0')}{'\n'}
        {'      '}{k('with')}: <span className="c"># the Releaser App, for octolab/install</span>{'\n'}
        {'        '}{k('owner')}: octolab{'\n'}
        {'        '}{k('repositories')}: install{'\n'}
        {'        '}<span className="c"># no permission-*: Contents write, Variables read</span>{'\n'}
        <span className="hl">{'    '}- {k('uses')}: {s('octomation/install-action@v0.3.3')}</span>{'\n'}
        <span className="hl">{'      '}{k('with')}:</span>{'\n'}
        <span className="hl">{'        '}{k('tag')}: {'${{ needs.tag.outputs.tag }}'}</span>{'\n'}
        <span className="hl">{'        '}{k('links')}: {'${{ needs.links.outputs.links }}'}</span>{'\n'}
        <span className="hl">{'        '}{k('token')}: {'${{ steps.hub.outputs.token }}'}</span>{'\n'}
        <span className="hl">{'        '}{k('catalog-repository')}: octolab/install</span>{'\n'}
        <span className="hl">{'        '}{k('catalog-url')}: https://install.octolab.org</span>
      </pre>
    </figure>
  )
}

/* ——— The decision: what the catalog holds decides what a run does ——— */

const REPO = 'octomation/maintainer'
const PLATFORMS = 'darwin/amd64 darwin/arm64 linux/amd64 linux/arm64'
const CASES = [
  {
    id: 'new', label: 'No installer yet', state: 'The catalog has no catalog/maintainer/.',
    decision: 'publish', changed: true, tone: 'ok',
    result: 'Writes catalog/maintainer/index.json, install.sh and history/maintainer/v0.6.1.json in one commit signed by the App, chore(maintainer): install v0.6.1. The installer installs from v0.6.1 on.',
  },
  {
    id: 'older', label: 'An older release', state: 'catalog/maintainer holds the installer of v0.6.0, of the same layout.',
    decision: 'publish', changed: true, tone: 'ok',
    result: 'Writes the pair of v0.6.1 over it and keeps its since: no release lies between, and the layout is the same.',
  },
  {
    id: 'same', label: 'The same bytes', state: 'catalog/maintainer holds exactly the pair this run renders.',
    decision: 'unchanged', changed: false, tone: 'ok',
    log: 'catalog/maintainer already holds this installer and its record, and history/maintainer its version',
    result: 'Nothing to write. Rerunning a finished job is safe: the same release and action give the same bytes.',
  },
  {
    id: 'generator', label: 'An older action', state: 'catalog/maintainer holds the pair of v0.6.1, written by an earlier install-action.',
    decision: 'publish', changed: true, tone: 'ok',
    result: 'Rewrites it: the # generator: line, the publisher of the record, and whatever the new version changed.',
  },
  {
    id: 'newer-action', label: 'A newer action', state: 'catalog/maintainer holds the pair of v0.6.1, written by install-action v0.5.0; this run pins v0.3.3.',
    decision: 'unchanged', changed: false, tone: 'note',
    log: '::notice::catalog/maintainer holds the installer of v0.6.1 by octomation/install-action@v0.5.0, newer than octomation/install-action@v0.3.3; nothing to do',
    result: 'A notice and a green run: a rerun with an older pin never takes the newer installer back.',
  },
  {
    id: 'history', label: 'A newer release', state: 'catalog/maintainer holds the pair of v0.7.0.',
    decision: 'history', changed: true, tone: 'note',
    log: `::notice::octolab/install installs ${REPO} v0.7.0; v0.6.1 is older: this run writes its version into history/maintainer/, the record stays`,
    result: 'Writes history/maintainer/v0.6.1.json alone, chore(maintainer): list v0.6.1: a patch of an older line never takes the name from the newest release.',
  },
  {
    id: 'stray', label: 'A stray file', state: 'catalog/maintainer holds index.json, install.sh and notes.txt.',
    decision: 'publish', changed: true, tone: 'note',
    log: '::warning::catalog/maintainer is not a whole pair: catalog/maintainer/notes.txt: a file the contract does not name; the directory holds index.json and install.sh, and icon.svg when the record names it. This run writes it again',
    result: 'Writes the pair and deletes notes.txt in the same commit: the directory holds only the files the contract names.',
  },
  {
    id: 'other', label: 'Another repository', state: 'catalog/maintainer holds the record of acme/maintainer; PUB_INSTALL admits maintainer for octomation/maintainer.',
    decision: 'publish', changed: true, tone: 'note',
    log: `::notice::catalog/maintainer holds the installer of acme/maintainer (repository 1001); octolab/install admits maintainer for ${REPO} now, so this run replaces it`,
    result: 'The gate owns the name: the pair of the admitted repository replaces the other one, and its range starts at v0.6.1.',
  },
  {
    id: 'gate', label: 'Not admitted', state: 'PUB_INSTALL, the organization variable shared with octolab/install, has no maintainer.',
    decision: 'failure', tone: 'fail',
    log: `::error::octolab/install does not admit maintainer from ${REPO}. The owner of octolab admits it: id="$(gh api repos/${REPO} -q .id)" && v="$(gh variable get PUB_INSTALL --org octolab)" && … && gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL -f value="$v" && … Then run the job again.`,
    result: 'The job fails before anything is written. An owner of octolab runs the command of the message once, then the job is rerun.',
  },
  {
    id: 'pre', label: 'A prerelease', state: 'The tag is v0.7.0-rc.1.',
    decision: 'skip', changed: false, tone: 'note', tag: 'v0.7.0-rc.1', platforms: '',
    log: '::notice::v0.7.0-rc.1 is a prerelease: the installer installs stable releases only, nothing to publish',
    result: 'A notice and a green run, before anything is read.',
  },
]

export function DecisionDemo() {
  const [id, setId] = useState('new')
  const c = CASES.find(x => x.id === id)
  const platforms = c.platforms ?? PLATFORMS
  return (
    <div className="ia-decide">
      <div className="ia-decide-cases" role="group" aria-label="What the catalog holds">
        {CASES.map(x => (
          <button key={x.id} type="button" aria-pressed={x.id === id} onClick={() => setId(x.id)} className={`is-${x.tone}`}>
            <i aria-hidden="true" />{x.label}
          </button>
        ))}
      </div>
      <div className="ia-decide-run" aria-live="polite">
        <p className="ia-decide-state">{c.state}</p>
        {c.decision === 'failure' ? (
          <div className="ia-annotation is-fail"><b>✕ Publishing the installer</b><code>{c.log}</code></div>
        ) : (
          <>
            {c.log && <div className={`ia-annotation is-${c.log.startsWith('::notice') ? 'note' : 'log'}`}><code>{c.log}</code></div>}
            <div className="ia-summary">
              <p className="ia-summary-head">octolab/install</p>
              <div className="ia-summary-table" role="table" aria-label="Step summary">
                <div role="row"><span role="columnheader">Installer</span><span role="columnheader">Release</span><span role="columnheader">Decision</span><span role="columnheader">Platforms</span></div>
                <div role="row"><span role="cell"><code>catalog/maintainer/install.sh</code></span><span role="cell">{c.tag || 'v0.6.1'}</span><span role="cell"><b className={`ia-chip is-${c.tone}`}>{c.decision}</b></span><span role="cell">{platforms || '—'}</span></div>
              </div>
              <p className="ia-outputs"><code>decision={c.decision}</code> <code>changed={String(c.changed)}</code></p>
            </div>
          </>
        )}
        <p className="ia-decide-result">{c.result}</p>
      </div>
    </div>
  )
}

/* ——— The platform: what uname says, and which build the installer takes ——— */

// A made-up release with GoReleaser's defaults for arm (armv6) and a
// universal binary for macOS; the rules are scripts/installer.sh's.
const TOOL_PLATFORMS = ['darwin/all', 'linux/amd64', 'linux/arm64', 'linux/armv6', 'windows/amd64']
const MACHINES = [
  { id: 'linux-amd64', label: 'Linux x86_64', s: 'Linux', m: 'x86_64', os: 'linux', arch: 'amd64' },
  { id: 'linux-arm64', label: 'Linux aarch64', s: 'Linux', m: 'aarch64', os: 'linux', arch: 'arm64' },
  { id: 'linux-armv7', label: 'Raspberry Pi, armv7l', s: 'Linux', m: 'armv7l', os: 'linux', arch: 'armv7' },
  { id: 'darwin-arm64', label: 'Mac, Apple silicon', s: 'Darwin', m: 'arm64', os: 'darwin', arch: 'arm64' },
  { id: 'windows', label: 'Git Bash on Windows', s: 'MINGW64_NT-10.0', m: 'x86_64', os: 'windows', arch: 'amd64' },
  { id: 'freebsd', label: 'FreeBSD amd64', s: 'FreeBSD', m: 'amd64', os: 'freebsd', arch: 'amd64' },
]

function candidates(os, arch) {
  const out = []
  for (const p of [`${os}/${arch}`, `${os}/all`]) {
    if (p.endsWith('/armv7')) out.push(p, `${os}/armv6`, `${os}/armv5`)
    else if (p.endsWith('/armv6')) out.push(p, `${os}/armv5`)
    else out.push(p)
  }
  return out
}

export function PlatformDemo() {
  const [id, setId] = useState('linux-armv7')
  const m = MACHINES.find(x => x.id === id)
  const list = candidates(m.os, m.arch)
  const found = list.find(p => TOOL_PLATFORMS.includes(p))
  const tried = found ? list.slice(0, list.indexOf(found) + 1) : list
  return (
    <div className="ia-platform">
      <div className="ia-decide-cases" role="group" aria-label="The machine that runs the installer">
        {MACHINES.map(x => (
          <button key={x.id} type="button" aria-pressed={x.id === id} onClick={() => setId(x.id)} className={x.id === 'freebsd' ? 'is-fail' : 'is-ok'}>
            <i aria-hidden="true" />{x.label}
          </button>
        ))}
      </div>
      <div className="ia-decide-run" aria-live="polite">
        <p className="ia-decide-state"><code>uname -s</code> {m.s} · <code>uname -m</code> {m.m} → <b>{m.os}/{m.arch}</b></p>
        <ol className="ia-candidates" aria-label="The platforms the installer looks for, in order">
          {tried.map(p => (
            <li key={p} className={p === found ? 'is-on' : 'is-off'}>
              <span aria-hidden="true">{p === found ? '✓' : '✕'}</span>
              <span className="demo-sr-only">{p === found ? 'found: ' : 'not in the release: '}</span>
              <code>{p}</code>
            </li>
          ))}
        </ol>
        {found ? (
          <p className="ia-platform-out">tool: found v1.2.0 for {found}</p>
        ) : (
          <p className="ia-platform-out is-fail">tool: error: {m.os}/{m.arch} is not supported by acme/tool v1.2.0; supported: {TOOL_PLATFORMS.join(' ')}</p>
        )}
        <p className="ia-platform-release">The release: {TOOL_PLATFORMS.map(p => <code key={p}>{p}</code>)}</p>
      </div>
    </div>
  )
}

/* ——— The header of an installer, with the role of each line ——— */

const HEADER = [
  ['shebang', '#!/bin/sh', 'POSIX sh: dash, bash, busybox and macOS run it the same.'],
  ['what', '# Installs maintainer from the GitHub releases of octomation/maintainer.', 'The binaries it installs and where they come from.'],
  ['usage', '#   curl -sSf URL | sh -s -- [-b bindir] [-d] [-x] [tag]', 'How to run it, from whatever URL the catalog serves it at: it names no address.'],
  ['source', '# source: octomation/maintainer', 'The repository whose releases it installs.'],
  ['version', '# version: v0.6.1', 'The release it was made from: its names are that release’s, with ${VERSION} and ${TAG}.'],
  ['generator', '# generator: octomation/install-action@v0.3.3', 'The action that wrote it: a new version rewrites it on the next run.'],
  ['generated', '# … from the GoReleaser configuration of octomation/maintainer v0.6.1. DO NOT EDIT', 'Made from .goreleaser.yml: a fix goes into the configuration or into the action, never into the catalog.'],
  ['strict', 'set -eu', 'Any failed step stops the script before it installs anything.'],
  ['since', "SINCE='v0.6.1'", 'The oldest release it installs; an older tag gets the address of the release page instead of a failed download.'],
  ['last', '{ main "$@"; }', 'The last line: a download cut short anywhere runs nothing.'],
]

export function HeaderFigure() {
  const [active, setActive] = useState('version')
  const line = HEADER.find(h => h[0] === active)
  return (
    <div className="ia-entry">
      <div className="ia-entry-file">
        <p className="ia-diff-file">catalog/maintainer/install.sh</p>
        <div className="ia-entry-lines">
          {HEADER.map(([key, text], i) => (
            <span key={key} className="ia-entry-row">
              {key === 'last' && <span className="ia-brace">…</span>}
              <button type="button" aria-pressed={key === active} onClick={() => setActive(key)} onMouseEnter={() => setActive(key)} onFocus={() => setActive(key)}>
                <span className={text.startsWith('#') && i > 0 ? 'ia-k' : 'ia-v'}>{text}</span>
              </button>
            </span>
          ))}
        </div>
      </div>
      <p className="ia-entry-rule" aria-live="polite"><code>{line[1].length > 40 ? `${line[1].slice(0, 38)}…` : line[1]}</code> {line[2]}</p>
    </div>
  )
}
