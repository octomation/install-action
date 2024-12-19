// The schema of the install channel and its check with the cue of cue.mjs:
// core.cue, the common core of the hub, and install.cue, the records of the
// channel, are two files of one package.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { cueVet } from './cue.mjs'

export const SCHEMA = fileURLToPath(new URL('../schema/install.cue', import.meta.url))
export const SCHEMAS = [fileURLToPath(new URL('../schema/core.cue', import.meta.url)), SCHEMA]

// vet checks a record against a definition of the schema and returns the
// problems cue reports, empty when it passes. #Record takes both forms, each
// file by the schema it declares; publish checks what it writes with
// #RecordV2.
export function vet(cue, record, definition = '#Record') {
  const dir = mkdtempSync(join(tmpdir(), 'install-record-'))
  try {
    const file = join(dir, 'index.json')
    writeFileSync(file, record)
    return cueVet(cue, ['-c', '-d', definition, ...SCHEMAS, file]).map((line) => line.replaceAll(dir, '.'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
