import { mkdirSync, rmSync, writeFileSync } from 'node:fs'

import { EXAMPLE, publishExample } from './example.mjs'
import { FakeGitHub } from './fake.mjs'

const gh = new FakeGitHub()
await gh.listen()
let files
try {
  files = await publishExample(gh)
} finally {
  gh.close()
}

rmSync(EXAMPLE, { recursive: true, force: true })
for (const [path, bytes] of files) {
  const file = new URL(path, EXAMPLE)
  mkdirSync(new URL('.', file), { recursive: true })
  writeFileSync(file, bytes)
}
