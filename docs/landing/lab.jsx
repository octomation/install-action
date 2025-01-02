'use client'

// Interactive engineering workbench for install-action:
// 1. 8-state idempotent catalog simulator
// 2. Live uname OS/arch candidate resolver
// 3. Deterministic POSIX install.sh header X-Ray
import { useState } from 'react'
import { useStage } from '../kit/stage.jsx'
import { onTabKeyDown } from '../kit/tabs.jsx'

const TAB_IDS = ['states', 'uname', 'header']

const CASES = [
  {
    id: 'new',
    label: 'Fresh package',
    tone: 'ok',
    decision: 'publish',
    changed: 'true',
    platforms: 'darwin/amd64 · darwin/arm64 · linux/amd64 · linux/arm64',
    state: 'octolab/install has no catalog/rocket/ directory yet.',
    log: 'chore(rocket): install v1.2.0 · signed by octolab-releaser[bot]',
    result: 'Commits catalog/rocket/install.sh, index.json and history/rocket/v1.2.0.json atomically. Sets since="v1.2.0".',
  },
  {
    id: 'older',
    label: 'Upgrade v1.1.0 → v1.2.0',
    tone: 'ok',
    decision: 'publish',
    changed: 'true',
    platforms: 'darwin/amd64 · darwin/arm64 · linux/amd64 · linux/arm64',
    state: 'catalog/rocket/ currently holds v1.1.0 with matching archive layout.',
    log: 'chore(rocket): install v1.2.0 · preserves since="v1.0.0"',
    result: 'Updates install.sh and index.json to v1.2.0 while preserving the continuous since range.',
  },
  {
    id: 'same',
    label: 'Rerun same tag',
    tone: 'ok',
    decision: 'unchanged',
    changed: 'false',
    platforms: 'darwin/amd64 · darwin/arm64 · linux/amd64 · linux/arm64',
    state: 'catalog/rocket/ already holds byte-identical install.sh and index.json for v1.2.0.',
    log: 'catalog/rocket already holds this installer and its record',
    result: 'Zero commits, green exit. Retrying a workflow run is always idempotent.',
  },
  {
    id: 'history',
    label: 'Backport older line',
    tone: 'note',
    decision: 'history',
    changed: 'true',
    platforms: 'darwin/amd64 · darwin/arm64 · linux/amd64 · linux/arm64',
    state: 'catalog/rocket/ already serves v1.3.0; this run publishes patch v1.2.1.',
    log: '::notice::octolab/install installs v1.3.0; v1.2.1 is older: writing history/rocket/v1.2.1.json only',
    result: 'Records v1.2.1 in history/ without downgrading the primary installer on main.',
  },
  {
    id: 'newer-action',
    label: 'Older action pin',
    tone: 'note',
    decision: 'unchanged',
    changed: 'false',
    platforms: 'darwin/amd64 · darwin/arm64 · linux/amd64 · linux/arm64',
    state: 'The catalog record of v1.2.0 was written by install-action v0.6.0; this job pins v0.5.0.',
    log: '::notice::catalog/rocket holds v1.2.0 by install-action@v0.6.0, newer than v0.5.0; nothing to do',
    result: 'Never regresses a record written by a newer publisher contract.',
  },
  {
    id: 'gate',
    label: 'Unadmitted repo',
    tone: 'fail',
    decision: 'failure',
    changed: 'false',
    platforms: '—',
    state: 'PUB_INSTALL organization variable has no entry for repository ID 700000001.',
    log: '::error::octolab/install does not admit acme/rocket (repository 700000001). Run the printed gh api PATCH command once, then rerun.',
    result: 'Fails closed before reading release assets or writing a single byte.',
  },
  {
    id: 'other',
    label: 'Name owned elsewhere',
    tone: 'fail',
    decision: 'failure',
    changed: 'false',
    platforms: '—',
    state: 'ownership.yml binds "rocket" to other/rocket (repository 1001).',
    log: '::error::rocket is held by other/rocket (repository 1001) in ownership.yml; choose another name input',
    result: 'Prevents cross-repository name hijacking even among admitted repositories.',
  },
  {
    id: 'pre',
    label: 'Prerelease -rc.1',
    tone: 'note',
    decision: 'skip',
    changed: 'false',
    platforms: '—',
    state: 'The pushed tag is v1.3.0-rc.1.',
    log: '::notice::v1.3.0-rc.1 is a prerelease: the showcase serves stable releases only',
    result: 'Clean green skip with zero API mutations.',
  },
]

