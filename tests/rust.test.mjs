// The builds of Rust (builder: rust): the targets as GoReleaser parses
// them, the real run of tests/fixtures/matrix/rust read from its
// config.yaml and from the bare configuration, what GoReleaser refuses for
// such a build, what the installer cannot tell apart, and the publication
// of lifeosm/harness v0.2.3 into an empty showcase, which its check
// passes. A fresh GoReleaser run of the matrix case is opt-in:
// INSTALL_ACTION_RUST=1 with cargo and rustup on PATH, since GoReleaser
// adds the targets to the toolchain (rustup target add).

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { readDist, RefusedError } from '../scripts/artifacts.mjs'
import { checkCatalog } from '../scripts/check.mjs'
import { artifactsOf, makeModel, parseConfig, parseRustTarget, RUST_DEFAULT_TARGETS, RUST_TARGETS, stripGlibc } from '../scripts/config.mjs'
import { readInstaller, render } from '../scripts/installer.mjs'
import { link } from '../scripts/link.mjs'
import { offlineClients } from '../scripts/offline.mjs'
import { publish } from '../scripts/publish.mjs'
import { cue, scratch } from './fake.mjs'
import { PUBLISHER } from './hub.mjs'

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url))
const CASE = join(FIXTURES, 'matrix', 'rust')
const DIST = join(CASE, 'dist')
const CONFIG = readFileSync(join(CASE, 'goreleaser.yml'), 'utf8')
const RUST = join(FIXTURES, 'rust')

const refused = async (promise, re) => assert.rejects(promise, (err) => err instanceof RefusedError && re.test(err.message), String(re))
const preview = (text, ids = [], tag = 'v1.2.3') => makeModel({ config: { text, file: '.goreleaser.yml' }, tag }, { ids, cue })
const platforms = async (text, ids) => (await preview(text, ids)).platforms.map((p) => [p.platform, p.file, p.binaries.join(' ')])

// a configuration of one Rust build and one archive
const one = ({ build = '', archive = '', targets = '[ aarch64-apple-darwin, x86_64-apple-darwin ]' } = {}) => `version: 2
project_name: rusty
builds:
  - id: rusty
    builder: rust
    targets: ${targets}
${build}archives:
  - id: rusty
${archive}checksum:
  name_template: checksums.txt
`

test('the targets: the list of GoReleaser, parsed as GoReleaser parses them', () => {
  const kept = readFileSync(join(RUST, 'all_targets.txt'), 'utf8').split('\n').filter(Boolean)
  assert.deepEqual([...RUST_TARGETS].sort(), [...kept].sort())
  for (const t of RUST_DEFAULT_TARGETS) assert.ok(RUST_TARGETS.includes(t), t)
  const want = {
    'aarch64-apple-darwin': ['darwin', 'arm64', undefined, ''],
    'aarch64-pc-windows-gnullvm': ['windows', 'arm64', undefined, 'gnullvm'],
    'aarch64-pc-windows-msvc': ['windows', 'arm64', undefined, 'msvc'],
    'aarch64-unknown-linux-gnu': ['linux', 'arm64', undefined, 'gnu'],
    'aarch64-unknown-linux-musl': ['linux', 'arm64', undefined, 'musl'],
    'arm-unknown-linux-gnueabi': ['linux', 'arm', '6', 'gnueabi'],
    'arm-unknown-linux-gnueabihf': ['linux', 'arm', '6', 'gnueabihf'],
    'armv7-unknown-linux-gnueabihf': ['linux', 'arm', '7', 'gnueabihf'],
    'arm-unknown-linux-musleabihf': ['linux', 'arm', '6', 'musleabihf'],
    'armv7-unknown-linux-musleabihf': ['linux', 'arm', '7', 'musleabihf'],
    'i686-pc-windows-gnu': ['windows', '386', undefined, 'gnu'],
    'i686-pc-windows-msvc': ['windows', '386', undefined, 'msvc'],
    'i686-unknown-linux-gnu': ['linux', '386', undefined, 'gnu'],
    'loongarch64-unknown-linux-gnu': ['linux', 'loong64', undefined, 'gnu'],
    'loongarch64-unknown-linux-musl': ['linux', 'loong64', undefined, 'musl'],
    'powerpc-unknown-linux-gnu': ['linux', 'ppc', undefined, 'gnu'],
    'powerpc64-unknown-linux-gnu': ['linux', 'ppc64', undefined, 'gnu'],
    'powerpc64le-unknown-linux-gnu': ['linux', 'ppc64le', undefined, 'gnu'],
    'riscv64gc-unknown-linux-gnu': ['linux', 'riscv64', undefined, 'gnu'],
    'riscv64gc-unknown-linux-musl': ['linux', 'riscv64', undefined, 'musl'],
    's390x-unknown-linux-gnu': ['linux', 's390x', undefined, 'gnu'],
    'x86_64-apple-darwin': ['darwin', 'amd64', undefined, ''],
    'x86_64-pc-windows-gnu': ['windows', 'amd64', undefined, 'gnu'],
    'x86_64-pc-windows-msvc': ['windows', 'amd64', undefined, 'msvc'],
    'x86_64-unknown-freebsd': ['freebsd', 'amd64', undefined, ''],
    'x86_64-unknown-illumos': ['illumos', 'amd64', undefined, ''],
    'x86_64-unknown-linux-gnu': ['linux', 'amd64', undefined, 'gnu'],
    'x86_64-unknown-linux-musl': ['linux', 'amd64', undefined, 'musl'],
    'x86_64-unknown-netbsd': ['netbsd', 'amd64', undefined, ''],
  }
  assert.deepEqual(Object.keys(want).sort(), [...RUST_TARGETS].sort())
  for (const [t, [goos, goarch, goarm, rustAbi]] of Object.entries(want)) {
    const a = parseRustTarget(t, 'k')
    assert.deepEqual([a.goos, a.goarch, a.goarm, a.rustAbi, a.target, a.builder], [goos, goarch, goarm, rustAbi, t, 'rust'], t)
  }
  // a glibc version: of gnu only, not of gnullvm
  assert.equal(stripGlibc('x86_64-unknown-linux-gnu.2.17'), 'x86_64-unknown-linux-gnu')
  assert.equal(stripGlibc('arm-unknown-linux-gnueabihf.2.28'), 'arm-unknown-linux-gnueabihf')
  assert.equal(stripGlibc('aarch64-pc-windows-gnullvm.2.17'), 'aarch64-pc-windows-gnullvm.2.17')
  assert.equal(stripGlibc('x86_64-unknown-linux-musl.1.2'), 'x86_64-unknown-linux-musl.1.2')
  assert.deepEqual(parseRustTarget('x86_64-unknown-linux-gnu.2.17', 'k').rustAbi, 'gnu')
  assert.throws(() => parseRustTarget('aarch64-pc-windows-gnullvm.2.17', 'k'), /k: aarch64-pc-windows-gnullvm\.2\.17 is not a Rust target GoReleaser v2\.20\.3 builds/)
  assert.throws(() => parseRustTarget('wasm32-unknown-unknown', 'k'), /is not a Rust target/)
})

