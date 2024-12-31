import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as publisher from '../scripts/core.mjs'

const build = publisher.coreOf ?? publisher.buildCore
const fields = (repo, guideFile) => {
  const { core } = build({ repo, guideFile, readme: null, icon: null, thumb: null, release: null })
  return Object.fromEntries(Object.entries(core.project).filter(([k]) => k === 'series' || k === 'guides'))
}

test('the same optional card fields before and after activation', () => {
  const topics = ['family--lab', 'theme--dev']
  const repo = { id: 1, full_name: 'example/starter', homepage: 'https://example.org/rust', is_template: true, topics }
  const guides = { human: 'docs/', agent: 'agents/' }
  const declaration = Buffer.from(JSON.stringify({ guides }))
  assert.deepEqual(fields(repo), {})
  assert.deepEqual(fields(repo, declaration), { guides })
  const series = 'starters'
  assert.deepEqual(fields({ ...repo, topics: [...topics, 'series--starters'] }, declaration), { guides, series })
  const service = { ...repo, is_template: false, topics: [...topics, 'kind--service'] }
  assert.deepEqual(fields(service, declaration), { guides })
  assert.throws(() => fields({ ...service, homepage: null }, declaration), /project.url/)
  for (const axes of [['series--x'], [...topics, 'series--x', 'series--y'], [...topics, 'series--bad--name']]) {
    assert.throws(() => fields({ ...repo, topics: axes }), /series/)
  }
  assert.throws(() => fields({ ...repo, homepage: null }, declaration), /project.url/)
})
