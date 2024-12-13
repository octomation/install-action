// cd checks a release with the code of changelog-action that its changelog
// job then runs: Dependabot bumps only the `uses:` of the job, so the
// checkout of the same repository in the release job must follow it.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const cd = readFileSync(new URL('../.github/workflows/cd.yml', import.meta.url), 'utf8')

test('the release job checks with the changelog-action the changelog job runs', () => {
  const uses = [...cd.matchAll(/uses: octomation\/changelog-action@(\S+)/g)].map((m) => m[1])
  const checkout = [...cd.matchAll(/repository: octomation\/changelog-action\n\s+ref: (\S+)/g)].map((m) => m[1])
  assert.equal(uses.length, 1, 'one announcement')
  assert.equal(checkout.length, 1, 'one checkout')
  assert.match(uses[0], /^v\d+\.\d+\.\d+$/)
  assert.equal(checkout[0], uses[0], `the checkout of changelog-action is ${checkout[0]}, the changelog job runs ${uses[0]}`)
})