test('the matrix: the real run passes the witness, and the bare configuration gives its model', async () => {
  const built = await makeModel(readDist(DIST), { ids: [], cue, allowSnapshot: true })
  const { commit: _c, snapshot: _s, ...fromDist } = built
  assert.deepEqual(fromDist.platforms, [
    { platform: 'darwin/amd64', file: 'rusty_${VERSION}_darwin-amd64.tar.gz', format: 'tar.gz', binaries: ['rusty'], wrap: '', id: 'rusty' },
    { platform: 'darwin/arm64', file: 'rusty_${VERSION}_darwin-arm64.tar.gz', format: 'tar.gz', binaries: ['rusty'], wrap: '', id: 'rusty' },
  ])
  assert.equal(fromDist.checksum, 'checksums.txt')
  // the bare configuration against the same witness
  const bare = await makeModel({ ...readDist(DIST), config: { text: CONFIG, file: '.goreleaser.yml' } }, { ids: [], cue, allowSnapshot: true })
  assert.deepEqual(bare, built)
  // the installer of that model installs both Macs, nothing else
  const script = render(built, { repository: 'acme/rusty', name: 'rusty', since: 'v1.2.3' })
  assert.deepEqual(readInstaller(script).platforms.map((p) => p.platform), ['darwin/amd64', 'darwin/arm64'])
})

test('the defaults: the five targets of GoReleaser, named as a Go build would be', async () => {
  const text = `version: 2\nproject_name: rusty\nbuilds:\n  - builder: rust\n`
  assert.deepEqual(await platforms(text), [
    ['darwin/amd64', 'rusty_${VERSION}_darwin_amd64.tar.gz', 'rusty'],
    ['darwin/arm64', 'rusty_${VERSION}_darwin_arm64.tar.gz', 'rusty'],
    ['linux/amd64', 'rusty_${VERSION}_linux_amd64.tar.gz', 'rusty'],
    ['linux/arm64', 'rusty_${VERSION}_linux_arm64.tar.gz', 'rusty'],
    ['windows/amd64', 'rusty_${VERSION}_windows_amd64.tar.gz', 'rusty.exe'],
  ])
  // GOARM in the default name, as of a Go build
  assert.deepEqual(await platforms(`${text}    targets: [ arm-unknown-linux-gnueabihf, armv7-unknown-linux-musleabihf ]\n`), [
    ['linux/armv6', 'rusty_${VERSION}_linux_armv6.tar.gz', 'rusty'],
    ['linux/armv7', 'rusty_${VERSION}_linux_armv7.tar.gz', 'rusty'],
  ])
  // uploaded binaries, the extension of windows
  assert.deepEqual(await platforms(one({ targets: '[ x86_64-pc-windows-msvc, x86_64-unknown-linux-musl ]', archive: '    formats: [ binary ]\n' })), [
    ['linux/amd64', 'rusty_${VERSION}_linux_amd64', 'rusty'],
    ['windows/amd64', 'rusty_${VERSION}_windows_amd64.exe', 'rusty.exe'],
  ])
})

