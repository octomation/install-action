// The rule of addresses of a catalog of installers, the one code path for
// every link the action writes or checks: the link link prints for the
// other hubs, the link of a card, the commands of a file of the history.
// The rule is the catalog's public one, written in the contract
// (docs/content/hubs.md): the catalog serves the page of a project at
// <catalog-url>/catalog/<name>/, its current installer at
// <catalog-url>/<name>, and the installer of an earlier layout at
// <catalog-url>/history/<name>/install.<layout>.sh.

import { UsageError } from './artifacts.mjs'
import { checkName } from './installer.mjs'

// a catalog's site: https, a host, an optional port, nothing after
const SITE = /^https:\/\/[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$/

// the directory an installer of the hub is installed into
export const BINDIR = '~/.local/bin'

// catalogSite checks the input catalog-url and drops a final slash.
export function catalogSite(url) {
  const site = (url || '').replace(/\/$/, '')
  if (!SITE.test(site)) {
    throw new UsageError(`catalog-url ${JSON.stringify(url || '')}: the https address of the catalog's site, such as https://install.octolab.org, with no path`)
  }
  return site
}

// pageOf is the page of a name in a catalog. A name outside the names of a
// catalog is a UsageError: no address is made of it.
export const pageOf = (site, name) => `${site}/catalog/${checkName(name)}/`

// installOf is the commands that run the installer served at url, the
// ways of the channel in their order: curl, then wget. tag, when given,
// is the release the installer installs; without it, the latest.
export function installOf(url, tag = '') {
  const args = `sh -s -- -b ${BINDIR}${tag ? ` ${tag}` : ''}`
  return [
    { id: 'curl', command: `curl -sSf ${url} | ${args}` },
    { id: 'wget', command: `wget -qO- ${url} | ${args}` },
  ]
}

// linkOf is the link of a name in a catalog: the page of the project and
// the commands that install its current version. It is the link a card
// carries, and what link prints for the neighbours before its facts.
export const linkOf = (site, name) => ({ url: pageOf(site, name), install: installOf(`${site}/${checkName(name)}`) })

// servedAt is the address a catalog serves an installer at, from its path
// in the catalog: catalog/<name>/install.sh at /<name>, a file of
// history/ at its path; null for any other path.
export function servedAt(site, path) {
  const current = /^catalog\/([a-z0-9]+(?:-[a-z0-9]+)*)\/install\.sh$/.exec(path || '')
  if (current) return `${site}/${current[1]}`
  if (/^history\/[a-z0-9]+(?:-[a-z0-9]+)*\/install\.[0-9a-f]{64}\.sh$/.test(path || '')) return `${site}/${path}`
  return null
}

// versionInstallOf is the commands of the file of a version: the installer
// of its layout, at its address, with the tag.
export function versionInstallOf(site, installer, tag) {
  const url = servedAt(site, installer)
  return url ? installOf(url, tag) : null
}

// siteOf reads the site back from the url of a card's link: the part
// before /catalog/<name>/, or null when the url is not of that form.
export function siteOf(url, name) {
  const suffix = `/catalog/${name}/`
  if (typeof url !== 'string' || !url.endsWith(suffix)) return null
  const site = url.slice(0, -suffix.length)
  return SITE.test(site) ? site : null
}
