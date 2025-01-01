// The contract and its check with the cue of cue.mjs: schema/hugs/ is a
// copy, never edited here, of the one package of the Hugs contract
// (octolab/hugs, schema/): every file of it goes to cue together. The
// install type is #InstallRecord, the card; #InstallVersion, the file of a
// version; #InstallRef, the link this channel gives its neighbours; and
// #Neighbor, a link of any type.

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { cueVet } from './cue.mjs'

export const PACKAGE = dirname(fileURLToPath(
  typeof HUGS_BUNDLED !== 'undefined' && HUGS_BUNDLED
    ? new URL('../schema/hugs/core.cue', import.meta.url)
    : import.meta.resolve('@octolab/hugs/schema/core.cue'),
))
export const SCHEMAS = readdirSync(PACKAGE)
  .filter((f) => f.endsWith('.cue'))
  .sort()
  .map((f) => join(PACKAGE, f))

// the number of the contract this copy of the package is: a showcase that
// accepts a lower one is refused by publish
export const CONTRACT = 1

export const RECORD = '#InstallRecord'
export const VERSION = '#InstallVersion'
export const REF = '#InstallRef'
export const NEIGHBOR = '#Neighbor'

// vet checks a value against a definition of the package and returns the
// problems cue reports, empty when it passes: the card by default.
export function vet(cue, record, definition = RECORD) {
  const dir = mkdtempSync(join(tmpdir(), 'install-record-'))
  try {
    const file = join(dir, 'index.json')
    writeFileSync(file, record)
    return cueVet(cue, ['-c', '-d', definition, ...SCHEMAS, file]).map((line) => line.replaceAll(dir, '.').replaceAll(PACKAGE, 'schema/hugs'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