test('the keys GoReleaser refuses for builder rust are refused, as it counts them', async () => {
  const build = (s) => preview(one({ build: `    ${s}\n` }))
  for (const [s, re] of [
    ['ldflags: [ -s ]', /builds\[0\]\.ldflags: GoReleaser refuses it for builder rust$/],
    ['ldflags: ""', /builds\[0\]\.ldflags: GoReleaser refuses it/],
    ['asmflags: ""', /builds\[0\]\.asmflags: GoReleaser refuses it/],
    ['tags: [ netgo ]', /builds\[0\]\.tags: GoReleaser refuses it/],
    ['tags: netgo', /builds\[0\]\.tags: GoReleaser refuses it/],
    ['goos: [ linux ]', /builds\[0\]\.goos: GoReleaser refuses the go\* keys for builder rust; list the targets to build in targets$/],
    ['goarch: [ amd64 ]', /builds\[0\]\.goarch: GoReleaser refuses the go\* keys/],
    ['goamd64: [ v3 ]', /builds\[0\]\.goamd64: GoReleaser refuses the go\* keys/],
    ['goriscv64: [ rva22u64 ]', /builds\[0\]\.goriscv64: GoReleaser refuses the go\* keys/],
    ['go386: [ softfloat ]', /builds\[0\]\.go386: GoReleaser refuses the go\* keys/],
    ['goarm: [ "7" ]', /builds\[0\]\.goarm: GoReleaser refuses the go\* keys/],
    ['goarm64: [ v9.0 ]', /builds\[0\]\.goarm64: GoReleaser refuses the go\* keys/],
    ['gomips: [ softfloat ]', /builds\[0\]\.gomips: GoReleaser refuses the go\* keys/],
    ['goppc64: [ power9 ]', /builds\[0\]\.goppc64: GoReleaser refuses the go\* keys/],
    ['asmflags: [ -trimpath ]', /builds\[0\]\.asmflags: GoReleaser refuses it/],
    ['ignore: [ { goos: linux } ]', /builds\[0\]\.ignore: GoReleaser refuses it for builder rust; list the targets/],
    ['buildmode: pie', /builds\[0\]\.buildmode: GoReleaser refuses it/],
    ['overrides: [ { goos: linux, goarch: amd64 } ]', /builds\[0\]\.overrides: GoReleaser refuses it/],
    ['main: .', /builds\[0\]\.main: GoReleaser refuses main for builder rust; a Rust build reads Cargo\.toml in dir$/],
    ['main: ./cmd/rusty', /builds\[0\]\.main: GoReleaser refuses main/],
  ]) {
    await refused(build(s), re)
  }
  // what GoReleaser lets through
  for (const s of ['ldflags: []', 'tags: "  "', 'tags: []', 'buildmode: ""', 'goos: []', 'main: ""', 'ignore: []', 'flags: [ --release, --locked ]', 'command: build', 'dir: .', 'tool: cargo']) {
    assert.equal((await build(s)).platforms.length, 2, s)
  }
  // main: . is the value of the configuration GoReleaser wrote to dist,
  // and of no other: the same text, not read from a dist, is refused
  const resolved = readDist(DIST)
  assert.equal(resolved.config.resolved, true)
  assert.match(resolved.config.text, /^    main: \.$/m)
  await refused(makeModel({ ...resolved, config: { text: resolved.config.text, file: '.goreleaser.yml' } }, { ids: [], cue, allowSnapshot: true }), /builds\[0\]\.main: GoReleaser refuses main/)
  // the builders the action does not read
  await refused(preview(one().replace('builder: rust', 'builder: zig')), /^\.goreleaser\.yml: builds\[0\]\.builder: zig; the action reads the builds of Go and Rust$/)
})

test('a target GoReleaser does not build is refused, named by its key', async () => {
  await refused(preview(one({ targets: '[ aarch64-apple-darwin, wasm32-unknown-unknown ]' })), /^\.goreleaser\.yml: builds\[0\]\.targets\[1\]: wasm32-unknown-unknown is not a Rust target GoReleaser v2\.20\.3 builds$/)
  // a glibc version is a target GoReleaser builds; its binary installs on linux/amd64
  assert.deepEqual(await platforms(one({ targets: '[ x86_64-unknown-linux-gnu.2.17 ]' })), [['linux/amd64', 'rusty_${VERSION}_linux_amd64.tar.gz', 'rusty']])
})

test('what the installer cannot tell apart is refused in an archive it takes, and blocks no other', async () => {
  // gnu and musl of one platform in one archive
  const both = one({ targets: '[ x86_64-unknown-linux-gnu, x86_64-unknown-linux-musl ]', archive: '    name_template: "{{ .ProjectName }}_{{ .Os }}_{{ .Arch }}_{{ .Binary }}"\n' })
  await refused(preview(both), /^\.goreleaser\.yml: archives\[0\]: the targets x86_64-unknown-linux-gnu and x86_64-unknown-linux-musl both install on linux\/amd64; the installer installs one: put each in a build and an archive of its own, with distinct names, and name the one it installs with the ids input$/)
  // each in a build and an archive of its own: the ids input names one
  const split = `version: 2
project_name: rusty
builds:
  - { id: gnu, builder: rust, targets: [ x86_64-unknown-linux-gnu ] }
  - { id: musl, builder: rust, targets: [ x86_64-unknown-linux-musl ] }
archives:
  - { id: gnu, ids: [ gnu ], name_template: "rusty_{{ .Os }}_{{ .Arch }}_gnu" }
  - { id: musl, ids: [ musl ], name_template: "rusty_{{ .Os }}_{{ .Arch }}_musl" }
checksum: { name_template: checksums.txt }
`
  await refused(preview(split), /linux\/amd64 has the archives .* \(id gnu\) and .* \(id musl\); choose one with the ids input/)
  assert.deepEqual(await platforms(split, ['musl']), [['linux/amd64', 'rusty_linux_amd64_musl.tar.gz', 'rusty']])
  // a target twice, or one with and without its glibc version: one file
  await refused(preview(one({ targets: '[ x86_64-unknown-linux-gnu, x86_64-unknown-linux-gnu.2.17 ]' })), /archives\[0\]: the targets x86_64-unknown-linux-gnu and x86_64-unknown-linux-gnu\.2\.17 both install as rusty; the installer cannot tell them apart: build one of them$/)
  await refused(preview(one({ targets: '[ aarch64-apple-darwin, aarch64-apple-darwin ]' })), /the targets aarch64-apple-darwin and aarch64-apple-darwin both install as rusty/)
  // in an archive the installer does not take: nothing refused
  const unselected = `version: 2
project_name: rusty
builds:
  - { id: twice, builder: rust, targets: [ aarch64-apple-darwin, aarch64-apple-darwin ] }
  - { id: good, builder: rust, binary: good, targets: [ aarch64-apple-darwin ] }
archives:
  - { id: twice, ids: [ twice ], name_template: "twice_{{ .Os }}_{{ .Arch }}" }
  - { id: good, ids: [ good ], name_template: "good_{{ .Os }}_{{ .Arch }}" }
checksum: { name_template: checksums.txt }
`
  assert.deepEqual(await platforms(unselected, ['good']), [['darwin/arm64', 'good_darwin_arm64.tar.gz', 'good']])
  await refused(preview(unselected, ['twice']), /archives\[0\]: the targets aarch64-apple-darwin and aarch64-apple-darwin both install as rusty/)
  // two Rust builds of one target in one archive: two binaries, as GoReleaser packs them
  const two = `version: 2
project_name: rusty
builds:
  - { id: a, builder: rust, binary: rusty, targets: [ aarch64-apple-darwin ] }
  - { id: b, builder: rust, binary: rusty-helper, targets: [ aarch64-apple-darwin ] }
checksum: { name_template: checksums.txt }
`
  assert.deepEqual(await platforms(two), [['darwin/arm64', 'rusty_${VERSION}_darwin_arm64.tar.gz', 'rusty rusty-helper']])
})

