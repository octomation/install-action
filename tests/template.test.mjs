// The templates of a configuration, read symbolically: what an installer
// writes for every release, and what a release may never decide.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { RefusedError } from '../scripts/artifacts.mjs'
import { evaluate, releaseFields, value } from '../scripts/template.mjs'

const fields = { ...releaseFields('tool'), Os: value('linux'), Arch: value('amd64'), Arm: value(''), Amd64: value('v1'), Binary: value('tool') }
const s = (t, f = fields) => evaluate(t, f, 'archives[0].name_template').s
const refused = (t, re, f = fields) => assert.throws(() => evaluate(t, f, 'archives[0].name_template'), (err) => err instanceof RefusedError && re.test(err.message), t)

test('the release is written out as ${VERSION} and ${TAG}, the rest as it is', () => {
  assert.equal(s('{{ .ProjectName }}_{{ .Version }}_{{ .Os }}_{{ .Arch }}'), 'tool_${VERSION}_linux_amd64')
  assert.equal(s('{{ .ProjectName }}-{{ .Tag }}'), 'tool-${TAG}')
  assert.deepEqual(evaluate('{{ .Tag }}', fields, 'x').dep, ['.Tag'])
  assert.deepEqual(evaluate('{{ .Os }}', fields, 'x').dep, [])
})

test('conditions over what is the same for every release', () => {
  assert.equal(s('{{ .Os }}{{ with .Arm }}v{{ . }}{{ end }}{{ if not (eq .Amd64 "v1") }}{{ .Amd64 }}{{ end }}'), 'linux')
  assert.equal(s('{{ .Os }}{{ with .Amd64 }}{{ if ne . "v1" }}{{ . }}{{ else }}-base{{ end }}{{ end }}'), 'linux-base')
  assert.equal(s('{{ if eq .Os "darwin" }}macOS{{ else if eq .Os "linux" }}Linux{{ else }}{{ .Os }}{{ end }}'), 'Linux')
  assert.equal(s('{{ if and (eq .Os "linux") (or (eq .Arch "386") (eq .Arch "amd64")) }}x86{{ end }}'), 'x86')
  assert.equal(s('{{ with .Arm }}arm{{ else }}none{{ end }}'), 'none')
  assert.equal(s('{{ eq .Arch "arm64" "amd64" }}'), 'true')
})

test('the functions of the list', () => {
  assert.equal(s('{{ title .Os }}-{{ toupper .Arch }}-{{ tolower "ABC" }}'), 'Linux-AMD64-abc')
  assert.equal(s('{{ replace .Arch "amd64" "x86_64" }}'), 'x86_64')
  assert.equal(s('{{ .Arch | replace "amd64" "x86_64" }}'), 'amd64', 'piped last, as Go passes it: ReplaceAll("amd64", "x86_64", .Arch)')
  assert.equal(s('{{ trimprefix .Arch "amd" }}{{ trimsuffix "linux-x" "-x" }}{{ trim "  a  " }}'), '64linuxa')
  assert.equal(s('{{ .Os | title }}'), 'Linux')
})

// what cases.Title(language.English) of golang.org/x/text v0.44.0, the one
// GoReleaser v2.20.3 links, gives for one word of ASCII letters and digits,
// established with a Go program on that module
test('title is GoReleaser\'s for one plain word, and refuses anything else', () => {
  const cases = { linux: 'Linux', arm64: 'Arm64', macOS: 'Macos', 386: '386', '2nd': '2Nd', '386sx': '386Sx', ARM: 'Arm', v1: 'V1', a1b: 'A1b', '1a1b': '1A1b', '12AB3cd': '12Ab3cd', X: 'X' }
  for (const [w, want] of Object.entries(cases)) assert.equal(s(`{{ title "${w}" }}`), want, w)
  for (const w of ['a.b', 'x86_64', 'hello world', 'v8.0', 'ab-cd', "it's", 'été', '']) {
    refused(`{{ title "${w}" }}`, /title takes .*; the action title-cases a single word of ASCII letters and digits/)
  }
})

