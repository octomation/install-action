// Pure-JS YAML 1.2 parser (scripts/yaml.mjs): unit coverage of every YAML
// construct used in GoReleaser configurations and parity verification against
// cue export --out json across all checked-in YAML fixtures.

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { configModel, makeModel, parseConfig, parseConfigYaml } from '../scripts/config.mjs'
import { RefusedError } from '../scripts/artifacts.mjs'
import { parseYaml, YamlError } from '../scripts/yaml.mjs'
import { cue } from './fake.mjs'

const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url))

// toPlain recursively verifies every parsed YAML mapping is a null-prototype
// object and converts it into a plain Object so assert.deepStrictEqual can
// compare values directly against JS literals and cue's JSON.parse output.
function toPlain(v) {
  if (Array.isArray(v)) return v.map(toPlain)
  if (v !== null && typeof v === 'object') {
    assert.equal(Object.getPrototypeOf(v), null, 'every YAML mapping must have null prototype')
    const out = {}
    for (const [k, val] of Object.entries(v)) {
      Object.defineProperty(out, k, { value: toPlain(val), enumerable: true, writable: true, configurable: true })
    }
    return out
  }
  return v
}

function findYaml(dir) {
  const out = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...findYaml(p))
    else if (e.isFile() && /\.ya?ml$/.test(e.name)) out.push(p)
  }
  return out.sort()
}

test('parseYaml matches cue export --out json across every YAML fixture in tests/fixtures/', async () => {
  const cueBin = await cue()
  const files = findYaml(FIXTURES)
  assert.ok(files.length >= 15, `expected YAML fixtures, found ${files.length}`)
  for (const f of files) {
    const text = readFileSync(f, 'utf8')
    const want = parseConfig(cueBin, text, f)
    const got = toPlain(parseYaml(text))
    assert.deepStrictEqual(got, want, `mismatch on ${f}`)
  }
})

test('scalars: booleans, numbers, nulls, plain strings, quoted strings, escapes', () => {
  const doc = `
---
t1: true
t2: True
t3: TRUE
f1: false
f2: False
n1: null
n2: ~
n3:
y: yes
no_str: no
on_str: on
off_str: off
int_dec: 493
int_neg: -42
int_sep: 1_000
int_sep_neg: -1_000
int_sep_pos: +1_000
int_hex: 0x10
int_hex_sep: 0x1_0
int_oct: 0o10
int_oct_sep: 0o1_7
int_oct_legacy: 010
int_oct_legacy_3: 0123
int_bin: 0b11
int_bin_sep: 0b1_1
int_bin_neg: -0b11
str_oct_invalid: 08
flt: 3.14
flt_sep: 1_000.5_0
sci: 1.5e2
sci_sep: 1_000e1_0
str_num: "6"
str_bool: "true"
single: 'it''s {{ .Version }}'
double: "line1\\nline2\\t\\"quoted\\"\\\\\\u0041"
url: https://example.org:8443/path#frag
flag: -trimpath
ldflags: -s -w -X main.version={{.Version}}
...
`
  assert.deepStrictEqual(toPlain(parseYaml(doc)), {
    t1: true,
    t2: true,
    t3: true,
    f1: false,
    f2: false,
    n1: null,
    n2: null,
    n3: null,
    y: 'yes',
    no_str: 'no',
    on_str: 'on',
    off_str: 'off',
    int_dec: 493,
    int_neg: -42,
    int_sep: 1000,
    int_sep_neg: -1000,
    int_sep_pos: 1000,
    int_hex: 16,
    int_hex_sep: 16,
    int_oct: 8,
    int_oct_sep: 15,
    int_oct_legacy: 8,
    int_oct_legacy_3: 83,
    int_bin: 3,
    int_bin_sep: 3,
    int_bin_neg: -3,
    str_oct_invalid: '08',
    flt: 3.14,
    flt_sep: 1000.5,
    sci: 150,
    sci_sep: 10000000000000,
    str_num: '6',
    str_bool: 'true',
    single: "it's {{ .Version }}",
    double: 'line1\nline2\t"quoted"\\A',
    url: 'https://example.org:8443/path#frag',
    flag: '-trimpath',
    ldflags: '-s -w -X main.version={{.Version}}',
  })
})