test('the refusals look at what the archives make: format_overrides, strip_binary_directory, no_unique_dist_dir', async () => {
  // gnu and musl of linux make nothing: format none
  const none = one({ targets: '[ x86_64-unknown-linux-gnu, x86_64-unknown-linux-musl, aarch64-apple-darwin ]', archive: '    format_overrides: [ { goos: linux, formats: [ none ] } ]\n' })
  assert.deepEqual(await platforms(none), [['darwin/arm64', 'rusty_${VERSION}_darwin_arm64.tar.gz', 'rusty']])
  // two builds of one target whose binaries differ by a directory only
  const strip = (on) => `version: 2
project_name: rusty
builds:
  - { id: a, builder: rust, binary: a/rusty, targets: [ aarch64-apple-darwin ] }
  - { id: b, builder: rust, binary: b/rusty, targets: [ aarch64-apple-darwin ] }
archives:
  - { id: rusty, strip_binary_directory: ${on} }
checksum: { name_template: checksums.txt }
`
  // in their directories or not, the installer installs both as rusty
  for (const on of [false, true]) await refused(preview(strip(on)), /^\.goreleaser\.yml: archives\[0\]: the builds a and b both install rusty for aarch64-apple-darwin; the installer cannot tell them apart: give the builds different binary names$/)
  // a Rust build in a directory per target only, as GoReleaser writes it by default
  const noUnique = /^\.goreleaser\.yml: builds\[0\]\.no_unique_dist_dir: the action reads a Rust build in a directory per target, as GoReleaser writes it by default: drop no_unique_dist_dir$/
  for (const v of ['true', '" TRUE "', `'{{ "true" }}'`]) await refused(preview(one({ build: `    no_unique_dist_dir: ${v}\n` })), noUnique)
  assert.equal((await preview(one({ build: '    no_unique_dist_dir: false\n' }))).platforms.length, 2)
  // a binary named as a directory; a target with a path in its glibc version
  await refused(preview(one({ build: '    binary: "rusty/"\n' })), /^\.goreleaser\.yml: builds\[0\]\.binary: rusty\/ ends with a directory; the action reads a Rust binary by its own name: name it without a trailing \/$/)
  await refused(preview(one({ targets: '[ "x86_64-unknown-linux-gnu.2.17/../../../outside" ]' })), /is not a Rust target GoReleaser v2\.20\.3 builds$/)
  // a Rust binary out of the directory of its target
  for (const bin of ['../rusty', '/rusty', 'x/../../rusty']) {
    await refused(preview(one({ build: `    binary: "${bin}"\n` })), /^\.goreleaser\.yml: builds\[0\]\.binary: .* leaves the directory of its target in dist; the action reads a Rust binary inside it: name it without \.\. or a leading \/$/)
  }
  // a Go build with no_unique_dist_dir that writes where a Rust target is built
  const into = (flag, name = 'rs_aarch64-apple-darwin/tool') => `version: 2
project_name: tool
builds:
  - { id: go, binary: "${name}", no_unique_dist_dir: ${flag}, goos: [ linux ], goarch: [ amd64 ] }
  - { id: rs, builder: rust, binary: tool, targets: [ aarch64-apple-darwin ] }
archives:
  - { id: go, ids: [ go ], name_template: "go_{{ .Os }}_{{ .Arch }}", format_overrides: [ { goos: linux, formats: [ none ] } ] }
  - { id: rs, ids: [ rs ], name_template: "rs_{{ .Os }}_{{ .Arch }}" }
checksum: { name_template: checksums.txt }
`
  const over = /^\.goreleaser\.yml: builds\[0\]: GoReleaser writes linux\/amd64 of builds\[0\] and aarch64-apple-darwin of builds\[1\] to one path, dist\/rs_aarch64-apple-darwin\/tool, and copies one over the other: give the binary of builds\[0\] another path$/
  for (const flag of ['true', '" TRUE "']) await refused(preview(into(flag), ['rs']), over)
  await refused(preview(into(`'{{ "true" }}'`), ['rs']), /^\.goreleaser\.yml: builds\[0\]\.no_unique_dist_dir is a template the action does not read, and linux\/amd64 of builds\[0\] and aarch64-apple-darwin of builds\[1\] would then share dist\/rs_aarch64-apple-darwin\/tool with a Rust build: write it as true or false$/)
  // next to a Rust build no name leaves its directory: of Go builds, with the flag or not, and of universal binaries
  for (const [flag, name] of [['false', '../rs_aarch64-apple-darwin/tool'], ['false', '../../dist/rs_aarch64-apple-darwin/tool'], ['true', '../dist/rs_aarch64-apple-darwin/tool'], ['true', '/rs_aarch64-apple-darwin/tool']]) {
    await refused(preview(into(flag, name), ['rs']), /^\.goreleaser\.yml: builds\[0\]\.binary: .* leaves the directory of its target in dist, next to the builds of Rust: name it without \.\. or a leading \/$/)
  }
  // the name as the release writes it
  await refused(preview(into('true', 'rs_aarch64-apple-darwin/tool-1.2.3').replace('binary: tool,', 'binary: "tool-{{ .Version }}",'), ['rs']), /GoReleaser writes .* to one path, dist\/rs_aarch64-apple-darwin\/tool-1\.2\.3/)
  // an archive of Go builds that takes such a binary is refused too; none of it: as before
  await refused(preview(into('true').replace('format_overrides: [ { goos: linux, formats: [ none ] } ]', 'format_overrides: []'), ['go']), over)
  assert.equal((await preview(into('true', 'tool'), ['rs'])).platforms.length, 1)
  // a universal binary of Rust slices, and a Go binary in its directory
  const uni = `version: 2
project_name: tool
builds:
  - { id: go, binary: mac_darwin_all/tool, no_unique_dist_dir: true, goos: [ linux ], goarch: [ amd64 ] }
  - { id: rs, builder: rust, binary: tool, targets: [ aarch64-apple-darwin, x86_64-apple-darwin ] }
universal_binaries:
  - { id: mac, ids: [ rs ], replace: true, name_template: tool }
archives:
  - { id: go, ids: [ go ], name_template: "go_{{ .Os }}_{{ .Arch }}" }
  - { id: rs, ids: [ mac ], name_template: "rs_{{ .Os }}_{{ .Arch }}" }
checksum: { name_template: checksums.txt }
`
  await refused(preview(uni, ['rs']), /^\.goreleaser\.yml: builds\[0\]: GoReleaser writes linux\/amd64 of builds\[0\] and the universal binary of universal_binaries\[0\] to one path, dist\/mac_darwin_all\/tool/)
  await refused(preview(uni.replace('name_template: tool }', 'name_template: ../rs_x86_64-unknown-linux-musl/tool }')), /^\.goreleaser\.yml: universal_binaries\[0\]\.name_template: \.\.\/rs_x86_64-unknown-linux-musl\/tool leaves the directory of the universal binary in dist, next to the builds of Rust: name it without \.\. or a leading \/$/)
  // of Rust alone: an id that would make a directory, and a name with a trailing /
  const linux = `version: 2
project_name: tool
builds:
  - { id: rs, builder: rust, binary: mac_darwin_all/tool, targets: [ aarch64-apple-darwin, x86_64-apple-darwin, x86_64-unknown-linux-musl ] }
universal_binaries:
  - { id: rs_x86_64-unknown-linux-musl/mac, ids: [ rs ], replace: true, name_template: tool }
archives:
  - { id: rs, ids: [ rs, rs_x86_64-unknown-linux-musl/mac ], name_template: "rs_{{ .Os }}_{{ .Arch }}", strip_binary_directory: true }
checksum: { name_template: checksums.txt }
`
  await refused(preview(linux), /^\.goreleaser\.yml: universal_binaries\[0\]\.id: rs_x86_64-unknown-linux-musl\/mac makes a directory in dist, next to the builds of Rust/)
  // next to a Rust build no id makes a directory, of a build or of a universal binary
  for (const id of ['/x', '../dist/x', 'a/b', 'a\\\\b']) {
    await refused(preview(linux.replace('rs_x86_64-unknown-linux-musl/mac', JSON.stringify(id))), /^\.goreleaser\.yml: universal_binaries\[0\]\.id: .* makes a directory in dist, next to the builds of Rust: name it without \/ or \\$/)
  }
  await refused(preview(into('true').replace('{ id: rs,', '{ id: go_linux_amd64_v1/rs,').replace('ids: [ rs ]', 'ids: [ "go_linux_amd64_v1/rs" ]'), ['rs']), /^\.goreleaser\.yml: builds\[1\]\.id: go_linux_amd64_v1\/rs makes a directory in dist/)
  await refused(preview(into('true', 'rs_aarch64-apple-darwin/tool/'), ['rs']), /GoReleaser writes linux\/amd64 of builds\[0\] and aarch64-apple-darwin of builds\[1\] to one path, dist\/rs_aarch64-apple-darwin\/tool/)
  // and a universal binary of a slice overwritten
  await refused(preview(uni.replace('mac_darwin_all/tool', 'rs_aarch64-apple-darwin/tool')), /GoReleaser writes linux\/amd64 of builds\[0\] and aarch64-apple-darwin of builds\[1\] to one path, dist\/rs_aarch64-apple-darwin\/tool/)
})