test('text, comments and the trim markers', () => {
  assert.equal(s('a {{- /* note */ -}} b'), 'ab')
  assert.equal(s('a  {{- .Os -}}  b'), 'alinuxb')
  assert.equal(s('{{/* only */}}x'), 'x')
  assert.equal(s('a {{ "-1" }}'), 'a -1')
  assert.equal(s('{{ `raw}}` }}'), 'raw}}')
})

test('a literal that equals the version stays a literal; .Tag and .Version are told apart', () => {
  assert.equal(s('tool_1.2.3_{{ .Version }}'), 'tool_1.2.3_${VERSION}')
  assert.equal(s('{{ .Tag }}_{{ .Version }}'), '${TAG}_${VERSION}')
})

test('what the release decides is refused, in every branch, taken or not', () => {
  refused('{{ if eq .Version "1.2.3" }}a{{ end }}', /\{\{ if eq \.Version "1\.2\.3" \}\}: eq takes \.Version, which differs per release/)
  refused('{{ if .Tag }}a{{ end }}', /a condition over \.Tag, which differs per release/)
  refused('{{ with .Version }}{{ . }}{{ end }}', /a condition over \.Version/)
  refused('{{ tolower .Tag }}', /tolower takes \.Tag/)
  refused('{{ .Version | trimprefix "v" }}', /trimprefix takes \.Version/)
  refused('{{ if eq .Os "windows" }}{{ replace .Version "." "_" }}{{ end }}', /replace takes \.Version/, { ...fields })
  // the indirect one: a binary named after the version, compared by name
  const indirect = { ...fields, Binary: value('tool-${VERSION}', ['.Binary (builds[0].binary holds .Version)']) }
  refused('{{ if eq .Binary "tool-1.2.3" }}a{{ end }}', /eq takes \.Binary \(builds\[0\]\.binary holds \.Version\), which differs per release/, indirect)
  assert.equal(s('{{ .Binary }}_x', indirect), 'tool-${VERSION}_x', 'written out, it is fine')
})

test('fields, functions and actions outside the list are refused by name', () => {
  refused('{{ .Env.GITHUB_TOKEN }}', /\{\{ \.Env\.GITHUB_TOKEN \}\}: \.Env\.GITHUB_TOKEN, which the action does not read/)
  refused('{{ .RawVersion }}', /\.RawVersion, which the action does not read/)
  refused('{{ .Major }}.{{ .Minor }}', /\.Major/)
  refused('{{ .Commit }}', /\.Commit/)
  refused('{{ $x := .Os }}{{ $x }}', /the variable \$x/)
  refused('{{ .Var.channel }}', /\.Var\.channel/)
  refused('{{ printf "%s" .Os }}', /the function printf/)
  refused('{{ envOrDefault "X" "y" }}', /the function envOrDefault/)
  refused('{{ range .Os }}{{ end }}', /range/)
  refused('{{ template "x" }}', /template/)
  refused('{{ if eq .Arm 7 }}{{ end }}', /the number 7/)
  refused('{{ .Os ', /closing \}\}/)
  refused('{{ if eq .Os "linux" }}', /if without its end/)
  // in a branch no release takes
  refused('{{ if eq .Os "plan9" }}{{ .Env.X }}{{ end }}', /\.Env\.X/)
  refused('{{ with .Arm }}{{ .RawVersion }}{{ end }}', /\.RawVersion/)
  refused('{{ if eq .Os "linux" }}a{{ else }}{{ .Date }}{{ end }}', /\.Date/)
})

test('a field GoReleaser does not set at a site is refused there', () => {
  assert.throws(() => evaluate('{{ .Os }}_checksums.txt', releaseFields('tool'), 'checksum.name_template'), /\.Os is not set in checksum\.name_template/)
  assert.throws(() => evaluate('{{ .Binary }}', { ...releaseFields('tool'), Os: value('linux') }, 'builds[0].binary'), /\.Binary is not set in builds\[\]\.binary/)
})

test('what an installer cannot write is refused', () => {
  refused('tool$x', /text with \$/)
  refused('{{ "a$b" }}', /holds \$/)
})
