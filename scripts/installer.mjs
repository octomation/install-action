// Renders the installer of a release model: scripts/installer.sh with the
// release's names filled in. The bytes depend on the model, the repository,
// the name, since and the generator only, never on the time nor on the
// catalog: a rerun of the same release writes the same script, wherever it
// is served. readInstaller reads back what render wrote, for the check that
// an installer agrees with its record.

import { readFileSync } from 'node:fs'

import { RefusedError, SAFE, UsageError } from './artifacts.mjs'

// NAME is a name in a catalog: kebab-case, at most 64 characters. Which
// names a catalog can serve is the catalog's rule, applied when its owner
// admits one.
export const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/

const TEMPLATE = new URL('../scripts/installer.sh', import.meta.url)

// checkName returns a valid catalog name or throws a UsageError.
export function checkName(name) {
  if (typeof name !== 'string' || !NAME.test(name) || name.length > 64) {
    throw new UsageError(`name ${JSON.stringify(name)}: kebab-case, at most 64 characters, e.g. maintainer`)
  }
  return name
}

// defaultName is the catalog name of a repository name: lowercase, with
// anything else than a letter or a digit as a dash.
export function defaultName(repo) {
  return repo
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

const q = (s) => `"${s}"`

// platformCase renders one arm of the platform function.
function platformCase(p) {
  return [
    `  ${p.platform})`,
    `    FILE=${q(p.file)}`,
    `    FORMAT='${p.format}'`,
    `    BINARIES=${q(p.binaries.join(' '))}`,
    `    WRAP=${q(p.wrap)}`,
    '    ;;',
  ].join('\n')
}

// render returns the installer of a model. opts: repository (owner/name),
// name (catalog name), generator (what wrote it), since (the oldest release
// it installs, the tag of the model by default; checked by the caller
// against the tag). The installer names no address: the catalog decides
// where it serves it.
export function render(model, opts) {
  if (!REPOSITORY.test(opts.repository || '')) throw new UsageError(`repository ${JSON.stringify(opts.repository)} is not owner/name`)
  const name = checkName(opts.name)
  const since = opts.since || model.tag
  if (!SAFE.test(since)) throw new UsageError(`since ${JSON.stringify(since)} is not a plain tag`)
  const generator = opts.generator || 'octomation/install-action'
  if (!/^[A-Za-z0-9._@/+-]+$/.test(generator)) throw new UsageError(`generator ${JSON.stringify(generator)} is not a plain name`)
  const [owner, repo] = opts.repository.split('/')
  for (const s of [owner, repo, model.project, model.tag]) if (!SAFE.test(s)) throw new RefusedError(`${s}: not a plain name`)

  const binaries = [...new Set(model.platforms.flatMap((p) => p.binaries.map((b) => b.split('/').pop().replace(/\.exe$/, ''))))]
  const values = {
    __NAME__: name,
    __SINCE__: since,
    __BINARIES__: binaries.join(', '),
    __REPOSITORY__: opts.repository,
    __TAG__: model.tag,
    __GENERATOR__: generator,
    __OWNER__: owner,
    __REPO__: repo,
    __PROJECT__: model.project,
    __ALGORITHM__: model.algorithm,
    __CHECKSUM__: model.checksum,
    __PLATFORM_LIST__: model.platforms.map((p) => p.platform).join(' '),
  }
  // the fixed placeholders first, the release's names last: a name that
  // spells __OWNER__ stays a name
  let text = readFileSync(TEMPLATE, 'utf8').replace(/__[A-Z_]+__/g, (k) => {
    if (k === '__PLATFORMS__') return k
    if (!(k in values)) throw new Error(`installer.sh: unknown placeholder ${k}`)
    return values[k]
  })
  text = text.replace('  # __PLATFORMS__', () => model.platforms.map(platformCase).join('\n'))
  return text
}

// readInstaller reads an installer this action rendered: its header, its
// constants and the arms of its platform function, what the record of the
// installer says too. null when the text is not one.
export function readInstaller(text) {
  if (typeof text !== 'string' || !text.startsWith('#!/bin/sh\n')) return null
  const head = text.split('\n').slice(0, 20)
  const comment = (k) => head.map((l) => l.match(new RegExp(`^# ${k}: (\\S+)$`))?.[1]).find(Boolean) || null
  const constant = (k, quote = "'") => text.match(new RegExp(`^ *${k}=${quote}([^${quote}\\n]*)${quote}$`, 'm'))?.[1] ?? null
  const fields = {
    source: comment('source'),
    version: comment('version'),
    generator: comment('generator'),
    name: constant('NAME'),
    owner: constant('OWNER'),
    repo: constant('REPO'),
    project: constant('PROJECT'),
    algorithm: constant('CHECKSUM_ALGORITHM'),
    since: constant('SINCE'),
    checksum: constant('CHECKSUM', '"'),
  }
  if (Object.values(fields).some((v) => v === null)) return null
  const body = /^platform\(\) \{\n {2}case "\$1" in\n([\s\S]*?)\n {2}\*\) return 1 ;;\n {2}esac\n\}$/m.exec(text)?.[1]
  if (body === undefined) return null
  const arm = /^ {2}([a-z0-9]+\/[a-z0-9]+)\)\n {4}FILE="([^"\n]*)"\n {4}FORMAT='([^'\n]*)'\n {4}BINARIES="([^"\n]*)"\n {4}WRAP="([^"\n]*)"\n {4};;$/
  const lines = body.split('\n')
  if (lines.length % 6) return null
  const platforms = []
  for (let i = 0; i < lines.length; i += 6) {
    const m = arm.exec(lines.slice(i, i + 6).join('\n'))
    if (!m) return null
    platforms.push({ platform: m[1], file: m[2], format: m[3], binaries: m[4].split(' ').filter(Boolean), wrap: m[5] })
  }
  if (!platforms.length) return null
  return { ...fields, platforms }
}
