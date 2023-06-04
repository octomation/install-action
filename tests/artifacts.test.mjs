// The release model from GoReleaser's artifacts.json and metadata.json: the
// checked-in output of a real run on tests/fixtures/project, and hand-made
// variations of it.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { assetsOf, expand, platformKey, readDist, RefusedError, releaseModel, template, UsageError } from '../scripts/artifacts.mjs'
import { buildFixture, DIST } from './fake.mjs'

const fixture = () => readDist(DIST)
const hello = (opts = {}) => releaseModel(fixture(), { ids: ['hello'], ...opts })

// a minimal release of one archive per given platform
function dist({ meta = {}, archives, checksums = [{ type: 'Checksum', name: 'checksums.txt' }] } = {}) {
  return {
    metadata: { project_name: 'tool', tag: 'v1.0.0', version: '1.0.0', commit: 'c'.repeat(40), ...meta },
    artifacts: [
      ...(archives || [
        { type: 'Archive', name: 'tool_1.0.0_linux_amd64.tar.gz', goos: 'linux', goarch: 'amd64', goamd64: 'v1', extra: { ID: 'tool', Format: 'tar.gz', Binaries: ['tool'], WrappedIn: '', Checksum: 'sha256:00' } },
      ]),
      ...checksums,
    ],
  }
}

test('template and expand turn the names of a release into those of any release', () => {
  assert.equal(template('hello-v1.2.3-linux-amd64.tar.gz', 'v1.2.3', '1.2.3'), 'hello-${TAG}-linux-amd64.tar.gz')
  assert.equal(template('hello_1.2.3_checksums.txt', 'v1.2.3', '1.2.3'), 'hello_${VERSION}_checksums.txt')
  assert.equal(template('checksums.txt', 'v1.2.3', '1.2.3'), 'checksums.txt')
  // the tag first: its version must not become v${VERSION}
  assert.equal(template('a-v1.2.3-1.2.3', 'v1.2.3', '1.2.3'), 'a-${TAG}-${VERSION}')
  assert.equal(expand('a-${TAG}-${VERSION}', 'v2.0.0', '2.0.0'), 'a-v2.0.0-2.0.0')
})

test('platformKey names arm by its version, the rest by os/arch', () => {
  assert.equal(platformKey({ goos: 'linux', goarch: 'arm', goarm: '7' }), 'linux/armv7')
  assert.equal(platformKey({ goos: 'linux', goarch: 'arm' }), 'linux/armv6')
  assert.equal(platformKey({ goos: 'darwin', goarch: 'all' }), 'darwin/all')
  assert.equal(platformKey({ goos: 'windows', goarch: 'amd64', goamd64: 'v3' }), 'windows/amd64')
})

test('the fixture release: one archive per platform, the lowest amd64 level, wrapped, zip on windows', () => {
  const m = hello()
  assert.equal(m.project, 'hello')
  assert.equal(m.tag, 'v1.2.3')
  assert.equal(m.version, '1.2.3')
  assert.equal(m.snapshot, false)
  assert.equal(m.checksum, 'hello_${VERSION}_checksums.txt')
  assert.equal(m.algorithm, 'sha256')
  assert.deepEqual(
    m.platforms.map((p) => p.platform),
    ['darwin/amd64', 'darwin/arm64', 'linux/amd64', 'linux/arm64', 'linux/armv6', 'linux/armv7', 'windows/amd64'],
  )
  const linux = m.platforms.find((p) => p.platform === 'linux/amd64')
  assert.deepEqual(linux, {
    platform: 'linux/amd64',
    file: 'hello-${TAG}-linux-amd64.tar.gz',
    format: 'tar.gz',
    binaries: ['hello', 'hello-helper'],
    wrap: 'hello-${TAG}-linux-amd64',
    id: 'hello',
  })
  const windows = m.platforms.find((p) => p.platform === 'windows/amd64')
  assert.equal(windows.file, 'hello-${TAG}-windows-amd64.zip')
  assert.equal(windows.format, 'zip')
  assert.deepEqual(windows.binaries, ['hello-helper.exe', 'hello.exe'])
  // every platform's binaries in the same order, whatever GoReleaser listed
  assert.ok(m.platforms.filter((p) => p.platform !== 'windows/amd64').every((p) => p.binaries.join() === 'hello,hello-helper'))
})