test('a skipped Rust build is checked as GoReleaser checks it, and makes nothing', async () => {
  const skipped = (extra) => `version: 2
project_name: rusty
builds:
  - { id: rusty, builder: rust, targets: [ aarch64-apple-darwin ] }
  - { id: off, builder: rust, skip: true${extra} }
checksum: { name_template: checksums.txt }
`
  assert.deepEqual(await platforms(skipped('')), [['darwin/arm64', 'rusty_${VERSION}_darwin_arm64.tar.gz', 'rusty']])
  await refused(preview(skipped(', goos: [ linux ]')), /^\.goreleaser\.yml: builds\[1\]\.goos: GoReleaser refuses the go\* keys/)
  await refused(preview(skipped(', targets: [ wasm32-unknown-unknown ]')), /^\.goreleaser\.yml: builds\[1\]\.targets\[0\]: wasm32-unknown-unknown is not a Rust target/)
})

test('an archive the installer does not take blocks no other, however it would be grouped', async () => {
  // Go of two amd64 levels and Rust in one archive; GoReleaser groups that
  // by every variant, the action marks it and reads it no further
  const text = `version: 2
project_name: tool
builds:
  - { id: go, binary: gotool, goos: [ linux, darwin ], goarch: [ amd64 ], goamd64: [ v1, v3 ] }
  - { id: rs, builder: rust, binary: rstool, targets: [ x86_64-unknown-linux-musl, aarch64-unknown-linux-musl, aarch64-apple-darwin, x86_64-apple-darwin ] }
archives:
  - { id: all, name_template: "all_{{ .Os }}_{{ .Arch }}{{ .Amd64 }}" }
  - { id: rs, ids: [ rs ], name_template: "rs_{{ .Os }}_{{ .Arch }}" }
checksum: { name_template: checksums.txt }
`
  assert.deepEqual((await platforms(text, ['rs'])).map(([p]) => p), ['darwin/amd64', 'darwin/arm64', 'linux/amd64', 'linux/arm64'])
  await refused(preview(text, ['all']), /archives\[0\] takes builds of Go and of Rust/)
  // Go and Rust in one archive, the Go platforms making nothing: an archive of Rust
  const quiet = `version: 2
project_name: tool
builds:
  - { id: go, binary: gotool, goos: [ linux ], goarch: [ amd64 ] }
  - { id: rs, builder: rust, binary: rstool, targets: [ aarch64-apple-darwin ] }
archives:
  - { id: all, name_template: "all_{{ .Os }}_{{ .Arch }}", format_overrides: [ { goos: linux, formats: [ none ] } ] }
checksum: { name_template: checksums.txt }
`
  assert.deepEqual(await platforms(quiet), [['darwin/arm64', 'all_darwin_arm64.tar.gz', 'rstool']])
  // the mirror: the Rust platforms make nothing, an archive of Go builds read as before
  const goOnly = (extra) => `version: 2
project_name: tool
builds:
  - { id: go, binary: gotool, goos: [ darwin ], goarch: [ amd64, arm64 ]${extra} }
  - { id: rs, builder: rust, binary: rstool, targets: [ x86_64-unknown-linux-musl ] }
universal_binaries:
  - { ids: [ go ], replace: true }
archives:
  - { id: all, name_template: "all_{{ .Os }}_{{ .Arch }}", format_overrides: [ { goos: linux, formats: [ none ] } ] }
checksum: { name_template: checksums.txt }
`
  assert.deepEqual(await platforms(goOnly('')), [['darwin/all', 'all_darwin_all.tar.gz', 'tool']])
  // GoReleaser counts its own groups: gnu and musl that make nothing are two
  const counted = goOnly('').replace('targets: [ x86_64-unknown-linux-musl ]', 'targets: [ x86_64-unknown-linux-musl, x86_64-unknown-linux-gnu ]').replace(/universal_binaries:\n.*\n/, '')
  assert.deepEqual((await platforms(counted)).map(([p]) => p), ['darwin/amd64', 'darwin/arm64'])
  assert.deepEqual(await platforms(goOnly(', goamd64: [ v1, v3 ]').replace(/universal_binaries:\n.*\n/, '').replace('all_{{ .Os }}_{{ .Arch }}', 'all_{{ .Os }}_{{ .Arch }}{{ .Amd64 }}')), [
    ['darwin/amd64', 'all_darwin_amd64v1.tar.gz', 'gotool'],
    ['darwin/arm64', 'all_darwin_arm64.tar.gz', 'gotool'],
  ])
  await refused(preview(text), /archives\[0\] takes builds of Go and of Rust/)
})

