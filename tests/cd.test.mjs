// cd checks a release with changelog-action's own command check, at the
// version and with the inputs that the job changelog of cd.hub.yml announces
// with: Dependabot bumps each `uses:` on its own, so a test keeps them in
// step. Nothing under .github/ checks out that repository or imports its
// files: its public interface is the action.

import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const GITHUB = fileURLToPath(new URL('../.github/', import.meta.url))
const cd = readFileSync(join(GITHUB, 'workflows', 'cd.yml'), 'utf8')
const hub = readFileSync(join(GITHUB, 'workflows', 'cd.hub.yml'), 'utf8')

// the calls of changelog-action in a workflow: the version and the inputs
// of each
const calls = (text) =>
  [...text.matchAll(/uses: octomation\/changelog-action@(\S+ # \S+|\S+)\n( +)with:\n/g)].map((m) => {
    const fields = {}
    for (const l of text.slice(m.index + m[0].length).split('\n')) {
      const kv = new RegExp(`^${m[2]}  ([a-z-]+):(?: (.*))?$`).exec(l)
      if (!kv) break
      fields[kv[1]] = kv[2] ?? ''
    }
    return { version: m[1], with: fields }
  })

test('the note job checks with the changelog-action, and the inputs, that the job changelog of cd.hub.yml announces with', () => {
  const [check, ...others] = calls(cd)
  assert.equal(others.length, 0, 'cd.yml: the check alone; the announcement is a job of cd.hub.yml')
  const inHub = calls(hub)
  assert.equal(inHub.length, 2, 'cd.hub.yml: the link, and the announcement, which runs once per changelog of the matrix')
  const announcements = inHub.filter((c) => c.with.command === undefined)
  assert.equal(announcements.length, 1, 'the announcement publishes: it has no command')
  assert.deepEqual(inHub.filter((c) => c.with.command !== undefined).map((c) => c.with.command), ['link'])
  // each call names the tag: the check the one cd runs for, cd.hub.yml the
  // one its job tag resolved
  assert.equal(check.with['source-tag'], '${{ inputs.tag || github.ref_name }}')
  for (const call of inHub) assert.equal(call.with.tag, '${{ needs.tag.outputs.tag }}')
  // the announcement waits for the links, and runs on a tag push or on a
  // dispatch from main
  const job = hub.slice(hub.indexOf('\n  changelog:'), hub.indexOf('# /hub:publish:changelog'))
  assert.match(job, /\n    needs: \[ tag, links \]\n/)
  assert.match(job, /\n    if: \$\{\{ !cancelled\(\) && needs\.tag\.result == 'success' && needs\.links\.result == 'success' && \(\(github\.event_name == 'push' && startsWith\(github\.ref, 'refs\/tags\/v'\)\) \|\| github\.ref == 'refs\/heads\/main'\) \}\}\n/)
  // the changelogs are the rows of the job's matrix, each announced on its own
  assert.deepEqual([...hub.matchAll(/^ +- \{ owner: (\S+), repo: (\S+) \}$/gm)].map((m) => `${m[1]}/${m[2]}`), ['octolab/changelog', 'octopot/kamil.samigullin.info'])
  // a SHA with its tag
  assert.match(check.version, /^[0-9a-f]{40} # v\d+\.\d+\.\d+$/)
  assert.equal(check.with.command, 'check')
  for (const call of inHub) assert.equal(check.version, call.version, `the check runs ${check.version}, cd.hub.yml ${call.version}`)
  for (const announce of announcements) {
    assert.equal(announce.with['catalog-repository'], '${{ matrix.owner }}/${{ matrix.repo }}')
    assert.equal(announce.with.links, '${{ needs.links.outputs.links }}', 'the announcement keeps the links of the other channels')
    // the tag is not compared: cd.hub.yml takes it from its job tag
    for (const k of ['project', 'note', 'thumb', 'kind', 'notes-url', 'github-token']) {
      assert.equal(check.with[k], announce.with[k], `${k}: the check gets ${check.with[k]}, the announcement ${announce.with[k]}`)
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