test('two archives on one platform need the ids input', () => {
  assert.throws(() => releaseModel(fixture()), (err) => err instanceof RefusedError && /choose one with the ids input/.test(err.message))
  assert.throws(() => releaseModel(fixture(), { ids: ['hello', 'nope'] }), /no archive with the id\(s\) nope; the ids are hello, raw/)
})

test('uploaded binaries: format binary, the binary named after the build', () => {
  const m = releaseModel(fixture(), { ids: ['raw'] })
  const linux = m.platforms.find((p) => p.platform === 'linux/amd64')
  assert.deepEqual(linux, { platform: 'linux/amd64', file: 'hello_${VERSION}_linux_amd64', format: 'binary', binaries: ['hello'], wrap: '', id: 'raw' })
  assert.deepEqual(m.platforms.find((p) => p.platform === 'windows/amd64').binaries, ['hello.exe'])
})

test('assetsOf lists the files the installer of the release downloads', () => {
  const names = assetsOf(hello())
  assert.ok(names.includes('hello-v1.2.3-linux-armv7.tar.gz'))
  assert.ok(names.includes('hello_1.2.3_checksums.txt'))
  assert.equal(names.length, 8)
})

test('a snapshot run is refused unless asked for', () => {
  const snap = dist({ meta: { version: '1.0.1-SNAPSHOT-abc1234' } })
  assert.throws(() => releaseModel(snap), /a snapshot run, not a release/)
  const m = releaseModel({ ...snap, artifacts: snap.artifacts.map((a) => (a.type === 'Archive' ? { ...a, name: 'tool_1.0.1-SNAPSHOT-abc1234_linux_amd64.tar.gz' } : a)) }, { allowSnapshot: true })
  assert.equal(m.snapshot, true)
  assert.equal(m.platforms[0].file, 'tool_${VERSION}_linux_amd64.tar.gz')
})

test('universal binaries are darwin/all', () => {
  const m = releaseModel(
    dist({ archives: [{ type: 'Archive', name: 'tool_1.0.0_darwin_all.tar.gz', goos: 'darwin', goarch: 'all', extra: { ID: 'tool', Format: 'tar.gz', Binaries: ['tool'], Checksum: 'sha256:00' } }] }),
  )
  assert.equal(m.platforms[0].platform, 'darwin/all')
})

test('sha512 checksums are verified with sha512', () => {
  const d = dist()
  d.artifacts[0].extra.Checksum = 'sha512:00'
  assert.equal(releaseModel(d).algorithm, 'sha512')
  d.artifacts[0].extra.Checksum = 'md5:00'
  assert.throws(() => releaseModel(d), /checksum algorithm md5/)
})

test('what the installer cannot install is refused, naming the reason', () => {
  const base = dist().artifacts[0]
  const cases = [
    [dist({ checksums: [] }), /no checksum file/],
    [dist({ checksums: [{ type: 'Checksum', name: 'a.sha256' }, { type: 'Checksum', name: 'b.sha256' }] }), /checksum.split/],
    [dist({ archives: [] }), /no archive or uploaded binary/],
    [dist({ archives: [{ ...base, name: 'tool $(id).tar.gz' }] }), /not a plain file name/],
    [dist({ archives: [{ ...base, extra: { ...base.extra, Binaries: ['../tool'] } }] }), /not a plain path/],
    [dist({ archives: [{ ...base, extra: { ...base.extra, Binaries: [] } }] }), /holds no binary/],
    [dist({ archives: [{ ...base, extra: { ...base.extra, Format: 'rar' } }] }), /format "rar"/],
    [dist({ archives: [{ ...base, extra: { ...base.extra, WrappedIn: 'a/../b' } }] }), /wrap_in_directory/],
    [dist({ archives: [{ ...base, goos: undefined }] }), /no goos or goarch/],
    [dist({ meta: { project_name: 'a b' } }), /project_name/],
    [dist({ meta: { tag: 'v1.0.0"' } }), /tag/],
    [{ metadata: {}, artifacts: {} }, /not a list/],
  ]
  for (const [d, re] of cases) assert.throws(() => releaseModel(d), (err) => err instanceof RefusedError && re.test(err.message), String(re))
})

test('two platforms with the same file name are refused', () => {
  const a = dist().artifacts[0]
  const d = dist({ archives: [a, { ...a, goarch: 'arm64', goamd64: undefined }] })
  assert.throws(() => releaseModel(d), /two platforms share a file name/)
})

test('readDist names a directory without GoReleaser output', () => {
  assert.throws(() => readDist('/nonexistent'), (err) => err instanceof UsageError && /metadata.json: not found/.test(err.message))
})