test('an archive of Go and Rust builds is refused; each in its own archive is not', async () => {
  const mixed = (archives) => `version: 2
project_name: tool
builds:
  - { id: go, binary: gotool, goos: [ linux ], goarch: [ amd64 ] }
  - { id: rs, builder: rust, binary: rstool, targets: [ x86_64-unknown-linux-gnu ] }
archives:
${archives}checksum: { name_template: checksums.txt }
`
  await refused(preview(mixed('  - { id: all }\n')), /^\.goreleaser\.yml: archives\[0\] takes builds of Go and of Rust; the action models one builder per archive: give the builds of each their own archive \(ids\)$/)
  const apart = mixed('  - { id: go, ids: [ go ], name_template: "go_{{ .Os }}_{{ .Arch }}" }\n  - { id: rs, ids: [ rs ], name_template: "rs_{{ .Os }}_{{ .Arch }}" }\n')
  assert.deepEqual(await platforms(apart, ['go']), [['linux/amd64', 'go_linux_amd64.tar.gz', 'gotool']])
  assert.deepEqual(await platforms(apart, ['rs']), [['linux/amd64', 'rs_linux_amd64.tar.gz', 'rstool']])
  // and an archive of Go builds is read as before: two amd64 levels, the most compatible installed
  const levels = `version: 2
project_name: tool
builds:
  - { id: go, binary: tool, goos: [ linux ], goarch: [ amd64 ], goamd64: [ v1, v3 ] }
archives:
  - { id: go, name_template: "tool_{{ .Os }}_{{ .Arch }}_{{ .Amd64 }}" }
checksum: { name_template: checksums.txt }
`
  assert.deepEqual(await platforms(levels), [['linux/amd64', 'tool_linux_amd64_v1.tar.gz', 'tool']])
  // a variant and none, a GOARM and a GOARM with its ABI: grouped as before, by the full platform
  const go = (targets) => `version: 2\nproject_name: tool\nbuilds:\n  - { id: go, binary: tool, targets: [ ${targets} ] }\narchives:\n  - { id: go, name_template: "tool_{{ .Os }}_{{ .Arch }}{{ .Arm }}{{ .Amd64 }}" }\nchecksum: { name_template: checksums.txt }\n`
  assert.deepEqual(await platforms(go('linux_amd64_, linux_amd64_v1')), [['linux/amd64', 'tool_linux_amd64.tar.gz', 'tool']])
  assert.deepEqual(await platforms(go('"linux_arm_7", "linux_arm_7,softfloat"')), [['linux/armv7', 'tool_linux_arm7.tar.gz', 'tool']])
})

