// End to end: the installer of the fixture release, generated from a real
// GoReleaser run, runs in sh, dash, bash and busybox against a fake
// github.com that serves the release's files. uname is faked to install
// every platform; the binary of the runner's own platform runs. Crafted
// releases cover the formats and the archives no GoReleaser would build.

import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

import { readArtifacts } from '../scripts/artifacts.mjs'
import { render } from '../scripts/installer.mjs'
import { runDistVersion } from '../scripts/preview.mjs'
import { runVersion } from '../scripts/version.mjs'
import { FakeGitHub, fixtureModel, fixtureRelease, HAS, SOURCE, TAG, scratch } from './fake.mjs'

const release = fixtureRelease()
// ci installs every tool: there a missing one fails instead of skipping
const strict = process.env.CI === 'true'
if (strict) for (const t of ['goreleaser', 'go', 'git', 'shellcheck', 'bash', 'curl', 'dash', 'busybox', 'wget', 'unzip', 'xz', 'zstd']) if (!HAS[t]) throw new Error(`CI: ${t} is not on PATH`)
const skip = !release && 'goreleaser, go or git not on PATH'
const SHELLS = [['sh'], HAS.dash && ['dash'], HAS.bash && ['bash', '--posix'], HAS.busybox && ['busybox', 'sh']].filter(Boolean)

const UNAME = {
  'linux/amd64': ['Linux', 'x86_64'],
  'linux/arm64': ['Linux', 'aarch64'],
  'linux/armv7': ['Linux', 'armv7l'],
  'linux/armv6': ['Linux', 'armv6l'],
  'linux/armv8l': ['Linux', 'armv8l'],
  'linux/loong64': ['Linux', 'loongarch64'],
  'darwin/arm64': ['Darwin', 'arm64'],
  'darwin/amd64': ['Darwin', 'x86_64'],
  'windows/amd64': ['MINGW64_NT-10.0-19045', 'x86_64'],
  'freebsd/amd64': ['FreeBSD', 'amd64'],
  'linux/riscv64': ['Linux', 'riscv64'],
}
// retag returns the files of the fixture release as another version would
// name them, the checksums file included; the archives keep their bytes.
function retag(files, version) {
  const rename = (s) => s.split('1.2.3').join(version)
  const out = new Map()
  for (const [name, bytes] of files) out.set(rename(name), name.endsWith('checksums.txt') ? Buffer.from(rename(bytes.toString('utf8'))) : bytes)
  return out
}

