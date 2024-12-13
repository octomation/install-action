// Renders the installer of a release model: scripts/installer.sh with the
// release's names filled in. The bytes depend on the model, the repository,
// the name and the generator only, never on the time: a rerun of the same
// release writes the same script.

import { readFileSync } from 'node:fs'

import { RefusedError, SAFE, UsageError } from './artifacts.mjs'

// RESERVED names are paths the catalog has itself: its own files under
// dist/, and the site's paths (RESERVED of octolab/install docs/catalog.mjs,
// those a kebab-case name can spell). A script there stops its deployment.
export const RESERVED = new Set(['index', 'vendor', 'lookup', '404', 'icons'])
export const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/

const TEMPLATE = new URL('./installer.sh', import.meta.url)

// checkName returns a valid catalog name or throws a UsageError.
export function checkName(name) {
  if (typeof name !== 'string' || !NAME.test(name) || name.length > 64) {
    throw new UsageError(`name ${JSON.stringify(name)}: kebab-case, at most 64 characters, e.g. maintainer`)
  }
  if (RESERVED.has(name)) throw new UsageError(`name ${name} is reserved by the catalog`)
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

export const scriptPath = (name) => `dist/${name}`

// SCRIPT_URL is an installer's URL as the installer prints it: https, in
// characters a shell line and an unquoted heredoc take as they are.
export const SCRIPT_URL = /^https:\/\/[A-Za-z0-9._~:/%+-]+$/

// INPUTS are the action's words for the catalog in messages: it takes the
// catalog alone, and reads its site from it.
const INPUTS = { site: 'the website', catalog: 'catalog-repository' }

// checkSite returns the catalog's site as an https URL that ends with a
// slash, or throws a UsageError. names: the words of the caller in messages,
// the action's (INPUTS) by default.
export function checkSite(site, names = INPUTS) {
  let u
  try {
    u = new URL(site)
  } catch {
    u = null
  }
  if (!u || u.protocol !== 'https:' || !SCRIPT_URL.test(site) || u.username || u.password) {
    throw new UsageError(`${names.site} ${JSON.stringify(site)} is not a plain https URL: letters, digits and . _ ~ : / % + - only`)
  }
  return u.href.replace(/\/*$/, '/')
}

// siteOf reads the site of a catalog from the website of its repository:
// the catalog decides where it serves its installers. A plain https URL ends
// with a slash; none, or anything else, is null.
export function siteOf(homepage) {
  const h = String(homepage ?? '').trim()
  if (!h) return null
  try {
    return checkSite(h)
  } catch {
    return null
  }
}

// scriptURL is where the catalog serves an installer: under its site, the
// website of its repository, else the raw file on GitHub.
export function scriptURL(name, { catalog, site, names = INPUTS } = {}) {
  if (site) return `${checkSite(site, names)}${name}`
  if (catalog && REPOSITORY.test(catalog)) return `https://raw.githubusercontent.com/${catalog}/main/${scriptPath(name)}`
  throw new UsageError(`the installer names the URL it is served from: set ${names === INPUTS ? names.catalog : `${names.site}, or ${names.catalog}`}`)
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
// name (catalog name), generator (what wrote it), url (where the catalog
// serves it, scriptURL).
export function render(model, opts) {
  if (!REPOSITORY.test(opts.repository || '')) throw new UsageError(`repository ${JSON.stringify(opts.repository)} is not owner/name`)
  const name = checkName(opts.name)
  if (!SCRIPT_URL.test(opts.url || '')) throw new UsageError(`url ${JSON.stringify(opts.url)} is not a plain https URL`)
  const generator = opts.generator || 'octomation/install-action'
  if (!/^[A-Za-z0-9._@/+-]+$/.test(generator)) throw new UsageError(`generator ${JSON.stringify(generator)} is not a plain name`)
  const [owner, repo] = opts.repository.split('/')
  for (const s of [owner, repo, model.project, model.tag]) if (!SAFE.test(s)) throw new RefusedError(`${s}: not a plain name`)

  const binaries = [...new Set(model.platforms.flatMap((p) => p.binaries.map((b) => b.split('/').pop().replace(/\.exe$/, ''))))]
  const values = {
    __URL__: opts.url,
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

// HEADER reads the source and version lines of an installer this action
// wrote; legacy reads the OWNER and REPO of a godownloader script.
export function header(text) {
  const head = text.split('\n').slice(0, 20)
  const field = (k) => head.map((l) => l.match(new RegExp(`^# ${k}: (\\S+)$`))?.[1]).find(Boolean) || null
  const source = field('source')
  const version = field('version')
  const generator = field('generator')
  if (source && version && generator) return { kind: 'install-action', source, version, generator }
  if (/Code generated by godownloader/.test(text)) {
    const owner = text.match(/^OWNER="?([A-Za-z0-9-]+)"?$/m)?.[1]
    const repo = text.match(/^REPO="?([A-Za-z0-9._-]+)"?$/m)?.[1]
    if (owner && repo) return { kind: 'godownloader', source: `${owner}/${repo}`, version: null }
  }
  return { kind: 'unknown', source: null, version: null }
}