// the checked-in fixture is what GoReleaser writes today: a newer GoReleaser
// that changes artifacts.json shows up here first
test('a fresh GoReleaser run yields the model of the checked-in fixture', { skip: !buildFixture() && 'goreleaser, go or git not on PATH' }, () => {
  const fresh = releaseModel(readDist(buildFixture()), { ids: ['hello'] })
  const { commit: _a, ...want } = hello()
  const { commit: _b, ...got } = fresh
  assert.deepEqual(got, want)
})

test('the most compatible variant: numbers as numbers, software floating point first', () => {
  const arch = (goarch, field, values) =>
    dist({
      archives: values.map((v) => ({ type: 'Archive', name: `tool_1.0.0_linux_${goarch}_${v.replace(',', '-')}.tar.gz`, goos: 'linux', goarch, [field]: v, extra: { ID: 'tool', Format: 'tar.gz', Binaries: ['tool'], Checksum: 'sha256:00' } })),
    })
  const pick = (goarch, field, values) => releaseModel(arch(goarch, field, values)).platforms[0].file
  assert.equal(pick('ppc64le', 'goppc64', ['power10', 'power9', 'power8']), 'tool_${VERSION}_linux_ppc64le_power8.tar.gz')
  assert.equal(pick('mips', 'gomips', ['hardfloat', 'softfloat']), 'tool_${VERSION}_linux_mips_softfloat.tar.gz')
  assert.equal(pick('386', 'go386', ['sse2', 'softfloat']), 'tool_${VERSION}_linux_386_softfloat.tar.gz')
  assert.equal(pick('amd64', 'goamd64', ['v3', 'v1', 'v2']), 'tool_${VERSION}_linux_amd64_v1.tar.gz')
  assert.equal(pick('arm64', 'goarm64', ['v9.0', 'v8.0,lse', 'v8.0']), 'tool_${VERSION}_linux_arm64_v8.0.tar.gz')
})

test('several formats of one archive: the most portable one, whatever the order', () => {
  const a = { type: 'Archive', goos: 'linux', goarch: 'amd64', extra: { ID: 'tool', Binaries: ['tool'], Checksum: 'sha256:00' } }
  for (const order of [['zip', 'tar.gz'], ['tar.gz', 'zip']]) {
    const d = dist({ archives: order.map((f) => ({ ...a, name: `tool_1.0.0_linux_amd64.${f}`, extra: { ...a.extra, Format: f } })) })
    assert.equal(releaseModel(d).platforms[0].format, 'tar.gz')
  }
})

test('several uploaded binaries on one platform are refused, whatever the order', () => {
  const up = (bin) => ({ type: 'Binary', name: `${bin}_1.0.0_linux_amd64`, goos: 'linux', goarch: 'amd64', goamd64: 'v1', extra: { ID: 'raw', Format: 'binary', Binary: bin, Checksum: 'sha256:00' } })
  for (const archives of [[up('cli'), up('helper')], [up('helper'), up('cli')]]) {
    assert.throws(() => releaseModel(dist({ archives })), /linux\/amd64 has 2 uploaded binaries .* put the binaries in an archive/)
  }
})

test('a gz holds one file, never wrapped in a directory', () => {
  const d = dist({ archives: [{ type: 'Archive', name: 'tool_1.0.0_linux_amd64.gz', goos: 'linux', goarch: 'amd64', extra: { ID: 'tool', Format: 'gz', Binaries: ['bin/tool'], WrappedIn: 'tool_1.0.0', Checksum: 'sha256:00' } }] })
  const p = releaseModel(d).platforms[0]
  assert.equal(p.wrap, '')
  assert.deepEqual(p.binaries, ['tool'])
})

test('one split checksum file is refused like several', () => {
  const d = dist({ checksums: [{ type: 'Checksum', name: 'tool_1.0.0_linux_amd64.tar.gz.sha256', extra: { ChecksumOf: 'dist/tool_1.0.0_linux_amd64.tar.gz' } }] })
  assert.throws(() => releaseModel(d), /split checksum files/)
})

test('a gz of several binaries is refused, not cut to the first', () => {
  const d = dist({ archives: [{ type: 'Archive', name: 'tool_1.0.0_linux_amd64.gz', goos: 'linux', goarch: 'amd64', extra: { ID: 'tool', Format: 'gz', Binaries: ['tool', 'helper'], Checksum: 'sha256:00' } }] })
  assert.throws(() => releaseModel(d), /a gz holds one binary, not 2/)
})