// ustar writes a tar archive of entries { name, data, link, mode }: links
// and names no tool would put in an archive on its own.
export function ustar(entries) {
  const blocks = []
  for (const e of entries) {
    const data = Buffer.from(e.data || '')
    const h = Buffer.alloc(512)
    h.write(e.name, 0, 100)
    h.write(`${(e.mode ?? 0o755).toString(8).padStart(7, '0')}\0`, 100)
    h.write('0000000\0', 108)
    h.write('0000000\0', 116)
    h.write(`${(e.link ? 0 : data.length).toString(8).padStart(11, '0')}\0`, 124)
    h.write('00000000000\0', 136)
    h.write('        ', 148)
    h.write(e.hard ? '1' : e.link ? '2' : e.dir ? '5' : '0', 156)
    if (e.link) h.write(e.link, 157, 100)
    h.write('ustar\u000000', 257)
    let sum = 0
    for (const b of h) sum += b
    h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
    blocks.push(h)
    if (!e.link && data.length) blocks.push(data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

const sha256 = (b) => createHash('sha256').update(b).digest('hex')
const TOOL = '#!/bin/sh\necho tool 2.0.0\n'

const HOST = `${process.platform}/${{ x64: 'amd64', arm64: 'arm64' }[process.arch] || process.arch}`

describe('the installer', { skip }, () => {
  let gh
  let url
  let work
  const scripts = {}

  before(async () => {
    gh = new FakeGitHub()
    gh.release(SOURCE, TAG, release.files)
    url = await gh.listen()
    work = scratch('sh-')
    for (const ids of [['hello'], ['raw']]) {
      const file = join(work, `install-${ids[0]}.sh`)
      writeFileSync(file, render(await fixtureModel(ids, release.dist), { repository: SOURCE, name: 'hello' }))
      scripts[ids[0]] = file
    }
  })
  after(() => gh.close())

  let n = 0
  // run runs an installer with a faked uname; it never sees the user's
  // HOME, BINDIR or GitHub variables.
  function run({ script = scripts.hello, platform = 'linux/amd64', args = [], shell = ['sh'], env = {}, path } = {}) {
    const dir = join(work, `run-${n++}`)
    const fake = join(dir, 'fakebin')
    mkdirSync(fake, { recursive: true })
    const [s, m] = UNAME[platform]
    writeFileSync(join(fake, 'uname'), `#!/bin/sh\ncase "$1" in -s) echo '${s}' ;; -m) echo '${m}' ;; -o) echo unknown ;; *) echo '${s}' ;; esac\n`)
    chmodSync(join(fake, 'uname'), 0o755)
    const vars = {
      PATH: `${fake}:${path || process.env.PATH}`,
      HOME: dir,
      TMPDIR: dir,
      INSTALLER_GITHUB_URL: url,
      ...env,
    }
    return new Promise((resolve) => {
      const child = spawn(shell[0], [...shell.slice(1), script, ...args], { cwd: dir, env: vars })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (d) => (stdout += d))
      child.stderr.on('data', (d) => (stderr += d))
      child.on('close', (status) => {
        const bin = join(dir, 'bin')
        const leftovers = readdirSync(dir).filter((f) => !['fakebin', 'bin', 'custom'].includes(f))
        resolve({ status, stdout, stderr, dir, bin, installed: existsSync(bin) ? readdirSync(bin).sort() : [], leftovers })
      })
    })
  }

  for (const shell of SHELLS) {
    test(`${shell.join(' ')}: installs the latest release into ./bin, verifies it and leaves nothing behind`, async () => {
      const r = await run({ shell })
      assert.equal(r.status, 0, r.stderr)
      assert.deepEqual(r.installed, ['hello', 'hello-helper'])
      assert.match(r.stderr, /found v1\.2\.3 for linux\/amd64/)
      assert.match(r.stderr, /installed \.\/bin\/hello\n/)
      assert.deepEqual(r.leftovers, [], 'the temporary directory is removed')
    })
  }

  for (const platform of ['linux/arm64', 'linux/armv7', 'linux/armv6', 'darwin/arm64', 'darwin/amd64']) {
    test(`installs ${platform}`, async () => {
      const r = await run({ platform })
      assert.equal(r.status, 0, r.stderr)
      assert.deepEqual(r.installed, ['hello', 'hello-helper'])
      assert.match(r.stderr, new RegExp(`found v1\\.2\\.3 for ${platform}`))
    })
  }

  test('installs windows from a zip, with .exe', { skip: !HAS.unzip && 'unzip not on PATH' }, async () => {
    const r = await run({ platform: 'windows/amd64' })
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(r.installed, ['hello-helper.exe', 'hello.exe'])
  })

  test('installs an uploaded binary, executable, under its build name', async () => {
    const r = await run({ script: scripts.raw, platform: 'linux/arm64' })
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(r.installed, ['hello'])
  })

  test(`the installed binary of this runner, ${HOST}, runs and reports the release`, { skip: !UNAME[HOST] && `no fixture build for ${HOST}` }, async () => {
    for (const script of [scripts.hello, scripts.raw]) {
      const r = await run({ script, platform: HOST, args: ['-b', 'custom/bin'] })
      assert.equal(r.status, 0, r.stderr)
      const out = await new Promise((resolve) => {
        const c = spawn(join(r.dir, 'custom/bin/hello'))
        let s = ''
        c.stdout.on('data', (d) => (s += d))
        c.on('close', () => resolve(s))
      })
      assert.equal(out, 'hello 1.2.3\n')
    }
  })

  // the installer is made from the configuration, so the one made at
  // v1.2.3 installs v1.3.0, a real release of the same configuration
  for (const shell of SHELLS) {
    test(`${shell.join(' ')}: the installer of v1.2.3 installs v1.3.0 and v1.2.3, both built by GoReleaser`, async () => {
      const next = fixtureRelease('v1.3.0')
      gh.release(SOURCE, 'v1.3.0', next.files, { latest: false })
      try {
        const platform = UNAME[HOST] ? HOST : 'linux/amd64'
        for (const tag of ['v1.3.0', 'v1.2.3']) {
          const r = await run({ shell, platform, args: [tag] })
          assert.equal(r.status, 0, r.stderr)
          assert.match(r.stderr, new RegExp(`found ${tag.replaceAll('.', '\\.')} for ${platform}`))
          assert.deepEqual(r.installed, platform.startsWith('windows') ? ['hello-helper.exe', 'hello.exe'] : ['hello', 'hello-helper'])
          if (!UNAME[HOST]) continue
          const out = await new Promise((resolve) => {
            const c = spawn(join(r.bin, 'hello'))
            let o = ''
            c.stdout.on('data', (d) => (o += d))
            c.on('close', () => resolve(o))
          })
          assert.equal(out, `hello ${tag.slice(1)}\n`)
        }
      } finally {
        gh.releases.delete(`${SOURCE}@v1.3.0`)
      }
    })
  }

  test('-b and BINDIR choose the directory; a tag argument the release', async () => {
    let r = await run({ args: ['-b', 'custom/bin', TAG] })
    assert.equal(r.status, 0, r.stderr)
    assert.ok(existsSync(join(r.dir, 'custom/bin/hello')))
    r = await run({ env: { BINDIR: 'custom' } })
    assert.equal(r.status, 0, r.stderr)
    assert.ok(existsSync(join(r.dir, 'custom/hello')))
  })

  test('latest is the latest release', async () => {
    const r = await run({ args: ['latest'] })
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stderr, /checking GitHub for the latest release/)
  })

  // a Rust release: the model of the real GoReleaser run of
  // tests/fixtures/matrix/rust, whose two archives are crafted here
  for (const shell of SHELLS) {
    test(`${shell.join(' ')}: the installer of a Rust build installs both Macs and nothing else`, async () => {
      const repo = 'acme/rusty'
      const files = new Map()
      const sums = []
      for (const arch of ['amd64', 'arm64']) {
        const name = `rusty_1.2.3_darwin-${arch}.tar.gz`
        const bytes = gzipSync(ustar([{ name: 'rusty', data: `#!/bin/sh\necho rusty 1.2.3 darwin/${arch}\n` }]))
        files.set(name, bytes)
        sums.push(`${sha256(bytes)}  ${name}`)
      }
      files.set('checksums.txt', Buffer.from(`${sums.join('\n')}\n`))
      gh.release(repo, 'v1.2.3', files)
      const script = join(work, `install-rusty-${n++}.sh`)
      writeFileSync(script, render(await fixtureModel([], fileURLToPath(new URL('./fixtures/matrix/rust/dist', import.meta.url))), { repository: repo, name: 'rusty' }))
      for (const platform of ['darwin/arm64', 'darwin/amd64']) {
        const r = await run({ script, shell, platform })
        assert.equal(r.status, 0, r.stderr)
        assert.match(r.stderr, new RegExp(`found v1\\.2\\.3 for ${platform}`))
        assert.deepEqual(r.installed, ['rusty'])
        // the archive of the machine, not the other one
        assert.match(readFileSync(join(r.bin, 'rusty'), 'utf8'), new RegExp(`darwin/${platform.split('/')[1]}\\n$`))
      }
      const r = await run({ script, shell, platform: 'linux/amd64' })
      assert.equal(r.status, 1)
      assert.match(r.stderr, /linux\/amd64 is not supported by acme\/rusty v1\.2\.3; supported: darwin\/amd64 darwin\/arm64/)
      assert.deepEqual(r.installed, [])
    })
  }

  // craft publishes octomation/tool v2.0.0 with one linux/amd64 file and
  // returns its installer, rendered from a model of that file
  async function craft({ format, bytes, binaries = ['tool'], wrap = '', ext = format, artifact = {} }) {
    const repo = 'octomation/tool'
    const name = `tool_2.0.0_linux_amd64${ext === 'binary' ? '' : `.${ext}`}`
    gh.release(repo, 'v2.0.0', new Map([[name, bytes], ['checksums.txt', Buffer.from(`${sha256(bytes)}  ${name}\n`)]]))
    // a crafted release has no configuration: its model is what it holds
    const model = readArtifacts({
      metadata: { project_name: 'tool', tag: 'v2.0.0', version: '2.0.0' },
      artifacts: [
        { type: 'Archive', name, goos: 'linux', goarch: 'amd64', extra: { ID: 'tool', Format: format, Binaries: binaries, WrappedIn: wrap, Checksum: `sha256:${sha256(bytes)}` }, ...artifact },
        { type: 'Checksum', name: 'checksums.txt' },
      ],
    })
    const file = join(work, `install-tool-${n++}.sh`)
    writeFileSync(file, render(model, { repository: repo, name: 'tool' }))
    return file
  }

  test('a binary that is a symbolic link is refused: it would copy what it points at', async () => {
    const script = await craft({ format: 'tar.gz', bytes: gzipSync(ustar([{ name: 'tool', link: '/etc/passwd' }])) })
    const r = await run({ script })
    assert.equal(r.status, 1)
    // tar lists it as a link before extraction; the check of the installed
    // path stands behind, for a tar whose listing hides it
    assert.match(r.stderr, /tool_2\.0\.0_linux_amd64\.tar\.gz(: tool is a symbolic link| has a link or a special file: .*tool -> \/etc\/passwd)/)
    assert.deepEqual(r.installed, [])
  })

  test('a binary under a linked directory is refused', async () => {
    const script = await craft({ format: 'tar.gz', wrap: 'w', binaries: ['sh'], bytes: gzipSync(ustar([{ name: 'w', link: '/bin' }])) })
    const r = await run({ script })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /w\/sh is a symbolic link| has a link or a special file: .*w -> \/bin/)
    assert.deepEqual(r.installed, [])
  })

  test('a hard link, or a link anywhere in the archive, is refused before extraction', async () => {
    for (const entries of [
      [{ name: 'tool', link: '/etc/passwd', hard: true }],
      [{ name: 'tool', data: TOOL }, { name: 'docs', link: '/etc' }],
      // a link, then a file through it: written outside if extracted
      [{ name: 'd', link: '/tmp' }, { name: 'd/evil', data: 'x' }, { name: 'tool', data: TOOL }],
    ]) {
      const script = await craft({ format: 'tar.gz', bytes: gzipSync(ustar(entries)) })
      const r = await run({ script })
      assert.equal(r.status, 1, JSON.stringify(entries))
      assert.match(r.stderr, /has a link or a special file/)
      assert.deepEqual(r.installed, [])
    }
  })

  // regular() on what each tar prints: GNU tar, bsdtar and busybox tar,
  // whichever of them this runner has
  test('regular() tells links from names in the listings of GNU tar, bsdtar and busybox tar', () => {
    const fn = readFileSync(new URL('../scripts/installer.sh', import.meta.url), 'utf8').match(/^regular\(\) \{[\s\S]*?\n\}\n/m)[0]
    const check = (names, verbose) => {
      const dir = scratch('regular-')
      writeFileSync(join(dir, 'l'), `${names.join('\n')}\n`)
      writeFileSync(join(dir, 'v'), `${verbose.join('\n')}\n`)
      try {
        execFileSync('sh', ['-c', `fail() { echo "$*"; exit 1; }\nFILE=x\n${fn}regular l v`], { cwd: dir, encoding: 'utf8' })
        return 'ok'
      } catch (err) {
        return err.stdout.trim()
      }
    }
    const benign = ['tool', 'a -> b.txt', 'notes link to upstream.txt', 'docs/']
    // GNU tar
    assert.equal(check(benign, [
      '-rwxr-xr-x 0/0 9 1970-01-01 00:00 tool',
      '-rw-r--r-- 0/0 1 1970-01-01 00:00 a -> b.txt',
      '-rw-r--r-- 0/0 1 1970-01-01 00:00 notes link to upstream.txt',
      'drwxr-xr-x 0/0 0 1970-01-01 00:00 docs/',
    ]), 'ok')
    assert.match(check(['tool'], ['hrwxr-xr-x 0/0 0 1970-01-01 00:00 tool link to etc/passwd']), /has a link or a special file/)
    // bsdtar
    assert.equal(check(benign, [
      '-rwxr-xr-x  0 0      0           9 Jan  1  1970 tool',
      '-rw-r--r--  0 0      0           1 Jan  1  1970 a -> b.txt',
      '-rw-r--r--  0 0      0           1 Jan  1  1970 notes link to upstream.txt',
      'drwxr-xr-x  0 0      0           0 Jan  1  1970 docs/',
    ]), 'ok')
    assert.match(check(['passwd'], ['hrwxr-xr-x  0 0      0           0 Jan  1  1970 passwd link to /etc/passwd']), /link or a special/)
    assert.match(check(['passwd'], ['lrwxr-xr-x  0 0      0           0 Jan  1  1970 passwd -> /etc/passwd']), /link or a special/)
    // busybox tar: a hard link is a regular line with -> target
    assert.equal(check(benign, [
      '-rwxr-xr-x 0/0         9 1970-01-01 00:00:00 tool',
      '-rw-r--r-- 0/0         1 1970-01-01 00:00:00 a -> b.txt',
      '-rw-r--r-- 0/0         1 1970-01-01 00:00:00 notes link to upstream.txt',
      'drwxr-xr-x 0/0         0 1970-01-01 00:00:00 docs/',
    ]), 'ok')
    for (const line of ['-rwxr-xr-x 0/0 0 1970-01-01 00:00:00 tool -> /etc/passwd', '-rwxr-xr-x 0/0 0 1970-01-01 00:00:00 passwd -> /etc/passwd', '-rwxr-xr-x 0/0 0 1970-01-01 00:00:00 passwd -> a passwd']) {
      const name = line.split(' ').at(-3) === '->' ? line.split(' ').at(-3 - 1) : line.split(' ')[5]
      assert.match(check([name], [line]), /link or a special/, line)
    }
    // a hard link to itself, as busybox lists it
    assert.match(check(['T'], ['-rw-r--r-- 0/0 0 1970-01-01 00:00:00 T -> T']), /link or a special/)
    // a device, a fifo, and listings of different lengths
    assert.match(check(['dev'], ['crw-r--r-- 0/0 0,0 1970-01-01 00:00 dev']), /link or a special/)
    assert.match(check(['p'], ['prw-r--r-- 0/0 0 1970-01-01 00:00 p']), /link or a special/)
    assert.match(check(['a', 'b'], ['-rw-r--r-- 0/0 1 1970-01-01 00:00 a']), /the listings differ/)
  })

  test('a regular file whose name reads like a link installs', async () => {
    const entries = [
      { name: 'tool', data: TOOL },
      { name: 'a -> b.txt', data: 'x', mode: 0o644 },
      { name: 'notes link to upstream.txt', data: 'x', mode: 0o644 },
      { name: 'docs/', dir: true },
      { name: 'docs/README.md', data: 'x', mode: 0o644 },
    ]
    const script = await craft({ format: 'tar.gz', bytes: gzipSync(ustar(entries)) })
    const r = await run({ script })
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(r.installed, ['tool'])
  })

  test('an archive member outside its directory is refused before extraction', async () => {
    for (const evil of ['../evil', '/tmp/evil', 'a/../../evil']) {
      const script = await craft({ format: 'tar.gz', bytes: gzipSync(ustar([{ name: 'tool', data: TOOL }, { name: evil, data: 'x' }])) })
      const r = await run({ script })
      assert.equal(r.status, 1, evil)
      assert.match(r.stderr, /has a member outside its directory/)
      assert.deepEqual(r.installed, [])
      assert.equal(existsSync(join(r.dir, 'evil')), false)
    }
  })

  test('tar.xz, tar.zst, tar, gz and a bare binary install', async () => {
    const tar = ustar([{ name: 'tool', data: TOOL }])
    const cases = [
      ['tar', tar],
      ['gz', gzipSync(Buffer.from(TOOL))],
      ['binary', Buffer.from(TOOL)],
    ]
    if (HAS.xz) cases.push(['tar.xz', execFileSync('xz', ['-c'], { input: tar })])
    if (HAS.zstd) cases.push(['tar.zst', execFileSync('zstd', ['-q', '-c'], { input: tar })])
    for (const [format, bytes] of cases) {
      // a gz is never wrapped, whatever artifacts.json says
      const script = await craft({ format, bytes, wrap: format === 'gz' ? 'tool_2.0.0' : '' })
      const r = await run({ script })
      assert.equal(r.status, 0, `${format}: ${r.stderr}`)
      assert.deepEqual(r.installed, ['tool'], format)
      assert.equal(readFileSync(join(r.bin, 'tool'), 'utf8'), TOOL)
      assert.equal(statSync(join(r.bin, 'tool')).mode & 0o777, 0o755)
    }
  })

  test('a zstd frame that does not decompress installs nothing', { skip: !HAS.zstd && 'zstd not on PATH' }, async () => {
    const good = execFileSync('zstd', ['-q', '-c'], { input: ustar([{ name: 'tool', data: TOOL }]) })
    // the checksum matches these bytes: only decompression can catch them
    const bad = Buffer.concat([good.subarray(0, good.length - 4), Buffer.from([0, 0, 0, 0])])
    const script = await craft({ format: 'tar.zst', bytes: bad })
    const r = await run({ script })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /zstd cannot decompress it/)
    assert.deepEqual(r.installed, [])
  })

  test('an installer cut short anywhere in its last line runs nothing', async () => {
    const text = readFileSync(scripts.hello, 'utf8')
    const last = text.lastIndexOf('\n', text.length - 2) + 1
    // text.length - 1 is the whole command without its newline: complete
    for (let cut = last; cut < text.length - 1; cut++) {
      const file = join(work, `cut-${cut}.sh`)
      writeFileSync(file, text.slice(0, cut))
      const before = gh.requests.length
      const r = await run({ script: file, args: ['-h'] })
      assert.equal(gh.requests.length, before, `cut at ${cut - last}: contacted GitHub`)
      assert.doesNotMatch(r.stdout, /Usage/, `cut at ${cut - last}: main ran`)
    }
    const r = await run({ args: ['-h'] })
    assert.match(r.stdout, /Usage/)
  })

  for (const shell of SHELLS) {
    test(`${shell.join(' ')}: a tag before since gets where the older releases are, and nothing is asked of GitHub`, async () => {
      const file = join(work, `install-since-${shell[0]}.sh`)
      writeFileSync(file, render(await fixtureModel(['hello'], release.dist), { repository: SOURCE, name: 'hello', since: 'v1.2.3' }))
      for (const tag of ['v1.2.2', 'v0.9.0', 'v1.2.3-rc.1', 'v1.1.99']) {
        const before = gh.requests.length
        const r = await run({ script: file, shell, args: [tag] })
        assert.equal(r.status, 1, tag)
        assert.equal(r.stderr, `hello: error: this installer installs hello from v1.2.3; older releases are at ${url}/octomation/hello/releases\n`, tag)
        assert.equal(gh.requests.length, before, `${tag}: asked GitHub`)
        assert.deepEqual(r.installed, [])
      }
      // since itself, and a later tag, are asked of GitHub
      let r = await run({ script: file, shell, args: ['v1.2.3'] })
      assert.equal(r.status, 0, r.stderr)
      r = await run({ script: file, shell, args: ['v1.10.0'] })
      assert.match(r.stderr, /no release v1\.10\.0 at/)
    })
  }

  test('-h names since', async () => {
    const r = await run({ args: ['-h'] })
    assert.match(r.stdout, /^ {2}tag a release tag from v1\.2\.3 on, or latest: the latest release by default$/m)
  })

  test('a tag without a release fails before downloading anything', async () => {
    const r = await run({ args: ['v9.9.9'] })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /no release v9\.9\.9 at/)
    assert.deepEqual(r.installed, [])
  })

  test('an armv8l userland takes the armv7 build; loongarch64 is loong64', async () => {
    let r = await run({ platform: 'linux/armv8l' })
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stderr, /found v1\.2\.3 for linux\/armv7/)
    r = await run({ platform: 'linux/loong64' })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /linux\/loong64 is not supported/)
  })

  test('flags after the tag are refused, not ignored', async () => {
    const r = await run({ args: [TAG, '-b', 'custom'] })
    assert.equal(r.status, 2)
    assert.match(r.stderr, /flags go before the tag: v1\.2\.3 -b custom/)
    assert.deepEqual(r.installed, [])
  })

  test('a tag with shell in it is refused', async () => {
    const r = await run({ args: ['v1;id'] })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /not a release tag/)
  })

  test('an unsupported platform names the supported ones', async () => {
    for (const platform of ['freebsd/amd64', 'linux/riscv64']) {
      const r = await run({ platform })
      assert.equal(r.status, 1)
      assert.match(r.stderr, /is not supported by octomation\/hello v1\.2\.3; supported: darwin\/amd64 darwin\/arm64 linux\/amd64/)
    }
  })

  test('a checksum mismatch installs nothing', async () => {
    const files = retag(release.files, '1.2.4')
    const name = 'hello-v1.2.4-linux-amd64.tar.gz'
    files.set(name, Buffer.concat([files.get(name), Buffer.from('tampered')]))
    gh.release(SOURCE, 'v1.2.4', files)
    try {
      const r = await run()
      assert.equal(r.status, 1)
      assert.match(r.stderr, /found v1\.2\.4/)
      assert.match(r.stderr, /hello-v1\.2\.4-linux-amd64\.tar\.gz: sha256 is [0-9a-f]{64}, hello_1\.2\.4_checksums\.txt expects/)
      assert.deepEqual(r.installed, [])
      assert.deepEqual(r.leftovers, [])
    } finally {
      gh.releases.delete(`${SOURCE}@v1.2.4`)
    }
  })

  test('a missing archive fails with its URL', async () => {
    const files = retag(release.files, '1.2.5')
    files.delete('hello-v1.2.5-linux-amd64.tar.gz')
    gh.release(SOURCE, 'v1.2.5', files)
    try {
      const r = await run({ args: ['v1.2.5'] })
      assert.equal(r.status, 1)
      assert.match(r.stderr, /cannot download http:\/\/127\.0\.0\.1:\d+\/octomation\/hello\/releases\/download\/v1\.2\.5\/hello-v1\.2\.5-linux-amd64\.tar\.gz/)
    } finally {
      gh.releases.delete(`${SOURCE}@v1.2.5`)
    }
  })

  test('-h prints the usage and the platforms, an unknown flag exits 2', async () => {
    let r = await run({ args: ['-h'] })
    assert.equal(r.status, 0)
    assert.match(r.stdout, /^Installs hello from https:\/\/github\.com\/octomation\/hello\/releases\n/)
    assert.match(r.stdout, /Usage: curl -sSf URL \| sh -s -- \[-b bindir\] \[-d\] \[-x\] \[tag\]\n {2}URL the address this script is served at\n/)
    assert.match(r.stdout, /Platforms: darwin\/amd64 darwin\/arm64 linux\/amd64 linux\/arm64 linux\/armv6 linux\/armv7 windows\/amd64/)
    r = await run({ args: ['-z'] })
    assert.equal(r.status, 2)
  })

  test('-d logs the downloads and the checksum', async () => {
    const r = await run({ args: ['-d'] })
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stderr, /debug: downloading http:\/\/.*hello-v1\.2\.3-linux-amd64\.tar\.gz/)
    assert.match(r.stderr, /debug: hello-v1\.2\.3-linux-amd64\.tar\.gz: sha256 [0-9a-f]{64}/)
  })

  test('wget works where curl is missing', { skip: !HAS.wget && 'wget not on PATH' }, async () => {
    // a PATH of the tools the installer needs, without curl
    const tools = join(work, 'tools')
    mkdirSync(tools, { recursive: true })
    for (const t of ['sh', 'wget', 'tar', 'gzip', 'mktemp', 'tr', 'sed', 'awk', 'cut', 'id', 'install', 'mkdir', 'rm', 'cp', 'cat', 'shasum', 'sha256sum', 'openssl', 'perl', 'grep', 'head', 'ls', 'getconf']) {
      try {
        const p = execFileSync('sh', ['-c', `command -v ${t}`], { encoding: 'utf8' }).trim()
        if (p.startsWith('/')) execFileSync('ln', ['-sf', p, join(tools, t)])
      } catch {}
    }
    const r = await run({ path: tools })
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(r.installed, ['hello', 'hello-helper'])
  })
})

