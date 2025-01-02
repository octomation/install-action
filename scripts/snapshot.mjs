// A snapshot of a repository read from a directory, without the network: the
// layout of the reference data of the core (tests/fixtures/core/snapshots).
//
//   <owner>__<name>/              the main snapshot          → block <owner>__<name>
//   <owner>__<name>/head/         the default branch         → block <owner>__<name>--head
//   <owner>__<name>/tags/<tag>/   a named tag                → block <owner>__<name>--<tag>
//
// Each directory holds repo.json, release.json (null when there is no
// version), files.json, and README.md and docs/public/icon.svg as README.md
// and icon.svg when they exist at the ref. A project declaration keeps
// its repository path, .github/hugs.json.

import { workingGuide } from '@octolab/hugs/project'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const bytes = (path) => (existsSync(path) ? readFileSync(path) : null)

// The snapshot in the form coreOf takes: { repo, release, readme, icon, files }.
export function readSnapshot(directory) {
  const files = join(directory, 'files.json')
  return {
    repo: json(join(directory, 'repo.json')),
    release: json(join(directory, 'release.json')),
    readme: bytes(join(directory, 'README.md')),
    icon: bytes(join(directory, 'icon.svg')),
    guideFile: workingGuide(directory),
    files: existsSync(files) ? json(files) : null,
  }
}

const isSnapshot = (directory) => existsSync(join(directory, 'repo.json'))

// Every snapshot under the root, in a stable order: [{ name, directory }].
export function listSnapshots(root) {
  const out = []
  for (const slug of readdirSync(root).sort()) {
    const main = join(root, slug)
    if (!statSync(main).isDirectory() || !isSnapshot(main)) continue
    out.push({ name: slug, directory: main })
    const head = join(main, 'head')
    if (isSnapshot(head)) out.push({ name: `${slug}--head`, directory: head })
    const tags = join(main, 'tags')
    if (existsSync(tags)) {
      for (const tag of readdirSync(tags).sort()) {
        const directory = join(tags, tag)
        if (isSnapshot(directory)) out.push({ name: `${slug}--${tag}`, directory })
      }
    }
  }
  return out
}
