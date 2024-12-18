// The check of a model against the published release: the model of the installer comes from .goreleaser.yml at the tag
// and the defaults of GoReleaser alone, and publish holds it against what
// the release published: every archive of the model is an asset of the
// release, and its checksum is the one the release's checksums file gives.
// A difference is a refusal: the installer would download a file the
// release does not have, or one whose sum it would refuse.
//
// The sum of an asset is its digest on GitHub (sha256:<hex>, which GitHub
// computes on upload) when the algorithm is sha256; else, or without a
// digest, the asset is downloaded and hashed here.

import { createHash } from 'node:crypto'

import { expand, RefusedError } from './artifacts.mjs'
import { encodePath } from './github.mjs'

const refuse = (message) => {
  throw new RefusedError(message)
}

// sumOf reads the sum of a file from a checksums file exactly as the
// installer does (awk '$2 == f || $2 == "*" f { print $1; exit }'): the
// first line whose second field is the name, its first field as written.
// The installer compares that text with the lower-case hex of sha*sum, so
// a sum in upper case or a malformed first line fails there, and here.
export function sumOf(text, name) {
  for (const line of text.split('\n')) {
    // awk splits on blanks only: a carriage return stays part of the name
    const fields = line.replace(/^[ \t]+/, '').split(/[ \t]+/)
    if (fields[1] === name || fields[1] === `*${name}`) return fields[0]
  }
  return null
}

// verifyPublished checks the model against the release; it returns the
// names it checked. src: { rest, asset } of the source client.
export async function verifyPublished({ src, repository, release, model }) {
  const tag = release.tag_name
  const byName = new Map((release.assets || []).map((a) => [a.name, a]))
  const archives = model.platforms.map((p) => expand(p.file, model.tag, model.version))
  const sumsName = expand(model.checksum, model.tag, model.version)
  const missing = [...archives, sumsName].filter((n) => !byName.has(n))
  if (missing.length) refuse(`${repository} ${tag}: the release has no ${missing.join(', ')}, which the model of .goreleaser.yml at ${tag} names; the installer would download nothing`)
  const url = (a) => `/repos/${encodePath(repository)}/releases/assets/${a.id}`
  const sumsBytes = await src.asset(url(byName.get(sumsName)))
  if (!sumsBytes) refuse(`${repository} ${tag}: ${sumsName} could not be downloaded`)
  const sums = sumsBytes.toString('utf8')
  const algorithm = model.algorithm
  for (const name of archives) {
    const want = sumOf(sums, name)
    if (!want) refuse(`${repository} ${tag}: ${sumsName} has no line for ${name}`)
    const a = byName.get(name)
    let got = null
    const digest = /^sha256:([0-9a-f]{64})$/.exec(a.digest || '')
    if (algorithm === 'sha256' && digest) got = digest[1]
    else {
      const bytes = await src.asset(url(a))
      if (!bytes) refuse(`${repository} ${tag}: ${name} could not be downloaded to check its sum`)
      got = createHash(algorithm).update(bytes).digest('hex')
    }
    if (got !== want) refuse(`${repository} ${tag}: the ${algorithm} of ${name} is ${got}, but ${sumsName} says ${want}; the installer would refuse the download`)
  }
  return [...archives, sumsName]
}