test('a universal binary of Rust builds: both Macs, or refused', async () => {
  const universal = (targets, replace) =>
    one({ targets, archive: '    name_template: "{{ .ProjectName }}_{{ .Os }}_{{ .Arch }}"\n' }).replace('archives:', `universal_binaries:\n  - { ids: [ rusty ], replace: ${replace} }\narchives:`)
  assert.deepEqual(await platforms(universal('[ aarch64-apple-darwin, x86_64-apple-darwin, x86_64-unknown-linux-musl ]', true)), [
    ['darwin/all', 'rusty_darwin_all.tar.gz', 'rusty'],
    ['linux/amd64', 'rusty_linux_amd64.tar.gz', 'rusty'],
  ])
  assert.deepEqual((await platforms(universal('[ aarch64-apple-darwin, x86_64-apple-darwin ]', false))).map(([p]) => p), ['darwin/all', 'darwin/amd64', 'darwin/arm64'])
  await refused(preview(universal('[ aarch64-apple-darwin, aarch64-apple-darwin, x86_64-apple-darwin ]', true)), /^\.goreleaser\.yml: archives\[0\]: the universal binary of universal_binaries\[0\] takes two darwin\/arm64 slices; the installer cannot tell them apart: build the target once$/)
  // a universal binary of Go and Rust slices is of both builders
  const both = `version: 2
project_name: tool
builds:
  - { id: go, binary: tool, goos: [ darwin ], goarch: [ amd64 ] }
  - { id: rs, builder: rust, binary: tool, targets: [ aarch64-apple-darwin ] }
universal_binaries:
  - { ids: [ go, rs ], replace: true }
archives:
  - { id: tool, name_template: "tool_{{ .Os }}_{{ .Arch }}" }
checksum: { name_template: checksums.txt }
`
  await refused(preview(both), /archives\[0\] takes builds of Go and of Rust/)
  // two universal binaries whose names are one at this version, installed by the base name
  const named = universal('[ aarch64-apple-darwin, x86_64-apple-darwin ]', false).replace('universal_binaries:\n  - {', 'universal_binaries:\n  - { id: second, ids: [ rusty ], name_template: "b/rusty-1.2.3" }\n  - { name_template: "a/rusty-{{ .Version }}",').replace('_{{ .Arch }}"\n', '_{{ .Arch }}"\n    allow_different_binary_count: true\n')
  await refused(preview(named), /the universal binaries of universal_binaries\[0\] and universal_binaries\[1\] both install as rusty-1\.2\.3/)
  await refused(preview(universal('[ aarch64-apple-darwin, x86_64-apple-darwin ]', true).replace('replace: true }', 'replace: true, name_template: "rusty/" }')), /^\.goreleaser\.yml: universal_binaries\[0\]\.name_template: rusty\/ ends with a directory; the action reads a universal binary of Rust slices by its own name: name it without a trailing \/$/)
  // two universal binaries of shared slices, one of them replacing: GoReleaser makes them at once
  const concurrent = `version: 2
project_name: rusty
builds:
  - { id: arm, builder: rust, binary: rusty, targets: [ aarch64-apple-darwin ] }
  - { id: intel, builder: rust, binary: rusty, targets: [ x86_64-apple-darwin ] }
universal_binaries:
  - { id: mac, ids: [ arm, intel ], name_template: rusty }
  - { id: other, ids: [ intel ], replace: true, name_template: rusty }
archives:
  - { id: mac, ids: [ mac ] }
checksum: { name_template: checksums.txt }
`
  await refused(preview(concurrent), /^\.goreleaser\.yml: universal_binaries\[1\]: replaces the slices x86_64-apple-darwin that universal_binaries\[0\] takes too, and GoReleaser makes both at once: which one gets them depends on the run; give each universal binary its own builds, or drop replace$/)
  assert.equal((await preview(concurrent.replace(', replace: true', ''))).platforms.length, 1)
  // two universal binaries of one name in one archive
  await refused(preview(universal('[ aarch64-apple-darwin, x86_64-apple-darwin ]', false).replace('universal_binaries:\n', 'universal_binaries:\n  - { id: second, ids: [ rusty ] }\n').replace('_{{ .Arch }}"\n', '_{{ .Arch }}"\n    allow_different_binary_count: true\n')), /archives\[0\]: the universal binaries of universal_binaries\[0\] and universal_binaries\[1\] both install as rusty; the installer cannot tell them apart: give them different name_template$/)
  await refused(preview(universal('[ aarch64-apple-darwin, x86_64-unknown-linux-musl ]', true)), /^\.goreleaser\.yml: archives\[0\]: the universal binary of universal_binaries\[0\] holds darwin\/arm64 only, and the installer would install it on every Mac: build both aarch64-apple-darwin and x86_64-apple-darwin$/)
})

