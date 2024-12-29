// cd checks a release with changelog-action's own command check, at the
// version and with the inputs its changelog job announces with: Dependabot
// bumps each `uses:` on its own, so a test keeps them in step. Nothing under
// .github/ checks out that repository or imports its files: its public
// interface is the action.

import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const GITHUB = fileURLToPath(new URL('../.github/', import.meta.url))
const cd = readFileSync(join(GITHUB, 'workflows', 'cd.yml'), 'utf8')

// the step of a workflow that uses changelog-action: its version and inputs
const steps = () =>
  [...cd.matchAll(/^( +)- name: (.+)\n(?:\1 {2}.*\n)*?\1 {2}uses: octomation\/changelog-action@(\S+ # \S+|\S+)\n\1 {2}with:\n((?:\1 {4}.*\n)+)/gm)].map((m) => ({
    name: m[2],
    version: m[3],
    with: Object.fromEntries(m[4].trim().split('\n').map((l) => l.trim().split(/: (.*)/).slice(0, 2))),
  }))

test('the note job checks with the changelog-action, and the inputs, every announcement of the changelog job announces with', () => {
  const uses = [...cd.matchAll(/uses: octomation\/changelog-action@(\S+)/g)].map((m) => m[1])
  assert.equal(uses.length, 2, 'the check and the announcement, which runs once per changelog of the matrix')
  const [check, ...announcements] = steps()
  assert.equal(announcements.length, 1, 'every step found')
  // the changelogs are the rows of the job's matrix, each announced on its own
  assert.deepEqual([...cd.matchAll(/^ +- \{ owner: (\S+), repo: (\S+) \}$/gm)].map((m) => `${m[1]}/${m[2]}`), ['octopot/kamil.samigullin.info', 'octolab/changelog'])
  // a SHA with its tag
  assert.match(check.version, /^[0-9a-f]{40} # v\d+\.\d+\.\d+$/)
  assert.equal(check.with.command, 'check')
  for (const announce of announcements) {
    assert.equal(check.version, announce.version, `the check runs ${check.version}, ${announce.name} ${announce.version}`)
    assert.equal(announce.with['catalog-repository'], '${{ matrix.owner }}/${{ matrix.repo }}')
    assert.equal(announce.with.command, undefined, 'the announcement publishes')
    for (const k of ['source-tag', 'project', 'note', 'thumb', 'kind', 'notes-url', 'github-token']) {
      assert.equal(check.with[k], announce.with[k], `${k}: the check gets ${check.with[k]}, ${announce.name} ${announce.with[k]}`)
    }
  }
})

// Only what runs is read: the workflows, their scripts and the local
// actions. The issue mirrors are prose that may quote a path of
// changelog-action, and a symbolic link, such as the git-ignored
// .github/notes of a checkout that points outside the repository, is
// neither followed nor read: readdirSync's entries say isSymbolicLink, not
// isDirectory, so it would fail with EISDIR.
test('nothing under .github/ checks out changelog-action or imports its files', () => {
  const files = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.isSymbolicLink()) return []
      if (e.isDirectory()) return files(join(dir, e.name))
      return e.isFile() ? [join(dir, e.name)] : []
    })
  const running = ['workflows', 'scripts', 'actions'].map((d) => join(GITHUB, d)).filter((d) => existsSync(d))
  assert.ok(running.length, 'no workflows under .github/')
  for (const file of running.flatMap(files)) {
    const text = readFileSync(file, 'utf8')
    assert.doesNotMatch(text, /repository: octomation\/changelog-action/, `${file} checks out changelog-action`)
    assert.doesNotMatch(text, /\.changelog-action|changelog-action\/scripts|from ['"][^'"]*changelog-action/, `${file} reads the files of changelog-action`)
  }
})