// version-command: publish installs the release for the runner's platform
// with the installer and runs the command; check runs it from the archive
// of a dist directory. Both look for the version in what it prints.
describe('version-command', { skip }, () => {
  let gh
  let url
  before(async () => {
    gh = new FakeGitHub()
    gh.release(SOURCE, TAG, release.files)
    url = await gh.listen()
  })
  after(() => gh.close())

  test('runVersion installs the release with the installer and finds the version', async () => {
    const model = await fixtureModel(['hello'], release.dist)
    const env = { INSTALLER_GITHUB_URL: url }
    const o = { model, repository: SOURCE, name: 'hello', command: 'hello', env }
    assert.equal((await runVersion({ ...o, version: '1.2.3' })).status, 'ok')
    const missing = await runVersion({ ...o, version: '1.2.30' })
    assert.deepEqual(missing, { status: 'no-version', output: 'hello 1.2.3' })
    assert.equal((await runVersion({ ...o, version: '1.2.3', platform: 'plan9/amd64' })).status, 'no-platform')
  })

  test('runDistVersion runs the archive of a dist directory for this machine', async () => {
    const model = await fixtureModel(['hello'], release.dist)
    assert.equal((await runDistVersion({ model, dist: release.dist, command: 'hello', version: '1.2.3' })).status, 'ok')
    assert.equal((await runDistVersion({ model, dist: release.dist, command: 'hello', version: '0.0.1' })).status, 'no-version')
    assert.equal((await runDistVersion({ model, dist: release.dist, command: 'hello', version: '1.2.3', platform: 'plan9/amd64' })).status, 'no-archive')
  })
})