test('an archive left out of the checksums file is refused', () => {
  const d = dist()
  delete d.artifacts[0].extra.Checksum
  assert.throws(() => releaseModel(d), /is not in the checksums file; add its id to checksum.ids/)
})

test('the version is templated only where no digit touches it', () => {
  assert.equal(template('tool_1.2.3_linux', 'v1.2.3', '1.2.3'), 'tool_${VERSION}_linux')
  assert.equal(template('tool_11.2.30_linux', 'v1.2.3', '1.2.3'), 'tool_11.2.30_linux')
  const d = dist()
  d.artifacts[0].name = 'tool_v11_1.0.0_linux_amd64.tar.gz'
  assert.equal(releaseModel(d).platforms[0].file, 'tool_v11_${VERSION}_linux_amd64.tar.gz')
  d.artifacts[0].name = 'tool_11.0.0_linux_amd64.tar.gz'
  assert.throws(() => releaseModel(d), /holds 1\.0\.0 inside a longer number/)
})

test('an archive of files only (meta: true) is not a platform', () => {
  const d = dist()
  d.artifacts.push({ type: 'Archive', name: 'tool_1.0.0_docs.tar.gz', extra: { ID: 'docs', Format: 'tar.gz', Binaries: [] } })
  assert.deepEqual(releaseModel(d).platforms.map((p) => p.platform), ['linux/amd64'])
})

test('a commit that is not a hash stays out of the model', () => {
  assert.equal(releaseModel(dist({ meta: { commit: 'abc)\n\nCo-authored-by: m' } })).commit, '')
  assert.equal(releaseModel(dist()).commit, 'c'.repeat(40))
})

test('uploaded binaries of different builds on different levels are refused too', () => {
  const up = (bin, level) => ({ type: 'Binary', name: `${bin}_1.0.0_linux_amd64_${level}`, goos: 'linux', goarch: 'amd64', goamd64: level, extra: { ID: 'raw', Format: 'binary', Binary: bin, Checksum: 'sha256:00' } })
  for (const archives of [[up('cli', 'v1'), up('helper', 'v3')], [up('helper', 'v3'), up('cli', 'v1')]]) {
    assert.throws(() => releaseModel(dist({ archives })), /linux\/amd64 has 2 uploaded binaries/)
  }
  // one build on two levels is one binary: the lowest level
  assert.equal(releaseModel(dist({ archives: [up('cli', 'v3'), up('cli', 'v1')] })).platforms[0].file, 'cli_${VERSION}_linux_amd64_v1')
})

test('a format the installer cannot unpack loses to one it can', () => {
  const a = { type: 'Archive', goos: 'linux', goarch: 'amd64', extra: { ID: 'tool', Binaries: ['tool'], Checksum: 'sha256:00' } }
  for (const order of [['xz', 'tar.gz'], ['tar.gz', 'xz']]) {
    const d = dist({ archives: order.map((f) => ({ ...a, name: `tool_1.0.0_linux_amd64.${f}`, extra: { ...a.extra, Format: f } })) })
    assert.equal(releaseModel(d).platforms[0].format, 'tar.gz')
  }
  const d = dist({ archives: [{ ...a, name: 'tool_1.0.0_linux_amd64.xz', extra: { ...a.extra, Format: 'xz' } }] })
  assert.throws(() => releaseModel(d), /format "xz" is not one the installer unpacks/)
})

test('a hyphenated checksum algorithm is named as one the installer does not verify', () => {
  const d = dist()
  d.artifacts[0].extra.Checksum = 'sha3-256:00'
  assert.throws(() => releaseModel(d), /checksum algorithm sha3-256 is not one the installer verifies/)
})

test('an archive and an uploaded binary of one id: the archive', () => {
  const archive = { type: 'Archive', name: 'tool_1.0.0_linux_amd64.tar.gz', goos: 'linux', goarch: 'amd64', goamd64: 'v1', extra: { ID: 'tool', Format: 'tar.gz', Binaries: ['tool'], Checksum: 'sha256:00' } }
  const upload = { type: 'Binary', name: 'tool_1.0.0_linux_amd64', goos: 'linux', goarch: 'amd64', goamd64: 'v1', extra: { ID: 'tool', Format: 'binary', Binary: 'tool', Checksum: 'sha256:00' } }
  for (const archives of [[archive, upload], [upload, archive]]) assert.equal(releaseModel(dist({ archives })).platforms[0].format, 'tar.gz')
})
