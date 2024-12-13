#!/usr/bin/env node
// cd's check of this repository's own release before the release exists and
// locks the tag: the note and the picture must pass what
// octomation/changelog-action asks of every project it announces, with its
// own code at the version the changelog job pins, and the record they make
// must pass its schema. Prints the release title and writes the release
// body, both read with the action's parser.
//
//   node .github/scripts/release-note.mjs <changelog-action checkout> v0.3.0 "$RUNNER_TEMP/notes.md"

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [dir, tag, out] = process.argv.slice(2)
const fail = (message) => {
  // stderr: cd captures stdout as the title
  console.error(`::error::${message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`)
  process.exit(1)
}
if (!dir || !tag || !out) fail('usage: release-note.mjs <changelog-action checkout> <tag> <body file>')

const load = (file) => import(pathToFileURL(resolve(dir, 'scripts', file)).href)
// the version of the checkout: the publisher of the record it writes
const { version } = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'))
const { checkPicture, readNote } = await load('note.mjs')
const { canonical, releaseRecord } = await load('record.mjs')
const { ensureCue, vet } = await load('cue.mjs')

const path = `docs/content/changelog/${tag}.md`
let note
try {
  note = readNote(readFileSync(path, 'utf8'), { tag, at: path })
} catch (err) {
  fail(err.code === 'ENOENT' ? `${path}: no release note at the tag` : err.message)
}
const thumb = 'docs/public/thumb.png'
let picture
try {
  picture = readFileSync(thumb)
} catch {
  fail(`${thumb}: no picture at the tag`)
}
const problems = checkPicture(picture)
if (problems.length) fail(`${thumb}: ${problems.join('; ')}`)

// the record the changelog job writes, with the values only GitHub knows
// filled in by placeholders the schema takes
const record = releaseRecord({
  project: 'install-action', emoji: '📦', about: 'Publishes the curl installer of a release.', kind: 'action', url: 'https://install-action.octolab.org/',
  repository: 'octomation/install-action', repositoryId: 1, tag, sha: '0'.repeat(40), publishedAt: '2026-01-01T00:00:00Z',
  slogan: note.slogan, description: note.description, notesUrl: `https://install-action.octolab.org/changelog/${tag}/`, thumb: true,
  publisher: `octomation/changelog-action@v${version}`,
})
const errors = vet(await ensureCue(), canonical(record), '#Release')
if (errors.length) fail(`the announcement of ${tag} would not pass the schema of the changelog:\n${errors.join('\n')}`)

writeFileSync(out, note.body)
console.log(note.title)