const RELEASE_PLATFORMS = ['darwin/all', 'linux/amd64', 'linux/arm64', 'linux/armv6', 'windows/amd64']
const MACHINES = [
  { id: 'darwin-arm64', label: 'Mac · Apple Silicon', unameS: 'Darwin', unameM: 'arm64', os: 'darwin', arch: 'arm64' },
  { id: 'linux-amd64', label: 'Linux · x86_64', unameS: 'Linux', unameM: 'x86_64', os: 'linux', arch: 'amd64' },
  { id: 'linux-armv7', label: 'Raspberry Pi · armv7l', unameS: 'Linux', unameM: 'armv7l', os: 'linux', arch: 'armv7' },
  { id: 'windows', label: 'Git Bash · Windows', unameS: 'MINGW64_NT-10.0', unameM: 'x86_64', os: 'windows', arch: 'amd64' },
  { id: 'freebsd', label: 'FreeBSD · amd64', unameS: 'FreeBSD', unameM: 'amd64', os: 'freebsd', arch: 'amd64' },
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

const HEADER = [
  ['shebang', '#!/bin/sh', 'Pure POSIX sh — runs identically under dash, bash, zsh, busybox and macOS.'],
  ['source', '# source: acme/rocket', 'Binds the script to the exact GitHub repository whose releases it verifies.'],
  ['version', '# version: v1.2.0', 'Records the release layout template (${VERSION}, ${TAG}) it was built from.'],
  ['generator', '# generator: octomation/install-action@v0.5.0', 'Identifies the publisher contract; newer action releases upgrade it cleanly.'],
  ['strict', 'set -eu', 'Any non-zero step aborts before touching /usr/local/bin or ~/.local/bin.'],
  ['since', "SINCE='v1.0.0'", 'Oldest compatible tag; older tags print the release URL instead of a broken download.'],
  ['guard', '{ main "$@"; }', 'Wraps execution on the final line so a truncated curl stream executes nothing.'],
]

export function Lab() {
  const stage = useStage()
  const [tab, setTab] = useState('states')
  const [caseId, setCaseId] = useState('new')
  const [machineId, setMachineId] = useState('darwin-arm64')
  const [headerKey, setHeaderKey] = useState('guard')

  const current = CASES.find(c => c.id === caseId)
  const machine = MACHINES.find(m => m.id === machineId)
  const tried = candidates(machine.os, machine.arch)
  const match = tried.find(p => RELEASE_PLATFORMS.includes(p))
  const probeList = match ? tried.slice(0, tried.indexOf(match) + 1) : tried
  const headerLine = HEADER.find(h => h[0] === headerKey)

  const pickCase = item => {
    setCaseId(item.id)
    stage?.pulse(item.tone === 'ok' ? 0.85 : 0.4)
  }

  return (
    <div className="lab-card">
      <div
        className="lab-modes"
        role="tablist"
        aria-label="install-action engineering workbench"
        onKeyDown={e => onTabKeyDown(e, TAB_IDS, tab, setTab, 'install-lab')}
      >
        <button
          id="install-lab-tab-states"
          type="button"
          role="tab"
          tabIndex={tab === 'states' ? 0 : -1}
          aria-selected={tab === 'states'}
          aria-controls="install-lab-panel-states"
          onClick={() => setTab('states')}
        >
          Catalog States (8)
        </button>
        <button
          id="install-lab-tab-uname"
          type="button"
          role="tab"
          tabIndex={tab === 'uname' ? 0 : -1}
          aria-selected={tab === 'uname'}
          aria-controls="install-lab-panel-uname"
          onClick={() => setTab('uname')}
        >
          uname Platform Resolver
        </button>
        <button
          id="install-lab-tab-header"
          type="button"
          role="tab"
          tabIndex={tab === 'header' ? 0 : -1}
          aria-selected={tab === 'header'}
          aria-controls="install-lab-panel-header"
          onClick={() => setTab('header')}
        >
          POSIX Script X-Ray
        </button>
      </div>

      <div
        id="install-lab-panel-states"
        className="lab-pane"
        role="tabpanel"
        aria-labelledby="install-lab-tab-states"
        hidden={tab !== 'states'}
      >
          <div className="lab-pills" role="group" aria-label="Catalog state">
            {CASES.map(item => (
              <button
                key={item.id}
                type="button"
                className="lab-pill"
                data-tone={item.tone}
                aria-pressed={item.id === caseId}
                onClick={() => pickCase(item)}
              >
                <i aria-hidden="true" />
                {item.label}
              </button>
            ))}
          </div>

          <p className="lab-state">{current.state}</p>
          <div className="lab-log" data-tone={current.tone}>
            <code>{current.log}</code>
          </div>

          <div className="lab-summary">
            <div>
              <span>Artifact</span>
              <b>catalog/rocket/install.sh</b>
            </div>
            <div>
              <span>Decision</span>
              <b data-tone={current.tone}>{current.decision}</b>
            </div>
            <div>
              <span>Changed</span>
              <b>{current.changed}</b>
            </div>
            <div>
              <span>Platforms</span>
              <b>{current.platforms}</b>
            </div>
          </div>
          <p className="lab-result">{current.result}</p>
      </div>

      <div
        id="install-lab-panel-uname"
        className="lab-pane"
        role="tabpanel"
        aria-labelledby="install-lab-tab-uname"
        hidden={tab !== 'uname'}
      >
          <div className="lab-pills" role="group" aria-label="Target machine">
            {MACHINES.map(m => (
              <button
                key={m.id}
                type="button"
                className="lab-pill"
                data-tone={m.id === 'freebsd' ? 'fail' : 'ok'}
                aria-pressed={m.id === machineId}
                onClick={() => setMachineId(m.id)}
              >
                <i aria-hidden="true" />
                {m.label}
              </button>
            ))}
          </div>

          <p className="lab-state">
            <code>uname -s</code> → <b>{machine.unameS}</b> · <code>uname -m</code> → <b>{machine.unameM}</b> · normalized <b>{machine.os}/{machine.arch}</b>
          </p>

          <ul className="lab-grid-list" aria-label="Candidate resolution order">
            {probeList.map(candidate => (
              <li key={candidate} data-on={candidate === match ? '' : undefined}>
                <span>{candidate}</span>
                <b>{candidate === match ? '✓ matched archive' : '✕ not in release'}</b>
              </li>
            ))}
          </ul>

          <div className="lab-log" data-tone={match ? 'ok' : 'fail'}>
            <code>
              {match
                ? `rocket: verified sha256 and selected ${match} from release assets (${RELEASE_PLATFORMS.join(', ')})`
                : `rocket: error: ${machine.os}/${machine.arch} is not in this release; supported: ${RELEASE_PLATFORMS.join(' ')}`}
            </code>
          </div>
      </div>

      <div
        id="install-lab-panel-header"
        className="lab-pane"
        role="tabpanel"
        aria-labelledby="install-lab-tab-header"
        hidden={tab !== 'header'}
      >
          <div className="lab-lines" role="group" aria-label="install.sh lines">
            {HEADER.map(([key, line]) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === headerKey}
                onClick={() => setHeaderKey(key)}
                onPointerEnter={() => setHeaderKey(key)}
              >
                <code>{line}</code>
                <em>{key}</em>
              </button>
            ))}
          </div>
          <p className="lab-result">
            <strong className="mono accent">{headerLine[1]}</strong> — {headerLine[2]}
          </p>
      </div>
    </div>
  )
}
