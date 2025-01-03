import assert from 'node:assert/strict'

import { VERSION } from '../scripts/action.mjs'
import { publish } from '../scripts/publish.mjs'
import { CATALOG, CONFIG, HUGS, gateVariable, SOURCE, SOURCE_ID, TAG, publishedFiles } from './fake.mjs'

export const EXAMPLE = new URL('../examples/catalog/', import.meta.url)
export const PUBLISHER = `octomation/install-action@v${VERSION}`
export const quiet = { log: () => {}, notice: () => {}, warn: () => {}, wait: async () => {} }

export const LINKS = [
  { type: 'brew', showcase: 'example/homebrew-tap', name: 'hello', tag: TAG, package: 'formula', service: false },
  { type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: TAG, notes: null, slogan: 'Says hello' },
]

// the example: the fixture release under the names a catalog meets, in a
// showcase of the made-up family of the contract (hugs.json):
// - hello: the archives, published by this version of the action, contract
//   1 with the card of the repository, its icon and the links of the other
//   channels of the release as its neighbours;
// - hello-raw: the uploaded binaries, another layout, published by this
//   version from a repository with no description, homepage, topics or
//   license, and no README.md or icon at the tag, and no links: the card
//   null where it has no source
export async function publishExample(gh) {
  gh.release(SOURCE, TAG, publishedFiles())
  // one repository with two installers: one key of the gate admits both
  gh.variables = [gateVariable()]
  // each publication may touch its own directory only
  const publishAs = (name, ids, links = '') => {
    gh.scope = new Set([name])
    return publish(
      { tag: TAG, callerRepository: SOURCE, catalog: CATALOG, name, ids, links, writtenBy: PUBLISHER },
      { ...gh.clients(), ...quiet, now: () => new Date('2026-12-06T12:00:00Z') },
    )
  }
  gh.repo(SOURCE)
  await publishAs('hello', ['hello'], JSON.stringify(LINKS))
  gh.repo(SOURCE, { description: null, homepage: null, topics: [], license: null })
  gh.tree(SOURCE, TAG, { '.goreleaser.yml': CONFIG })
  await publishAs('hello-raw', ['raw'])
  gh.repo(SOURCE)
  gh.release(SOURCE, TAG, publishedFiles())
  gh.scope = new Set(['hello'])
  assert.deepEqual(gh.violations, [])
  const published = new Map([...gh.head().files].filter(([p]) => p.startsWith('catalog/') || p.startsWith('history/') || p === 'hugs.json' || p === 'ownership.yml').map(([p, b]) => [p, Buffer.from(b)]))
  assert.equal(published.get('hugs.json').toString('utf8'), HUGS)
  // the gate that admits the publisher of both, an example of the variable:
  // the check of a catalog does not read it
  published.set('PUB_INSTALL.json', Buffer.from(`${JSON.stringify({ [SOURCE_ID]: SOURCE })}\n`))
  return published
}
