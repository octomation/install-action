// ownership.yml: the line grammar, the serializer, the check of a record
// against its line and the early check of the preview.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { EXPECTED, earlyCheck, heldBy, line, parse, readShowcaseFile, recordProblem, serialize, standing } from '../scripts/ownership.mjs'

const GOOD = 'brew-action: {"1479084211": "octomation/brew-action"}\nindexit: {"1230552290": "octopot/indexit"}\nmaintainer: {"325270885": "octomation/maintainer"}\n'

test('parse reads the lines: name, repository id and label', () => {
  const { names, error } = parse(GOOD)
  assert.equal(error, undefined)
  assert.deepEqual([...names], [
    ['brew-action', { id: 1479084211, label: 'octomation/brew-action' }],
    ['indexit', { id: 1230552290, label: 'octopot/indexit' }],
    ['maintainer', { id: 325270885, label: 'octomation/maintainer' }],
  ])
  // An empty file holds no names; one repository may hold several.
  assert.deepEqual([...parse('').names], [])
  assert.equal(parse('a: {"1": "x/y"}\nb: {"1": "x/y"}\n').names.size, 2)
})

test('parse refuses every other form with the line number and the expected form', () => {
  const at = (n) => `ownership.yml:${n}: ${EXPECTED}`
  for (const [text, n] of [
    ['indexit: {"1230552290": "octopot/indexit"}', 1], // no final newline
    [`${GOOD}indexit`, 4],
    ['\n', 1], // a blank line
    ['indexit: {"1": "a/b"}\n\nzeta: {"2": "a/b"}\n', 2],
    ['# names\nindexit: {"1": "a/b"}\n', 1], // a comment
    ['  indexit: {"1": "a/b"}\n', 1], // indentation
    ['indexit: {"1": "a/b"}\r\n', 1], // CRLF
    ['indexit: {"1": "a/b"} \n', 1], // a trailing space
    ['indexit:  {"1": "a/b"}\n', 1],
    ['indexit: {"1":"a/b"}\n', 1], // no space after the colon
    ['indexit: {1: "a/b"}\n', 1], // an id unquoted
    ['indexit: {"0": "a/b"}\n', 1], // not a repository id
    ['indexit: {"01": "a/b"}\n', 1],
    ['indexit: {"9007199254740993": "a/b"}\n', 1], // not a safe integer
    ['indexit: {"1": "a"}\n', 1], // a label that is not owner/repo
    ['indexit: {"1": "a/b/c"}\n', 1],
    ['indexit: {"1": "a/b", "2": "c/d"}\n', 1], // two ids
    ['"indexit": {"1": "a/b"}\n', 1], // a quoted name
    ['Indexit: {"1": "a/b"}\n', 1], // not an installer name
    ['index_it: {"1": "a/b"}\n', 1],
    ['index--it: {"1": "a/b"}\n', 1],
    [`${'a'.repeat(65)}: {"1": "a/b"}\n`, 1],
    ['indexit: {"1": "a/b"}\nother: value\n', 2], // another key
  ]) {
    assert.deepEqual(parse(text), { error: at(n) }, JSON.stringify(text))
  }
})

test('parse refuses lines out of order and a name twice', () => {
  assert.deepEqual(parse('maintainer: {"1": "a/b"}\nindexit: {"2": "c/d"}\n'), { error: 'ownership.yml:2: indexit is out of order; lines are sorted by name' })
  assert.deepEqual(parse('indexit: {"1": "a/b"}\nindexit: {"1": "a/b"}\n'), { error: 'ownership.yml:2: indexit appears twice' })
  assert.deepEqual(parse('a: {"1": "a/b"}\nb: {"1": "a/b"}\na: {"2": "a/b"}\n'), { error: 'ownership.yml:3: a appears twice' })
  // Bytewise: a hyphen sorts before a letter and a digit.
  assert.equal(parse('a-b: {"1": "a/b"}\na0: {"1": "a/b"}\naa: {"1": "a/b"}\n').names.size, 3)
})