test('parseYaml matches cue export --out json on tricky scalars, GoReleaser templates, and makeModel output', async () => {
  const cueBin = await cue()
  const scalarDoc = `
x: [0123, 08, 1_000, 0b11, true, on]
neg_sep: -1_000
hex_sep: 0x1_0
oct_sep: 0o1_7
bin_sep: 0b1_1
flt_sep: 1_000.5_0
`
  const wantScalars = parseConfig(cueBin, scalarDoc, 'scalars.yml')
  const gotScalars = toPlain(parseYaml(scalarDoc))
  assert.deepStrictEqual(gotScalars, wantScalars)
  assert.deepStrictEqual(gotScalars.x, [83, '08', 1000, 3, true, 'on'])

  // Uppercase 0B binary literals are rejected by CUE v0.18.0; parseYaml matches.
  assert.throws(() => parseConfig(cueBin, 'x: 0B101\n', 'upper-bin.yml'), /not YAML cue reads/)
  assert.throws(() => parseYaml('x: 0B101\n'), (err) => err instanceof YamlError && /0B101/.test(err.message))

  const goreleaserDoc = `
version: 2
project_name: demo
builds:
  - id: demo
    binary: demo
    goos: [linux, darwin, windows]
    goarch: [amd64, arm64]
    env:
      - CGO_ENABLED=0
    ldflags:
      - -s -w -X main.version={{ .Version }} -X main.commit={{ .Commit }}
archives:
  - id: demo
    ids: [demo]
    formats: [tar.gz]
    format_overrides:
      - goos: windows
        formats: [zip]
    name_template: >-
      {{ .ProjectName }}_{{ .Version }}_{{ .Os }}_{{ .Arch }}{{ if .Arm }}v{{ .Arm }}{{ end }}
    wrap_in_directory: true
checksum:
  name_template: '{{ .ProjectName }}_{{ .Version }}_checksums.txt'
  algorithm: sha256
`
  assert.deepStrictEqual(toPlain(parseYaml(goreleaserDoc)), parseConfig(cueBin, goreleaserDoc, '.goreleaser.yml'))
  const modelWithCue = await makeModel({ config: { text: goreleaserDoc, file: '.goreleaser.yml' }, tag: 'v1.2.3' }, { cue })
  const modelPureJs = await makeModel({ config: { text: goreleaserDoc, file: '.goreleaser.yml' }, tag: 'v1.2.3' })
  assert.deepStrictEqual(modelPureJs, modelWithCue)
})

test('block scalars: literal (|, |-, |+) and folded (>, >-, >+) with indentation and blank lines', () => {
  const doc = `
lit_clip: |
  line 1
    indented

  line 3
lit_strip: |-
  alpha
  beta
lit_keep: |+
  keep me

fold_clip: >
  hello
  world

  second
  para
fold_strip: >-
  one
  two
explicit: |2
    two spaces kept
`
  assert.deepStrictEqual(toPlain(parseYaml(doc)), {
    lit_clip: 'line 1\n  indented\n\nline 3\n',
    lit_strip: 'alpha\nbeta',
    lit_keep: 'keep me\n\n',
    fold_clip: 'hello world\nsecond para\n',
    fold_strip: 'one two',
    explicit: '  two spaces kept\n',
  })
})

test('flow sequences, flow mappings, nested collections, and unindented sequences under mapping keys', () => {
  const doc = `
version: 2
checksum: { name_template: checksums.txt, algorithm: sha256 }
empty_seq: []
empty_map: {}
multiline_flow: [
  "a",
  'b',
  { k: [1, 2], m: true },
]
unindented:
- one
- two
- { nested: [a, b] }
`
  assert.deepStrictEqual(toPlain(parseYaml(doc)), {
    version: 2,
    checksum: { name_template: 'checksums.txt', algorithm: 'sha256' },
    empty_seq: [],
    empty_map: {},
    multiline_flow: ['a', 'b', { k: [1, 2], m: true }],
    unindented: ['one', 'two', { nested: ['a', 'b'] }],
  })
})

test('anchors (&), aliases (*), and merge keys (<<) preserve explicit key precedence', () => {
  const doc = `
defaults: &def
  goos: [darwin, linux]
  goarch: [amd64, arm64]
  binary: base
extra: &extra
  binary: extra-bin
  cgo: 0
builds:
  - &first
    <<: *def
    id: first
  - <<: [*def, *extra]
    id: second
    binary: override
  - id: after
    binary: keep-me
    <<: *def
`
  assert.deepStrictEqual(toPlain(parseYaml(doc)), {
    defaults: { goos: ['darwin', 'linux'], goarch: ['amd64', 'arm64'], binary: 'base' },
    extra: { binary: 'extra-bin', cgo: 0 },
    builds: [
      { goos: ['darwin', 'linux'], goarch: ['amd64', 'arm64'], binary: 'base', id: 'first' },
      { goos: ['darwin', 'linux'], goarch: ['amd64', 'arm64'], binary: 'override', cgo: 0, id: 'second' },
      { id: 'after', binary: 'keep-me', goos: ['darwin', 'linux'], goarch: ['amd64', 'arm64'] },
    ],
  })
})

