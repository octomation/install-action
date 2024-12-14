// The rendered installer as text: its bytes, its header, its names; and the
// catalog names.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { layoutOf, readDist, releaseModel } from '../scripts/artifacts.mjs'
import { checkName, defaultName, readInstaller, render } from '../scripts/installer.mjs'
import { scriptPath } from '../scripts/record.mjs'
import { DIST, HAS, SOURCE, scratch } from './fake.mjs'

const model = () => releaseModel(readDist(DIST), { ids: ['hello'] })
const script = (opts = {}) => render(model(), { repository: SOURCE, name: 'hello', generator: 'octomation/install-action@v0.1.0', ...opts })

test('the installer names its source, release and generator in its header', () => {
  const s = script()
  assert.ok(s.startsWith('#!/bin/sh\n# Installs hello, hello-helper from the GitHub releases of octomation/hello.\n'))
  assert.match(s, /^#   curl -sSf URL \| sh -s -- \[-b bindir\] \[-d\] \[-x\] \[tag\]$/m)
  const i = readInstaller(s)
  assert.deepEqual(
    { source: i.source, version: i.version, generator: i.generator, name: i.name, since: i.since },
    { source: SOURCE, version: 'v1.2.3', generator: 'octomation/install-action@v0.1.0', name: 'hello', since: 'v1.2.3' },
  )
  assert.match(s, /^NAME='hello'$/m)
  assert.match(s, /^SINCE='v1\.2\.3'$/m, 'since is the tag by default')
  assert.match(s, /^OWNER='octomation'$/m)
  assert.match(s, /^REPO='hello'$/m)
  assert.match(s, /^CHECKSUM_ALGORITHM='sha256'$/m)
  assert.match(s, /^ {2}CHECKSUM="hello_\$\{VERSION\}_checksums.txt"$/m)
  assert.match(s, /^ {4}FILE="hello-\$\{TAG\}-linux-armv7.tar.gz"$/m)
  assert.doesNotMatch(s, /__[A-Z_]+__/)
  assert.match(s, /\n\{ main "\$@"; \}\n$/)
})

test('the bytes depend on the release, never on the time', () => {
  assert.equal(script(), script())
  assert.notEqual(script(), script({ generator: 'octomation/install-action@v0.1.1' }))
  assert.notEqual(script(), script({ since: 'v1.0.0' }))
})

test('readInstaller reads back what render wrote, the layout of the model too', () => {
  for (const ids of [['hello'], ['raw']]) {
    const m = releaseModel(readDist(DIST), { ids })
    const i = readInstaller(render(m, { repository: SOURCE, name: 'hello', generator: 'octomation/install-action@v0.3.0', since: 'v1.0.0' }))
    assert.equal(i.since, 'v1.0.0')
    assert.equal(i.owner, 'octomation')
    assert.equal(i.repo, 'hello')
    assert.equal(i.algorithm, m.algorithm)
    assert.equal(i.checksum, m.checksum)
    assert.deepEqual(i.platforms, m.platforms.map(({ platform, file, format, binaries, wrap }) => ({ platform, file, format, binaries, wrap })))
    assert.equal(layoutOf(i), layoutOf(m))
  }
  const s = script()
  for (const bad of [null, '', '#!/bin/sh\necho hi\n', s.replace(/^SINCE=.*$/m, ''), s.replace("FORMAT='tar.gz'", 'FORMAT=tar.gz'), s.replace('#!/bin/sh\n', '')]) {
    assert.equal(readInstaller(bad), null, String(bad).slice(0, 40))
  }
  // a source line deep in the body is not a header
  assert.equal(readInstaller(s.replace('# source: octomation/hello\n', '').replace('{ main', '# source: a/b\n{ main')), null)
})

test('render refuses names that would leave the quotes', () => {
  assert.throws(() => script({ repository: 'octomation/hel"lo' }), /not owner\/name/)
  assert.throws(() => script({ generator: 'a b' }), /generator/)
  assert.throws(() => script({ name: 'Hello' }), /kebab-case/)
})

test('the installer is POSIX sh: it parses, and shellcheck finds nothing', { skip: !HAS.shellcheck && 'shellcheck not on PATH' }, () => {
  const dir = scratch('render-')
  for (const ids of [['hello'], ['raw']]) {
    const file = join(dir, `${ids[0]}.sh`)
    writeFileSync(file, render(releaseModel(readDist(DIST), { ids }), { repository: SOURCE, name: 'hello' }))
    execFileSync('sh', ['-n', file])
    execFileSync('shellcheck', ['--shell=sh', '--severity=style', file])
  }
})

test('checkName and defaultName: kebab-case of at most 64 characters, nothing reserved', () => {
  assert.equal(checkName('maintainer'), 'maintainer')
  assert.equal(checkName('go-tool'), 'go-tool')
  // which names a catalog can serve is the catalog's rule
  for (const name of ['vendor', 'lookup', 'index', '404', 'icons', 'x'.repeat(64)]) assert.equal(checkName(name), name)
  for (const bad of ['', 'a/b', 'A', '-a', 'a--b', 'a.sh', 'x'.repeat(65)]) assert.throws(() => checkName(bad), bad)
  assert.equal(defaultName('Hello.World_2'), 'hello-world-2')
  assert.equal(scriptPath('hello'), 'catalog/hello/install.sh')
})

test('the installer names no address, whatever is asked of it', () => {
  const s = script({ url: 'https://install.octolab.org/hello', catalog: 'octolab/install' })
  assert.equal(s, script(), 'render takes no address')
  assert.doesNotMatch(s, /https:\/\/(?!github\.com)/, 'the only site it names is github.com')
  assert.doesNotMatch(s, /__URL__/)
})

test('a release name that spells a placeholder stays a name', () => {
  const m = model()
  m.platforms[0].file = 'hello__OWNER____X__.tar.gz'
  assert.match(render(m, { repository: SOURCE, name: 'hello' }), /FILE="hello__OWNER____X__\.tar\.gz"/)
})

// octolab/install reads the installers it serves: docs/catalog.mjs,
// parseInstallAction, matches these lines. Changing one breaks its build.
test('the lines the catalog of octolab/install parses', () => {
  const s = script()
  assert.match(s, /^# generator: octomation\/install-action(?:@\S+)?$/m)
  assert.match(s, /^# version: v1\.2\.3$/m)
  assert.match(s, /^# source: octomation\/hello$/m)
  assert.match(s, /^OWNER='octomation'$/m)
  assert.match(s, /^REPO='hello'$/m)
  assert.match(s, /^CHECKSUM_ALGORITHM='sha256'$/m)
  assert.match(s, /^\s*verify "\$\{tmpdir\}\/\$\{FILE\}"/m)
  assert.match(s, /^\s*CHECKSUM="hello_\$\{VERSION\}_checksums\.txt"$/m)
  const body = /^platform\(\) \{\n([\s\S]*?)\n\}$/m.exec(s)[1]
  const arms = [...body.matchAll(/^\s*([a-z0-9]+)\/([a-z0-9]+)\)\s*\n([\s\S]*?);;/gm)]
  assert.equal(arms.length, 7)
  assert.match(arms[0][3], /^\s*FILE="hello-\$\{TAG\}-darwin-amd64\.tar\.gz"$/m)
  assert.match(arms[0][3], /^\s*BINARIES="hello hello-helper"$/m)
})