test('serialize writes the form parse reads, sorted, and reads back to itself', () => {
  const { names } = parse(GOOD)
  assert.equal(serialize(names), GOOD)
  const shuffled = new Map([...names].reverse())
  shuffled.set('alpha', { id: 7, label: 'acme/alpha' })
  const text = serialize(shuffled)
  assert.equal(text.split('\n')[0], 'alpha: {"7": "acme/alpha"}')
  assert.equal(serialize(parse(text).names), text)
  assert.equal(serialize(new Map()), '')
  assert.equal(line('indexit', { id: 1230552290, label: 'octopot/indexit' }), 'indexit: {"1230552290": "octopot/indexit"}')
})

test('a record agrees with its line; the messages of the check and of publish', () => {
  const { names } = parse(GOOD)
  assert.equal(recordProblem(names, 'indexit', 1230552290), null)
  assert.equal(recordProblem(names, 'indexit', 7), 'repository 7 does not hold indexit; ownership.yml gives it to octopot/indexit (1230552290)')
  assert.equal(recordProblem(names, 'pulse', 7), 'pulse has records but no line in ownership.yml')
  assert.equal(heldBy('indexit', names.get('indexit')), 'indexit is held by octopot/indexit (repository 1230552290) in ownership.yml; choose another name, or a maintainer moves the line')
})

test('the early check: yours, free, held, unreadable', async () => {
  const { names } = parse(GOOD)
  assert.deepEqual(standing(names, { name: 'indexit', id: 1230552290 }), { status: 'yours', message: 'indexit: yours' })
  assert.deepEqual(standing(names, { name: 'pulse', id: 1 }), { status: 'free', message: 'pulse: free, claimed by the first publication; a maintainer can reserve it now' })
  assert.deepEqual(standing(names, { name: 'indexit', id: 1 }), { status: 'held', message: 'indexit: held by octopot/indexit (repository 1230552290)' })
  assert.deepEqual(earlyCheck({ text: GOOD }, 'indexit', '1230552290'), { note: 'indexit: yours' })
  assert.deepEqual(earlyCheck({ text: GOOD }, 'indexit', 1), { refusal: 'indexit: held by octopot/indexit (repository 1230552290)' })
  assert.deepEqual(earlyCheck({ text: 'x' }, 'indexit', 1), { refusal: `ownership.yml:1: ${EXPECTED}` })
  assert.deepEqual(earlyCheck({ unreadable: 'not checked: ownership.yml of acme/install is not readable' }, 'indexit', 1), { warning: 'not checked: ownership.yml of acme/install is not readable' })
  assert.deepEqual(earlyCheck({ missing: 'acme/install: ownership.yml is missing; every showcase holds its names in it' }, 'indexit', 1), { warning: 'acme/install: ownership.yml is missing; every showcase holds its names in it' })

  // The public file without a token, then the API with the token the command has.
  const urls = []
  const ok = (text) => async (url) => (urls.push(url), { ok: true, text: async () => text })
  assert.deepEqual(await readShowcaseFile('acme/install', { fetch: ok(GOOD) }), { text: GOOD })
  assert.deepEqual(urls, ['https://raw.githubusercontent.com/acme/install/HEAD/ownership.yml'])
  const missing = async () => ({ ok: false, status: 404 })
  const offline = async () => {
    throw new Error('offline')
  }
  const rest = async (method, path) => (assert.equal(`${method} ${path}`, 'GET /repos/acme/install/contents/ownership.yml'), { type: 'file', content: Buffer.from(GOOD).toString('base64') })
  assert.deepEqual(await readShowcaseFile('acme/install', { fetch: missing, rest }), { text: GOOD })
  assert.deepEqual(await readShowcaseFile('acme/install', { fetch: offline, rest }), { text: GOOD })
  const unreadable = { unreadable: 'not checked: ownership.yml of acme/install is not readable' }
  assert.deepEqual(await readShowcaseFile('acme/install', { fetch: missing }), unreadable)
  // a 404 of the file while the catalog is readable: missing; a 404 of both: unreadable
  assert.deepEqual(await readShowcaseFile('acme/install', { fetch: missing, rest: async () => null }), unreadable)
  const repoOnly = async (method, path) => (path === '/repos/acme/install' ? { full_name: 'acme/install' } : null)
  assert.deepEqual(await readShowcaseFile('acme/install', { fetch: missing, rest: repoOnly }), { missing: 'acme/install: ownership.yml is missing; every showcase holds its names in it' })
  assert.deepEqual(await readShowcaseFile('acme/install', { fetch: missing, rest: async () => { throw new Error('GET: 403') } }), unreadable)
})