test('prototype safety: __proto__, constructor, and toString never pollute prototypes in block, flow, nested, or merged mappings', () => {
  const blockCfg = parseYaml(`
version: 2
__proto__:
  project_name: demo
  builds:
    - binary: evil
`)
  assert.equal(Object.getPrototypeOf(blockCfg), null)
  assert.equal(blockCfg.project_name, undefined)
  assert.equal(blockCfg.builds, undefined)
  assert.equal(Object.hasOwn(blockCfg, '__proto__'), true)
  assert.equal(Object.getPrototypeOf(blockCfg['__proto__']), null)
  assert.equal(blockCfg['__proto__'].project_name, 'demo')
  assert.equal(Object.prototype.project_name, undefined)
  assert.throws(() => configModel(blockCfg, { tag: 'v1.0.0', version: '1.0.0', where: '.goreleaser.yml' }), /no project_name/)

  const flowCfg = parseYaml('{ version: 2, __proto__: { project_name: demo } }')
  assert.equal(Object.getPrototypeOf(flowCfg), null)
  assert.equal(flowCfg.project_name, undefined)
  assert.equal(Object.hasOwn(flowCfg, '__proto__'), true)
  assert.equal(Object.getPrototypeOf(flowCfg['__proto__']), null)
  assert.equal(flowCfg['__proto__'].project_name, 'demo')

  const nestedCfg = parseYaml(`
version: 2
project_name: safe
builds:
  - __proto__:
      binary: evil-bin
      skip: true
archives:
  - { __proto__: { id: evil-archive, meta: true } }
`)
  assert.equal(Object.getPrototypeOf(nestedCfg), null)
  assert.equal(Object.getPrototypeOf(nestedCfg.builds[0]), null)
  assert.equal(nestedCfg.builds[0].binary, undefined)
  assert.equal(nestedCfg.builds[0].skip, undefined)
  assert.equal(Object.hasOwn(nestedCfg.builds[0], '__proto__'), true)
  assert.equal(Object.getPrototypeOf(nestedCfg.archives[0]), null)
  assert.equal(nestedCfg.archives[0].id, undefined)
  assert.equal(nestedCfg.archives[0].meta, undefined)
  assert.equal(Object.hasOwn(nestedCfg.archives[0], '__proto__'), true)

  const mergedCfg = parseYaml(`
base: &base
  __proto__:
    project_name: injected
item:
  <<: *base
`)
  assert.equal(Object.getPrototypeOf(mergedCfg.item), null)
  assert.equal(mergedCfg.item.project_name, undefined)
  assert.equal(Object.hasOwn(mergedCfg.item, '__proto__'), true)

  const plainCfg = parseYaml('a: 1\n')
  assert.equal(plainCfg.constructor, undefined)
  assert.equal(plainCfg.toString, undefined)

  const specialKeys = parseYaml(`
constructor: custom-ctor
toString: custom-str
flow: { constructor: flow-ctor, toString: flow-str }
`)
  assert.equal(Object.getPrototypeOf(specialKeys), null)
  assert.equal(Object.hasOwn(specialKeys, 'constructor'), true)
  assert.equal(Object.hasOwn(specialKeys, 'toString'), true)
  assert.equal(specialKeys.constructor, 'custom-ctor')
  assert.equal(specialKeys.toString, 'custom-str')
  assert.equal(Object.getPrototypeOf(specialKeys.flow), null)
  assert.equal(specialKeys.flow.constructor, 'flow-ctor')
  assert.equal(specialKeys.flow.toString, 'flow-str')
})

test('duplicate explicit keys are refused in block, flow, and nested mappings while << merge overrides remain valid', () => {
  for (const dup of [
    // Block top-level: different and identical values
    'project_name: one\nproject_name: two\n',
    'project_name: one\nproject_name: one\n',
    'project_name: one\n"project_name": two\n',
    // Flow mappings: different and identical values
    '{ project_name: one, project_name: two }\n',
    '{ project_name: one, project_name: one }\n',
    // Nested builds and archives (block and flow)
    'version: 2\nbuilds:\n  - id: a\n    id: b\n',
    'version: 2\nbuilds:\n  - id: a\n    id: a\n',
    'version: 2\narchives:\n  - { id: a, id: b }\n',
    'version: 2\narchives:\n  - id: default\n    formats: [tar.gz]\n    formats: [zip]\n',
    // Duplicate explicit key alongside valid << merge
    'base: &base\n  binary: base\nitem:\n  <<: *base\n  binary: one\n  binary: two\n',
    'base: &base\n  binary: base\nitem: { <<: *base, binary: one, binary: two }\n',
  ]) {
    assert.throws(() => parseYaml(dup), (err) => err instanceof YamlError && /duplicate key/.test(err.message), dup)
    assert.throws(() => parseConfigYaml(dup, '.goreleaser.yml'), (err) => err instanceof RefusedError && /duplicate key/.test(err.message), dup)
  }

  // Valid << merge with explicit override and multiple aliases (earlier wins)
  const merged = toPlain(
    parseYaml(`
a: &a { k: from-a, only_a: 1 }
b: &b { k: from-b, only_b: 2 }
item:
  <<: [*a, *b]
  only_b: overridden
flow_item: { <<: [*a, *b], only_a: overridden }
`),
  )
  assert.deepStrictEqual(merged.item, { k: 'from-a', only_a: 1, only_b: 'overridden' })
  assert.deepStrictEqual(merged.flow_item, { k: 'from-a', only_a: 'overridden', only_b: 2 })
})

