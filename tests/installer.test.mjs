// The rendered installer as text: its bytes, its header, its names; and the
// catalog names.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { readDist, releaseModel } from '../scripts/artifacts.mjs'
import { checkName, defaultName, header, render, scriptPath, scriptURL, siteOf } from '../scripts/installer.mjs'
import { DIST, HAS, SOURCE, scratch } from './fake.mjs'

const URL_HELLO = 'https://install.octolab.org/hello'

const model = () => releaseModel(readDist(DIST), { ids: ['hello'] })
const script = (opts = {}) => render(model(), { repository: SOURCE, name: 'hello', generator: 'octomation/install-action@v0.1.0', url: URL_HELLO, ...opts })

test('the installer names its source, release and generator in its header', () => {
  const s = script()
  assert.ok(s.startsWith('#!/bin/sh\n# https://install.octolab.org/hello: installs hello, hello-helper from the GitHub releases of octomation/hello.\n'))
  assert.deepEqual(header(s), { kind: 'install-action', source: SOURCE, version: 'v1.2.3', generator: 'octomation/install-action@v0.1.0' })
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
    writeFileSync(file, render(releaseModel(readDist(DIST), { ids }), { repository: SOURCE, name: 'hello', url: URL_HELLO }))
    execFileSync('sh', ['-n', file])
    execFileSync('shellcheck', ['--shell=sh', '--severity=style', file])
  }
})

test('checkName and defaultName: kebab-case, not a path of the catalog', () => {
  assert.equal(checkName('maintainer'), 'maintainer')
  assert.equal(checkName('go-tool'), 'go-tool')
  for (const bad of ['', 'a/b', 'A', '-a', 'a--b', 'a.sh', 'vendor', 'lookup', 'index', '404', 'icons', 'x'.repeat(65)]) assert.throws(() => checkName(bad), bad)
  assert.equal(defaultName('Hello.World_2'), 'hello-world-2')
  assert.equal(scriptPath('hello'), 'dist/hello')
})

test('siteOf: the website of the catalog, when it is a plain https URL', () => {
  assert.equal(siteOf('https://install.octolab.org'), 'https://install.octolab.org/')
  assert.equal(siteOf(' https://example.org/tools/ '), 'https://example.org/tools/')
  for (const h of [null, '', 'http://a.b/', 'https://a.b/?x=1', "https://h/it's/", 'install.octolab.org']) assert.equal(siteOf(h), null, String(h))
})

test('scriptURL: under the catalog site, else the raw file of the catalog on GitHub', () => {
  assert.equal(scriptURL('hello', { site: 'https://install.octolab.org' }), 'https://install.octolab.org/hello')
  assert.equal(scriptURL('hello', { site: 'https://example.org/tools/', catalog: 'a/b' }), 'https://example.org/tools/hello')
  assert.equal(scriptURL('hello', { catalog: 'octolab/install' }), 'https://raw.githubusercontent.com/octolab/install/main/dist/hello')
  for (const site of ['http://a.b/', 'https://a.b/?x=1', 'https://a.b/#x', 'https://u:p@a.b/', 'https://a.b/x y', 'https://h/;id|sh;/', "https://h/it's/", 'https://a.b/$x', 'not a url']) {
    assert.throws(() => scriptURL('hello', { site }), /^Error: the website .* is not a plain https URL: letters, digits and \. _ ~ : \/ % \+ - only$/, site)
  }
  assert.throws(() => scriptURL('hello'), /set catalog-repository$/)
  assert.throws(() => scriptURL('hello', { names: { site: '--catalog-url', catalog: '--catalog' } }), /set --catalog-url, or --catalog$/)
})

test('render refuses a URL that would leave its quotes', () => {
  for (const url of [undefined, 'http://a.b/hello', 'https://a.b/$(id)', 'https://a.b/`id`', "https://a.b/'", 'https://a.b/\\']) {
    assert.throws(() => script({ url }), /is not a plain https URL/, String(url))
  }
})

test('header reads the source of a godownloader script, and nothing of a foreign file', () => {
  const legacy = readFileSync(new URL('./fixtures/godownloader.sh', import.meta.url), 'utf8')
  assert.deepEqual(header(legacy), { kind: 'godownloader', source: 'octomation/maintainer', version: null })
  assert.deepEqual(header('#!/bin/sh\necho hi\n'), { kind: 'unknown', source: null, version: null })
  // a source line deep in the body is not a header
  assert.equal(header(`${'#\n'.repeat(30)}# source: a/b\n# version: v1.0.0\n# generator: x\n`).kind, 'unknown')
})

test('a release name that spells a placeholder stays a name', () => {
  const m = model()
  m.platforms[0].file = 'hello__OWNER____X__.tar.gz'
  assert.match(render(m, { repository: SOURCE, name: 'hello', url: URL_HELLO }), /FILE="hello__OWNER____X__\.tar\.gz"/)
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