test('the fields of the Rust builds in a name are refused, named as such', async () => {
  for (const f of ['Vendor', 'Libc']) {
    await refused(preview(one({ archive: `    name_template: "{{ .ProjectName }}_{{ .${f} }}"\n` })), new RegExp(`archives\\[0\\]\\.name_template .*: \\.${f}, a field of the builds of Rust, which the action does not read`))
  }
  // .Target and .Abi are of Go builds too: refused as any field the installer does not reproduce
  for (const f of ['Target', 'Abi']) {
    await refused(preview(one({ archive: `    name_template: "{{ .ProjectName }}_{{ .${f} }}"\n` })), new RegExp(`archives\\[0\\]\\.name_template .*: \\.${f}, which the action does not read`))
  }
})

test('the builds of Go are read as before: their artifacts carry none of the fields of Rust', async () => {
  for (const file of [join(FIXTURES, 'project', '.goreleaser.yml'), ...['defaults', 'universal', 'formats'].map((c) => join(FIXTURES, 'matrix', c, 'goreleaser.yml'))]) {
    const cfg = parseConfig(await cue(), readFileSync(file, 'utf8'), file)
    for (const a of artifactsOf(cfg, { project: cfg.project_name || 'hello', where: file })) {
      for (const k of ['builder', 'rustAbi', 'target', 'refusal', 'slices']) assert.ok(!(k in a), `${file}: ${a.name} has ${k}`)
    }
  }
})

// --- lifeosm/harness v0.2.3 ---------------------------------------------------------

const SNAPSHOTS = join(FIXTURES, 'core', 'snapshots')
const HARNESS = JSON.parse(readFileSync(join(SNAPSHOTS, 'lifeosm__harness', 'repo.json'), 'utf8'))

test('lifeosm/harness v0.2.3 publishes into an empty showcase, and its check passes', async () => {
  const root = scratch('rust-showcase-')
  writeFileSync(join(root, 'hugs.json'), `${JSON.stringify({ schema: 1, type: 'install', site: 'https://install.example.org' }, null, 2)}\n`)
  writeFileSync(join(root, 'ownership.yml'), '')
  const clients = offlineClients({ snapshots: SNAPSHOTS, witnesses: join(RUST, 'publish'), catalog: 'acme/install', from: root, out: root, gate: JSON.stringify({ [String(HARNESS.id)]: 'lifeosm/harness' }) })
  const lines = []
  const out = await publish(
    { tag: 'v0.2.3', callerRepository: 'lifeosm/harness', repositoryId: String(HARNESS.id), catalog: 'acme/install', name: 'harness', links: '', writtenBy: PUBLISHER },
    { ...clients, log: (m) => lines.push(m), notice: (m) => lines.push(`notice: ${m}`), warn: (m) => lines.push(`warning: ${m}`), wait: async () => {}, cue, now: () => new Date('2026-12-18T12:00:00Z'), runVersion: async () => ({ status: 'no-platform', output: '' }) },
  )
  assert.equal(out.decision, 'publish', lines.join('\n'))
  const record = JSON.parse(readFileSync(join(root, 'catalog', 'harness', 'index.json'), 'utf8'))
  assert.deepEqual([record.schema, record.type, record.repository, record.tag], [1, 'install', 'lifeosm/harness', 'v0.2.3'])
  assert.deepEqual(record.platforms, ['darwin/amd64', 'darwin/arm64'])
  const installer = readInstaller(readFileSync(join(root, 'catalog', 'harness', 'install.sh'), 'utf8'))
  assert.deepEqual(
    installer.platforms.map((p) => [p.platform, p.file]),
    [
      ['darwin/amd64', 'harness_${VERSION}_darwin-amd64.tar.gz'],
      ['darwin/arm64', 'harness_${VERSION}_darwin-arm64.tar.gz'],
    ],
  )
  assert.ok(existsSync(join(root, 'history', 'harness', 'v0.2.3.json')))
  assert.equal(readFileSync(join(root, 'ownership.yml'), 'utf8'), `harness: {"${HARNESS.id}": "lifeosm/harness"}\n`)
  assert.deepEqual((await checkCatalog({ root, env: {} })).problems, [])
  const linked = await link({ catalog: 'acme/install', repository: 'lifeosm/harness', tag: 'v0.2.3', name: 'harness' }, { sourceClient: clients.sourceClient, cue })
  assert.deepEqual(linked, { link: { type: 'install', showcase: 'acme/install', name: 'harness', tag: 'v0.2.3', since: null, platforms: ['darwin/amd64', 'darwin/arm64'] }, why: null })
})

// --- a fresh run, opt-in ------------------------------------------------------------

const has = (cmd) => {
  try {
    execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
const fresh = process.env.INSTALL_ACTION_RUST === '1' && ['goreleaser', 'git', 'cargo', 'rustup'].every(has)

test('a fresh GoReleaser run of the Rust case gives the model of its fixture', { skip: !fresh && 'INSTALL_ACTION_RUST=1 with goreleaser, git, cargo and rustup on PATH' }, async () => {
  const dir = scratch('rust-project-')
  cpSync(join(CASE, 'project'), dir, { recursive: true })
  writeFileSync(join(dir, '.goreleaser.yml'), CONFIG)
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' }
  delete env.GITHUB_TOKEN
  delete env.GH_TOKEN
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
  run('git', 'init', '-q', '-b', 'main')
  run('git', 'add', '-A')
  run('git', 'commit', '-q', '-m', 'fixture')
  run('git', 'tag', 'v1.2.3')
  run('git', 'remote', 'add', 'origin', 'https://github.com/acme/rusty.git')
  run('goreleaser', 'release', '--clean', '--skip=publish,validate')
  const model = async (d) => {
    const { commit: _c, ...m } = await makeModel(readDist(d), { ids: [], cue, allowSnapshot: true })
    return m
  }
  assert.deepEqual(await model(join(dir, 'dist')), await model(DIST))
})