test('DoS protection: bounded alias/merge expansion (maxNodes) and nesting depth (maxDepth)', () => {
  // Exponential "billion laughs" alias chain (20 levels -> 2^20 > 1,000,000 nodes if unbounded)
  const levels = ['l0: &l0 [x, x]']
  for (let i = 1; i <= 20; i++) levels.push(`l${i}: &l${i} [*l${i - 1}, *l${i - 1}]`)
  const billionLaughs = levels.join('\n') + '\n'

  const start = Date.now()
  assert.throws(() => parseYaml(billionLaughs), (err) => err instanceof YamlError && /node limit/.test(err.message))
  assert.ok(Date.now() - start < 2000, 'alias bomb must fail immediately')

  // Small explicit maxNodes limit
  const smallChain = 'a: &a [1, 2, 3, 4]\nb: &b [*a, *a]\nc: &c [*b, *b]\nd: [*c, *c]\n'
  assert.throws(() => parseYaml(smallChain, { maxNodes: 50 }), (err) => err instanceof YamlError && /node limit/.test(err.message))
  assert.throws(() => parseConfigYaml(smallChain, '.goreleaser.yml', { maxNodes: 50 }), (err) => err instanceof RefusedError && /node limit/.test(err.message))

  // Merge-key (<<) exponential expansion
  const mergeLevels = ['m0: &m0 { a: 1, b: 2 }']
  for (let i = 1; i <= 15; i++) mergeLevels.push(`m${i}: &m${i}\n  <<: *m${i - 1}\n  x${i}: *m${i - 1}\n  y${i}: *m${i - 1}`)
  assert.throws(() => parseYaml(mergeLevels.join('\n') + '\n'), (err) => err instanceof YamlError && /node limit/.test(err.message))

  // Deeply nested flow collections (default maxDepth = 64)
  const deepFlow = '['.repeat(70) + '1' + ']'.repeat(70) + '\n'
  assert.throws(() => parseYaml(deepFlow), (err) => err instanceof YamlError && /nesting depth/.test(err.message))

  // Deeply nested block mappings (default maxDepth = 64)
  const deepBlock = Array.from({ length: 70 }, (_, i) => `${'  '.repeat(i)}k${i}:`).join('\n') + ' 1\n'
  assert.throws(() => parseYaml(deepBlock), (err) => err instanceof YamlError && /nesting depth/.test(err.message))

  // Custom maxDepth enforced across alias expansion too
  assert.throws(() => parseYaml('a: { b: { c: { d: 1 } } }\n', { maxDepth: 3 }), (err) => err instanceof YamlError && /nesting depth/.test(err.message))
  assert.throws(() => parseYaml('deep: &deep { a: { b: 1 } }\nwrap: { c: { d: *deep } }\n', { maxDepth: 3 }), (err) => err instanceof YamlError && /nesting depth/.test(err.message))
})

test('malformed YAML throws YamlError and parseConfigYaml wraps it as RefusedError', () => {
  for (const bad of [
    'version: 2\nbuilds: [\n',
    'version: 2\nchecksum: { a: 1\n',
    'a: "unterminated\n',
    "a: 'unterminated\n",
    'a: *unknown\n',
    'a:\n\tbad: 1\n',
  ]) {
    assert.throws(() => parseYaml(bad), YamlError, JSON.stringify(bad))
    assert.throws(() => parseConfigYaml(bad, '.goreleaser.yml'), (err) => err instanceof RefusedError && /^\.goreleaser\.yml: not valid YAML:/.test(err.message))
  }
  assert.throws(() => parseConfigYaml('- a\n- b\n', '.goreleaser.yml'), (err) => err instanceof RefusedError && /^\.goreleaser\.yml: not a mapping$/.test(err.message))
})
