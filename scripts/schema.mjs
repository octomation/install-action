// The contract and its check with the cue of @octolab/hugs/cue: schema/hugs/ is a
// copy, never edited here, of the one package of the Hugs contract
// (octolab/hugs, schema/): every file of it goes to cue together. The
// install type is #InstallRecord, the card; #InstallVersion, the file of a
// version; #InstallRef, the link this channel gives its neighbours; and
// #Neighbor, a link of any type.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { schemaDirectory, schemaFiles, vetFiles } from '@octolab/hugs/cue'

export { CONTRACT } from '@octolab/hugs/contract'

export const PACKAGE = schemaDirectory(import.meta.url)
export const SCHEMAS = schemaFiles(PACKAGE)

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
    return vetFiles(cue, definition, SCHEMAS, [file]).map((line) => line.replaceAll(dir, '.').replaceAll(PACKAGE, 'schema/hugs'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
