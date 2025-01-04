// The model made from the GoReleaser configuration of a project: what its
// releases hold per platform, with ${VERSION} and ${TAG} where a name
// depends on the release. The configuration is read with the pinned cue;
// where GoReleaser left a value out, the defaults of DEFAULTS apply, those
// of the GoReleaser version ci pins. A publication then compares the model
// with what GoReleaser built for the release at hand (witness), so a
// GoReleaser whose defaults differ is a refusal, not a wrong installer.
// See docs/content/docs/model.md.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'

import { choose, expand, finish, platformKey, RefusedError, releaseOf, SAFE } from './artifacts.mjs'
import { evaluate, releaseFields, value } from './template.mjs'
import { parseYaml, YamlError } from './yaml.mjs'

// GORELEASER is the version whose defaults DEFAULTS are: the one ci pins.
export const GORELEASER = 'v2.20.3'

// CONFIG_NAMES are the files GoReleaser reads, in its order.
export const CONFIG_NAMES = ['.goreleaser.yml', '.goreleaser.yaml', 'goreleaser.yml', 'goreleaser.yaml']

const SUFFIX = '{{ .Version }}_{{ .Os }}_{{ .Arch }}{{ with .Arm }}v{{ . }}{{ end }}{{ with .Mips }}_{{ . }}{{ end }}{{ if not (eq .Amd64 "v1") }}{{ .Amd64 }}{{ end }}'

// DEFAULTS of GoReleaser GORELEASER for the keys the model reads.
export const DEFAULTS = {
  builder: 'go',
  goos: ['linux', 'darwin', 'windows'],
  goarch: ['amd64', 'arm64', '386'],
  goamd64: 'v1',
  go386: 'sse2',
  goarm: '6',
  goarm64: 'v8.0',
  gomips: 'hardfloat',
  goppc64: 'power8',
  goriscv64: 'rva20u64',
  archiveId: 'default',
  formats: ['tar.gz'],
  archiveName: `{{ .ProjectName }}_${SUFFIX}`,
  binaryName: `{{ .Binary }}_${SUFFIX}`,
  universalName: '{{ .ProjectName }}',
  checksumName: '{{ .ProjectName }}_{{ .Version }}_checksums.txt',
  algorithm: 'sha256',
}

// the first-class targets of go_first_class and go_118_first_class
const FIRST_CLASS = ['darwin_amd64', 'darwin_arm64', 'linux_386', 'linux_amd64', 'linux_arm', 'linux_arm64', 'windows_386', 'windows_amd64']
// GOOS and GOARCH pairs Go builds, from go tool dist list as GoReleaser lists them
const VALID = new Set(
  'aixppc64 android386 androidamd64 androidarm androidarm64 darwinamd64 darwinarm64 dragonflyamd64 freebsd386 freebsdamd64 freebsdarm freebsdarm64 illumosamd64 iosarm64 jswasm wasip1wasm linux386 linuxamd64 linuxarm linuxarm64 linuxppc64 linuxppc64le linuxmips linuxmipsle linuxmips64 linuxmips64le linuxs390x linuxriscv64 linuxloong64 netbsd386 netbsdamd64 netbsdarm netbsdarm64 openbsd386 openbsdamd64 openbsdarm openbsdarm64 plan9386 plan9amd64 plan9arm solarisamd64 solarissparc solarissparc64 windowsarm64 windows386 windowsamd64 openbsdriscv64'.split(' '),
)
// the variant key of each GOARCH: the field of the target, and of DEFAULTS
const VARIANT = { amd64: 'goamd64', 386: 'go386', arm: 'goarm', arm64: 'goarm64', mips: 'gomips', mipsle: 'gomips', mips64: 'gomips', mips64le: 'gomips', ppc64: 'goppc64', ppc64le: 'goppc64', riscv64: 'goriscv64' }
const VARIANTS = ['goamd64', 'go386', 'goarm', 'goarm64', 'gomips', 'goppc64', 'goriscv64']

// The builds of Rust, as GoReleaser GORELEASER makes them (its
// internal/builders/rust and internal/builders/buildtarget).
// RUST_TARGETS are the targets it builds, all_targets.txt there.
export const RUST_TARGETS = [
  'aarch64-apple-darwin',
  'aarch64-pc-windows-gnullvm',
  'aarch64-pc-windows-msvc',
  'aarch64-unknown-linux-gnu',
  'aarch64-unknown-linux-musl',
  'arm-unknown-linux-gnueabi',
  'arm-unknown-linux-gnueabihf',
  'armv7-unknown-linux-gnueabihf',
  'arm-unknown-linux-musleabihf',
  'armv7-unknown-linux-musleabihf',
  'i686-pc-windows-gnu',
  'i686-pc-windows-msvc',
  'i686-unknown-linux-gnu',
  'loongarch64-unknown-linux-gnu',
  'loongarch64-unknown-linux-musl',
  'powerpc-unknown-linux-gnu',
  'powerpc64-unknown-linux-gnu',
  'powerpc64le-unknown-linux-gnu',
  'riscv64gc-unknown-linux-gnu',
  'riscv64gc-unknown-linux-musl',
  's390x-unknown-linux-gnu',
  'x86_64-apple-darwin',
  'x86_64-pc-windows-gnu',
  'x86_64-pc-windows-msvc',
  'x86_64-unknown-freebsd',
  'x86_64-unknown-illumos',
  'x86_64-unknown-linux-gnu',
  'x86_64-unknown-linux-musl',
  'x86_64-unknown-netbsd',
]
// RUST_DEFAULT_TARGETS are the targets of a build that lists none.
export const RUST_DEFAULT_TARGETS = ['x86_64-unknown-linux-gnu', 'x86_64-apple-darwin', 'x86_64-pc-windows-gnu', 'aarch64-unknown-linux-gnu', 'aarch64-apple-darwin']
// the GOARCH of the architecture of a target, buildtarget.Goarch; any
// other architecture is its own name
const RUST_ARCH = { aarch64: 'arm64', x86_64: 'amd64', i386: '386', i586: '386', i686: '386', x86: '386', loongarch64: 'loong64', powerpc: 'ppc', powerpc64: 'ppc64', powerpc64le: 'ppc64le', riscv64: 'riscv64', riscv64gc: 'riscv64', s390x: 's390x', arm: 'arm', armv7: 'arm', wasm32: 'wasm' }
// the GOARM of the architecture of a target, getArmVersion
const RUST_ARM = { arm: '6', armv5te: '5', armv7: '7', armv7a: '7', armv7r: '7' }
// the keys of a build GoReleaser refuses for builder rust: those of the Go
// toolchain (ValidateNonGoConfig) and main (WithDefaults)
const RUST_REFUSED = ['ldflags', 'goos', 'goarch', 'goamd64', 'go386', 'goarm', 'goarm64', 'gomips', 'goppc64', 'goriscv64', 'ignore', 'buildmode', 'tags', 'asmflags', 'overrides', 'main']

const refuse = (message) => {
  throw new RefusedError(message)
}

// parseConfigYaml reads a YAML configuration in pure JS without cue: zero
// network calls and zero subprocesses. Used by check / preview and verify-dist.
export function parseConfigYaml(text, file, opts) {
  let cfg
  try {
    cfg = parseYaml(text, opts)
  } catch (err) {
    if (err instanceof YamlError) refuse(`${file}: not valid YAML: ${err.message}`)
    throw err
  }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) refuse(`${file}: not a mapping`)
  return cfg
}

// parseConfig reads a YAML configuration with cue: the object it holds.
export function parseConfig(cue, text, file) {
  const dir = mkdtempSync(join(tmpdir(), 'install-config-'))
  try {
    const path = join(dir, 'config.yaml')
    writeFileSync(path, text)
    let out
    try {
      out = execFileSync(cue, ['export', '--out', 'json', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
    } catch (err) {
      if (err.status === undefined || err.status === null) throw err
      refuse(`${file}: not YAML cue reads: ${`${err.stderr || ''}`.replaceAll(dir, '.').trim().split('\n')[0]}`)
    }
    const cfg = JSON.parse(out)
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) refuse(`${file}: not a mapping`)
    return cfg
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// --- the keys the model reads --------------------------------------------------------

// Outside the five templates of an installer, nothing the model reads may
// be a template: GoReleaser evaluates more keys, and a condition there
// would let a release decide what it holds.
const noTemplate = (v, key) => {
  if (typeof v === 'string' && v.includes('{{')) refuse(`${key}: ${JSON.stringify(v)} is a template; the action reads a plain value here, so that a release decides nothing`)
  return v
}

function scalar(v, key) {
  if (v === undefined || v === null) return ''
  if (typeof v === 'number') return String(v)
  if (typeof v !== 'string') refuse(`${key}: ${JSON.stringify(v)} is not a string`)
  return noTemplate(v, key)
}

function list(v, key) {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) refuse(`${key}: ${JSON.stringify(v)} is not a list`)
  return v.map((x, i) => scalar(x, `${key}[${i}]`))
}

// flag reads a boolean the way GoReleaser does: true, or a string that is
// "true" in any case after trimming.
function flag(v, key) {
  if (v === undefined || v === null || v === false) return false
  if (v === true) return true
  if (typeof v !== 'string') refuse(`${key}: ${JSON.stringify(v)} is not a boolean`)
  return noTemplate(v, key).trim().toLowerCase() === 'true'
}

const template = (v, key, fallback) => {
  if (v === undefined || v === null || v === '') return fallback
  if (typeof v !== 'string') refuse(`${key}: ${JSON.stringify(v)} is not a string`)
  return v
}

// --- the builds ----------------------------------------------------------------------

// fixTarget completes a target of a build's targets list with the default
// variant of its GOARCH.
function fixTarget(t) {
  const parts = t.split('_')
  const key = VARIANT[parts[1]]
  return parts.length === 2 && key ? `${t}_${DEFAULTS[key]}` : t
}

// parseTarget reads goos_goarch[_variant] into the fields of an artifact.
function parseTarget(t, key) {
  const [goos, goarch, extra, ...rest] = t.split('_')
  if (!goos || !goarch || rest.length) refuse(`${key}: ${t} is not a build target`)
  const a = { goos, goarch }
  const field = VARIANT[goarch]
  if (extra && field) {
    if (field === 'goarm') {
      const [v, abi] = extra.split(',')
      a.goarm = v
      if (abi) a.abi = abi
    } else a[field] = extra
  }
  return a
}

function targetsOf(build, key) {
  const explicit = list(build.targets, `${key}.targets`)
  if (explicit.length) {
    const set = new Set()
    for (const t of explicit) {
      if (t === 'go_first_class' || t === 'go_118_first_class') FIRST_CLASS.forEach((x) => set.add(fixTarget(x)))
      else set.add(fixTarget(t))
    }
    return [...set].sort().map((t) => parseTarget(t, `${key}.targets`))
  }
  const of = (k, d) => {
    const v = list(build[k], `${key}.${k}`)
    return v.length ? v : d
  }
  const goos = of('goos', DEFAULTS.goos)
  const goarch = of('goarch', DEFAULTS.goarch)
  const variants = Object.fromEntries(VARIANTS.map((k) => [k, of(k, [DEFAULTS[k]])]))
  const ignore = (Array.isArray(build.ignore) ? build.ignore : []).map((ig, i) =>
    Object.fromEntries(['goos', 'goarch', ...VARIANTS].map((k) => [k, scalar(ig?.[k], `${key}.ignore[${i}].${k}`)])),
  )
  const targets = []
  for (const os of goos) {
    for (const arch of goarch) {
      const field = VARIANT[arch]
      for (const v of field ? variants[field] : ['']) {
        const t = { goos: os, goarch: arch }
        if (field === 'goarm') {
          const [version, abi] = v.split(',')
          t.goarm = version
          if (abi) t.abi = abi
        } else if (field) t[field] = v
        if (!VALID.has(os + arch)) continue
        const full = (k) => (k === 'goarm' ? [t.goarm, t.abi].filter(Boolean).join(',') : t[k] || '')
        const ignored = ignore.some((ig) => (!ig.goos || ig.goos === os) && (!ig.goarch || ig.goarch === arch) && VARIANTS.every((k) => !ig[k] || ig[k] === full(k)))
        if (!ignored) targets.push(t)
      }
    }
  }
  return targets
}

// stripGlibc is a Rust target without the glibc version a gnu target may
// carry (x86_64-unknown-linux-gnu.2.17), stripGlibcVersion of GoReleaser.
export function stripGlibc(t) {
  const dot = t.indexOf('.')
  if (dot < 0) return t
  const prefix = t.slice(0, dot)
  const dash = prefix.lastIndexOf('-')
  if (dash < 0) return t
  const abi = prefix.slice(dash + 1)
  return abi.startsWith('gnu') && abi !== 'gnullvm' ? prefix : t
}

// parseRustTarget reads a target arch-vendor-os[-abi[.libc]] as Parse of
// GoReleaser does into the fields of an artifact: goos, goarch, goarm,
// and, of the Rust builds only, builder, rustAbi (the Abi of
// artifacts.json) and the target itself.
export function parseRustTarget(t, key) {
  // a target names a directory in dist: its glibc version too is plain
  if (!/^[A-Za-z0-9_.-]+$/.test(t) || !RUST_TARGETS.includes(stripGlibc(t))) refuse(`${key}: ${t} is not a Rust target GoReleaser ${GORELEASER} builds`)
  const [arch, , os, abi = ''] = t.split('-')
  const a = { goos: os, goarch: RUST_ARCH[arch] || arch }
  if (RUST_ARM[arch]) a.goarm = RUST_ARM[arch]
  return { ...a, builder: 'rust', rustAbi: abi.split('.')[0], target: t }
}

// present tells a value of a key GoReleaser counts as set, as it decodes
// the key: a list or a mapping that is not empty; a string is one item of
// a list (ldflags, asmflags), even empty; tags split a string at blanks;
// buildmode and main are strings, set when not empty.
const present = (v, k) => {
  if (v === undefined || v === null) return false
  if (typeof v === 'string') {
    if (k === 'tags') return v.trim() !== ''
    if (k === 'buildmode' || k === 'main') return v !== ''
    return true
  }
  if (Array.isArray(v)) return v.length > 0
  if (typeof v === 'object') return Object.keys(v).length > 0
  return true
}

// rustTargetsOf checks the keys of a Rust build as GoReleaser does and
// lists its targets: targets, else the defaults. resolved: the
// configuration is one GoReleaser wrote to dist, where main is ".".
function rustTargetsOf(build, key, resolved) {
  for (const k of RUST_REFUSED) {
    const v = build[k]
    if (!present(v, k) || (k === 'main' && resolved && v === '.')) continue
    if (k === 'main') refuse(`${key}.main: GoReleaser refuses main for builder rust; a Rust build reads Cargo.toml in dir`)
    if (k === 'ignore') refuse(`${key}.ignore: GoReleaser refuses it for builder rust; list the targets to build in targets`)
    if (k.startsWith('go')) refuse(`${key}.${k}: GoReleaser refuses the go* keys for builder rust; list the targets to build in targets`)
    refuse(`${key}.${k}: GoReleaser refuses it for builder rust`)
  }
  const explicit = list(build.targets, `${key}.targets`)
  const targets = explicit.length ? explicit : RUST_DEFAULT_TARGETS
  return targets.map((t, i) => parseRustTarget(t, explicit.length ? `${key}.targets[${i}]` : `${key}.targets (the default ${t})`))
}

// rustGroups groups the binaries of an archive that takes Rust builds
// exactly as GroupByPlatform of GoReleaser does: by goos and goarch,
// unless the ABIs or one of the variants hold more than one value that is
// not empty, then by all of them. The ABI of a Rust binary is its rustAbi,
// of a Go one the ABI of its GOARM.
const GROUP_KEYS = ['abi', 'goarm', 'gomips', 'goamd64', 'go386', 'goarm64', 'goppc64', 'goriscv64']
const groupValue = (a, k) => (k === 'abi' ? (a.builder ? a.rustAbi : a.abi) : a[k]) || ''
function rustGroups(binaries) {
  const full = GROUP_KEYS.some((k) => new Set(binaries.map((a) => groupValue(a, k)).filter(Boolean)).size > 1)
  const groups = new Map()
  for (const a of binaries) {
    const k = [a.goos, a.goarch, ...(full ? GROUP_KEYS.map((x) => groupValue(a, x)) : [])].join('|')
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(a)
  }
  return groups
}

// rustMixed is the refusal of the binaries of an archive that make a
// file when they are of Go and of Rust, or null: the action models one
// builder per archive.
function rustMixed(key, binaries) {
  if (!binaries.some((a) => a.builder) || !binaries.some((a) => !a.builder || a.builder === 'mixed')) return null
  return `${key} takes builds of Go and of Rust; the action models one builder per archive: give the builds of each their own archive (ids)`
}

// clashRefusal is the refusal of binaries that share a path in dist.
const clashRefusal = (clash) =>
  clash.unknown
    ? `${clash.key}.no_unique_dist_dir is a template the action does not read, and ${clash.of.join(' and ')} would then share dist/${clash.path} with a Rust build: write it as true or false`
    : `${clash.key}: GoReleaser writes ${clash.of.join(' and ')} to one path, dist/${clash.path}, and copies one over the other: give the binary of ${clash.key} another path`

// rustRefusal is what the installer could not tell apart among the groups
// of an archive of Rust builds that make a file (groups, each a list of
// binaries), or null; strip: the binaries lose their directories. These
// are the limits of the action: GoReleaser builds most of them as asked.
function rustRefusal(key, groups, strip, tag, version) {
  const at = (a) => a.target || a.universal
  for (const group of groups) {
    for (const a of group) {
      if (a.clash) return clashRefusal(a.clash)
      if (a.type !== 'UniversalBinary') continue
      const twice = a.slices.find((x, n) => a.slices.indexOf(x) !== n)
      if (twice) return `${key}: the universal binary of ${a.universal} takes two darwin/${twice} slices; the installer cannot tell them apart: build the target once`
      if (!(a.slices.includes('amd64') && a.slices.includes('arm64'))) {
        return `${key}: the universal binary of ${a.universal} holds darwin/${a.slices.join(', darwin/')} only, and the installer would install it on every Mac: build both aarch64-apple-darwin and x86_64-apple-darwin`
      }
    }
  }
  const byPlatform = new Map()
  for (const group of groups) {
    const seen = new Map()
    for (const a of group) {
      // the installer installs the base name, as the release names it
      const path = base(expand(strip ? base(a.name) : a.name, tag, version))
      const was = seen.get(path)
      if (was && was.target && was.target === a.target && was.extra.ID !== a.extra.ID) {
        return `${key}: the builds ${was.extra.ID} and ${a.extra.ID} both install ${path} for ${a.target}; the installer cannot tell them apart: give the builds different binary names`
      }
      if (was && was.universal && a.universal) return `${key}: the universal binaries of ${was.universal} and ${a.universal} both install as ${path}; the installer cannot tell them apart: give them different name_template`
      if (was) return `${key}: the targets ${at(was)} and ${at(a)} both install as ${path}; the installer cannot tell them apart: build one of them`
      seen.set(path, a)
    }
    const p = platformKey(group[0])
    if (byPlatform.has(p)) {
      return `${key}: the targets ${at(byPlatform.get(p))} and ${at(group[0])} both install on ${p}; the installer installs one: put each in a build and an archive of its own, with distinct names, and name the one it installs with the ids input`
    }
    byPlatform.set(p, group[0])
  }
  return null
}

// the template fields of a target
const targetFields = (a) => ({
  Os: value(a.goos),
  Arch: value(a.goarch),
  Amd64: value(a.goamd64 || ''),
  I386: value(a.go386 || ''),
  Arm: value(a.goarm || ''),
  Arm64: value(a.goarm64 || ''),
  Mips: value(a.gomips || ''),
  Ppc64: value(a.goppc64 || ''),
  Riscv64: value(a.goriscv64 || ''),
})

const extOf = (a) => (a.goarch === 'wasm' ? '.wasm' : a.goos === 'windows' ? '.exe' : '')
const base = (p) => p.split('/').pop()
const variantsOf = (a) => Object.fromEntries([...VARIANTS, 'abi'].filter((k) => a[k]).map((k) => [k, a[k]]))
const fullPlatform = (a) => [a.goos, a.goarch, a.abi, ...VARIANTS.map((k) => a[k])].map((x) => x || '').join('|')

// artifactsOf lists what GoReleaser builds from the configuration, in the
// shape of artifacts.json, with symbolic names: the binaries of the builds,
// the universal binaries, the archives and uploaded binaries, the checksum
// file.
export function artifactsOf(cfg, { project, where, resolved = false, tag = '', version = '' }) {
  const rel = releaseFields(project)

  // builds
  const builds = Array.isArray(cfg.builds) && cfg.builds.length ? cfg.builds : [{}]
  let binaries = []
  builds.forEach((b, i) => {
    const key = `builds[${i}]`
    if (!b || typeof b !== 'object') refuse(`${key} is not a mapping`)
    // GoReleaser checks a Rust build before it skips it; a skipped build
    // of another builder is not read, as before
    const rustTargets = b.builder === 'rust' ? rustTargetsOf(b, key, resolved) : null
    if (flag(b.skip, `${key}.skip`)) return
    const builder = scalar(b.builder, `${key}.builder`) || DEFAULTS.builder
    if (builder !== 'go' && builder !== 'rust') refuse(`${key}.builder: ${builder}; the action reads the builds of Go and Rust`)
    if (builder === 'rust') {
      const targets = rustTargets
      const id = scalar(b.id, `${key}.id`) || project
      const tpl = template(b.binary, `${key}.binary`, project)
      // a Rust binary stays in the directory of its target in dist, as
      // GoReleaser writes it by default: without one, or out of it, the
      // binaries of two targets may be one file, and every archive holds
      // the last built
      const unique = b.no_unique_dist_dir
      if (!(unique === undefined || unique === null || unique === false || (typeof unique === 'string' && ['', 'false'].includes(unique.trim().toLowerCase())))) {
        refuse(`${key}.no_unique_dist_dir: the action reads a Rust build in a directory per target, as GoReleaser writes it by default: drop no_unique_dist_dir`)
      }
      for (const t of targets) {
        const bin = evaluate(tpl, { ...rel, ...targetFields(t) }, `${key}.binary`)
        const ext = extOf(t)
        if (/[/\\]$/.test(bin.s)) refuse(`${key}.binary: ${bin.s} ends with a directory; the action reads a Rust binary by its own name: name it without a trailing /`)
        const at = posix.normalize(expand(bin.s + ext, tag, version))
        if (at.startsWith('/') || at === '..' || at.startsWith('../')) {
          refuse(`${key}.binary: ${bin.s + ext} leaves the directory of its target in dist; the action reads a Rust binary inside it: name it without .. or a leading /`)
        }
        const a = { type: 'Binary', ...t, name: bin.s + ext, extra: { ID: id, Binary: base(bin.s), Ext: ext }, binDep: bin.dep, binKey: `${key}.binary` }
        Object.defineProperty(a, 'dist', { value: { key, dirs: [`${id}_${t.target}`] } })
        binaries.push(a)
      }
      return
    }
    const mode = scalar(b.buildmode, `${key}.buildmode`)
    if (['c-shared', 'c-archive'].includes(mode)) refuse(`${key}.buildmode: ${mode} builds a library, not a program an installer installs`)
    const id = scalar(b.id, `${key}.id`) || project
    const tpl = template(b.binary, `${key}.binary`, project)
    for (const t of targetsOf(b, key)) {
      const bin = evaluate(tpl, { ...rel, ...targetFields(t) }, `${key}.binary`)
      const ext = extOf(t)
      const a = { type: 'Binary', ...t, name: bin.s + ext, extra: { ID: id, Binary: base(bin.s), Ext: ext }, binDep: bin.dep, binKey: `${key}.binary` }
      // a Go build writes to dist/<id>_<target>/<name>, or dist/<name>
      // without a directory per target; it counts against the Rust binaries
      // only, and its flag is read as GoReleaser reads it, true in any case;
      // a template may be either. The directory of a target holds no '-',
      // so it is never the one of a Rust target, which always does; next to
      // a Rust build no id makes a directory and no name leaves it
      // (checked after the builds): the variants do not count there
      const v = b.no_unique_dist_dir
      const unknown = typeof v === 'string' && v.includes('{{')
      const shared = v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'true')
      const own = `${id}_${t.goos}_${t.goarch}`
      Object.defineProperty(a, 'dist', { value: { key, unknown, dirs: unknown ? ['', own] : [shared ? '' : own] } })
      binaries.push(a)
    }
  })

  // universal binaries: darwin/all of the darwin binaries of their ids
  const universal = Array.isArray(cfg.universal_binaries) ? cfg.universal_binaries : []
  const made = []
  const built = [...binaries]
  const takes = []
  universal.forEach((u, i) => {
    const key = `universal_binaries[${i}]`
    const id = scalar(u?.id, `${key}.id`) || project
    const ids = list(u?.ids, `${key}.ids`)
    const of = ids.length ? ids : [id]
    const replace = flag(u?.replace, `${key}.replace`)
    // GoReleaser makes the universal binaries at once: one that replaces
    // its slices may take them from another of Rust slices, or not
    takes.push({ key, replace, slices: built.filter((a) => a.goos === 'darwin' && of.includes(a.extra.ID)) })
    const darwin = binaries.filter((a) => a.goos === 'darwin' && of.includes(a.extra.ID))
    if (!darwin.length) return
    const name = evaluate(template(u?.name_template, `${key}.name_template`, DEFAULTS.universalName), rel, `${key}.name_template`)
    if (/[/\\]$/.test(name.s) && darwin.some((a) => a.builder)) refuse(`${key}.name_template: ${name.s} ends with a directory; the action reads a universal binary of Rust slices by its own name: name it without a trailing /`)
    const names = new Set(darwin.map((a) => a.extra.Binary))
    // GoReleaser takes the extra of the first of them, in no fixed order
    const binary = names.size === 1 ? darwin[0].extra.Binary : null
    // a universal binary of Rust builds is of their builder, and holds the
    // architectures of its slices: one of them alone is not darwin/all
    const rust = darwin.filter((a) => a.builder === 'rust')
    const mark = rust.length ? { builder: rust.length === darwin.length ? 'rust' : 'mixed', slices: darwin.map((a) => a.goarch).sort() } : {}
    const ub = { type: 'UniversalBinary', goos: 'darwin', goarch: 'all', ...mark, name: name.s, extra: { ID: id, Binary: binary, Ext: '' }, binDep: darwin[0].binDep, binKey: darwin[0].binKey, universal: key }
    // GoReleaser writes it to dist/<id>_darwin_all/<name>, of its slices
    Object.defineProperty(ub, 'dist', { value: { key, dirs: [`${id}_darwin_all`] } })
    Object.defineProperty(ub, 'parts', { value: darwin })
    made.push(ub)
    if (replace) binaries = binaries.filter((a) => !darwin.includes(a))
  })
  binaries.push(...made)
  for (const [n, x] of takes.entries()) {
    for (const y of takes.slice(n + 1)) {
      const both = x.slices.filter((a) => y.slices.includes(a))
      if (both.some((a) => a.builder) && (x.replace || y.replace)) {
        refuse(`${(x.replace ? x : y).key}: replaces the slices ${both.map((a) => a.target || `${a.goos}/${a.goarch}`).join(', ')} that ${(x.replace ? y : x).key} takes too, and GoReleaser makes both at once: which one gets them depends on the run; give each universal binary its own builds, or drop replace`)
      }
    }
  }

  // what GoReleaser writes to one path in dist, a Rust binary or one of
  // Rust slices among them: each is marked with all of them, and a
  // universal binary with what its slices are (a Go build alone keeps the
  // reading of before); the path as the release writes it, ${VERSION} and
  // ${TAG} expanded
  // with a Rust build, no binary leaves its directory in dist: what lands
  // where is then plain (a Go build alone keeps the reading of before)
  const escapes = (name) => {
    const at = posix.normalize(expand(name, tag, version))
    return at.startsWith('/') || at === '..' || at.startsWith('../')
  }
  if (built.some((a) => a.builder)) {
    // the directory of a target in dist is <id>_<target>: one segment, so
    // that one of a Rust target, which ends in a triple with '-', is
    // never one of a Go target or a universal binary
    for (const a of [...built, ...made]) {
      if (/[/\\]/.test(a.extra.ID)) {
        refuse(`${a.dist.key}.id: ${a.extra.ID} makes a directory in dist, next to the builds of Rust: name it without / or \\`)
      }
    }
    for (const a of [...built, ...made]) {
      if (!a.builder && a.type === 'Binary' && escapes(a.name)) {
        refuse(`${a.dist.key}.binary: ${a.name} leaves the directory of its target in dist, next to the builds of Rust: name it without .. or a leading /`)
      }
      if (a.type === 'UniversalBinary' && escapes(a.name)) {
        refuse(`${a.universal}.name_template: ${a.name} leaves the directory of the universal binary in dist, next to the builds of Rust: name it without .. or a leading /`)
      }
    }
  }
  const byPath = new Map()
  for (const a of [...built, ...made]) {
    for (const dir of a.dist.dirs) {
      // as Go cleans it: no trailing /
      const path = posix.normalize(posix.join(dir, expand(a.name, tag, version))).replace(/\/+$/, '')
      if (!byPath.has(path)) byPath.set(path, new Set())
      byPath.get(path).add(a)
    }
  }
  for (const [path, set] of byPath) {
    const all = [...set]
    // (one target twice in a build is refused as such)
    const twice = all.every((a) => a.type === 'Binary' && a.dist.key === all[0].dist.key && a.target === all[0].target)
    if (all.length < 2 || !all.some((a) => a.builder) || twice) continue
    // a template decides only when the known ones do not clash on their own
    const unknown = all.filter((a) => !a.dist.unknown).length < 2 && all.find((a) => a.dist.unknown)
    const by = unknown || all.find((a) => !a.builder) || all[0]
    const clash = { key: by.dist.key, path, unknown: !!unknown, of: all.map((a) => (a.universal ? `the universal binary of ${a.universal}` : `${a.target || `${a.goos}/${a.goarch}`} of ${a.dist.key}`)) }
    for (const a of all) if (!a.clash) Object.defineProperty(a, 'clash', { value: clash })
  }
  for (const u of made) {
    const c = u.parts.find((a) => a.clash)?.clash
    if (c && !u.clash) Object.defineProperty(u, 'clash', { value: c })
  }

  // archives and uploaded binaries
  const out = []
  const archives = Array.isArray(cfg.archives) && cfg.archives.length ? cfg.archives : [{}]
  archives.forEach((ar, i) => {
    const key = `archives[${i}]`
    if (!ar || typeof ar !== 'object') refuse(`${key} is not a mapping`)
    if (flag(ar.meta, `${key}.meta`)) return
    const formats = [...list(ar.formats, `${key}.formats`), ...(ar.format ? [scalar(ar.format, `${key}.format`)] : [])]
    if (!formats.length) formats.push(...DEFAULTS.formats)
    const id = scalar(ar.id, `${key}.id`) || DEFAULTS.archiveId
    const ids = [...list(ar.ids, `${key}.ids`), ...list(ar.builds, `${key}.builds`)]
    const nameT = template(ar.name_template, `${key}.name_template`, formats.includes('binary') ? DEFAULTS.binaryName : DEFAULTS.archiveName)
    let wrapT = ''
    const w = ar.wrap_in_directory
    if (w === true || (typeof w === 'string' && w === 'true')) wrapT = nameT
    else if (w === undefined || w === null || w === false || w === '' || w === 'false') wrapT = ''
    else wrapT = template(w, `${key}.wrap_in_directory`, '')
    const strip = flag(ar.strip_binary_directory, `${key}.strip_binary_directory`)
    const allowDifferent = flag(ar.allow_different_binary_count, `${key}.allow_different_binary_count`)
    const overrides = (Array.isArray(ar.format_overrides) ? ar.format_overrides : []).map((o, j) => ({
      goos: scalar(o?.goos, `${key}.format_overrides[${j}].goos`),
      formats: [...list(o?.formats, `${key}.format_overrides[${j}].formats`), ...(o?.format ? [scalar(o.format, `${key}.format_overrides[${j}].format`)] : [])],
    }))
    const taken = binaries.filter((a) => !ids.length || ids.includes(a.extra.ID))
    const over = (a) => overrides.find((o) => o.goos && o.formats.length && a.goos.startsWith(o.goos))
    const makes = (g) => (over(g[0]) || { formats }).formats.some((f) => f !== 'none')
    // an archive that takes Rust builds is grouped as GoReleaser groups it;
    // what the installer could not tell apart among the groups that make a
    // file is marked, and refused when the installer takes the archive
    // (configModel); an archive of Go builds is grouped as before
    let groups = new Map()
    let refusal = null
    if (taken.some((a) => a.builder && makes([a]))) {
      groups = rustGroups(taken)
      const made = [...groups.values()].filter(makes)
      // Go and Rust among them: only marked, read no further, so that it
      // blocks no other archive
      const mixed = rustMixed(key, made.flat())
      if (mixed) {
        out.push({ type: 'Refused', refusal: mixed, name: key, extra: { ID: id } })
        return
      }
      refusal = rustRefusal(key, made, strip, tag, version)
    } else {
      for (const a of taken) {
        const k = fullPlatform(a)
        if (!groups.has(k)) groups.set(k, [])
        groups.get(k).push(a)
      }
      // a Go binary a Rust one overwrites in dist
      const hit = [...groups.values()].filter(makes).flat().find((a) => a.clash)
      if (hit) refusal = clashRefusal(hit.clash)
    }
    const marked = refusal ? { refusal } : {}
    // GoReleaser counts the binaries of its own groups, Rust ones included
    const counted = taken.some((a) => a.builder) ? rustGroups(taken) : groups
    if (!formats.includes('binary') && !allowDifferent && new Set([...counted.values()].map((g) => g.length)).size > 1) {
      refuse(`${key}: its platforms hold different numbers of binaries, which GoReleaser refuses without allow_different_binary_count`)
    }
    for (const group of groups.values()) {
      const first = group[0]
      const fields = (a, k) => {
        const f = { ...rel, ...targetFields(a) }
        Object.defineProperty(f, 'Binary', {
          enumerable: true,
          get: () => {
            if (a.extra.Binary === null) refuse(`${k}: .Binary of the universal binary of ${a.universal}, made of builds of different binaries, is one of them in no fixed order`)
            return value(a.extra.Binary, a.binDep.length ? [`.Binary (${a.binKey} holds ${a.binDep.join(', ')})`] : [])
          },
        })
        return f
      }
      // a field that is not one value for the whole group is refused
      const named = (tpl, k, a) => evaluate(tpl, fields(a, k), k)
      const once = (tpl, k) => {
        const all = group.map((a) => named(tpl, k, a))
        if (new Set(all.map((v) => v.s)).size > 1) refuse(`${k}: ${JSON.stringify(tpl)} gives ${[...new Set(all.map((v) => v.s))].join(' and ')} for one archive of ${group.length} binaries; GoReleaser takes .Binary of one of them, in no fixed order`)
        return all[0]
      }
      const override = over(first)
      for (const format of override ? override.formats : formats) {
        if (format === 'none') continue
        if (format === 'binary') {
          for (const a of group) {
            const name = named(nameT, `${key}.name_template`, a)
            out.push({ type: 'UploadableBinary', goos: a.goos, goarch: a.goarch, ...variantsOf(a), ...marked, name: name.s + a.extra.Ext, extra: { ID: id, Format: 'binary', Binary: base(a.name) } })
          }
          continue
        }
        const name = once(nameT, `${key}.name_template`)
        const wrap = wrapT ? once(wrapT, `${key}.wrap_in_directory`) : { s: '' }
        out.push({
          type: 'Archive',
          goos: first.goos,
          goarch: first.goarch,
          ...variantsOf(first),
          ...marked,
          name: `${name.s}.${format}`,
          extra: { ID: id, Format: format, WrappedIn: wrap.s, Binaries: group.map((a) => (strip ? base(a.name) : a.name)) },
        })
      }
    }
  })

  // the checksum file and what it lists
  const cs = cfg.checksum && typeof cfg.checksum === 'object' ? cfg.checksum : {}
  if (flag(cs.disable, 'checksum.disable')) refuse('checksum.disable: the installer verifies every download; keep checksum enabled')
  if (flag(cs.split, 'checksum.split')) refuse('checksum.split: split checksum files; the installer reads one combined file')
  const algorithm = scalar(cs.algorithm, 'checksum.algorithm') || DEFAULTS.algorithm
  const sumIds = list(cs.ids, 'checksum.ids')
  for (const a of out) if (!sumIds.length || sumIds.includes(a.extra.ID)) a.extra.Checksum = `${algorithm}:0`
  const checksum = evaluate(template(cs.name_template, 'checksum.name_template', DEFAULTS.checksumName), rel, 'checksum.name_template')
  out.push({ type: 'Checksum', name: checksum.s })
  return out
}

// configModel is the model of a project's releases made from its
// configuration: { project, checksum, algorithm, platforms }, the names
// with ${VERSION} and ${TAG}. tag and version expand the names to check
// them; projectName stands in when the configuration names no project.
export function configModel(cfg, { tag, version, ids, where, projectName, resolved = false }) {
  if (!cfg || typeof cfg !== 'object') refuse(`${where}: not a mapping`)
  if (cfg.version !== 2) refuse(`${where}: version ${JSON.stringify(cfg.version ?? null)}; the action reads GoReleaser configurations of version: 2`)
  const project = scalar(cfg.project_name, 'project_name') || projectName
  if (!project) refuse(`${where}: no project_name; GoReleaser guesses it from Cargo.toml, go.mod or the git remote, which the action does not read: set project_name`)
  if (!SAFE.test(project)) refuse(`${where}: project_name ${JSON.stringify(project)} is not a plain name`)
  const at = { src: where, tag, version }
  let artifacts
  try {
    artifacts = artifactsOf(cfg, { project, where, resolved, tag, version })
    // what the installer could not tell apart, in an archive it takes
    const wanted = ids?.length ? new Set(ids) : null
    const marked = artifacts.find((a) => a.refusal && (!wanted || wanted.has(a.extra?.ID)))
    if (marked) refuse(marked.refusal)
  } catch (err) {
    // a key of the configuration, named in the file
    if (err instanceof RefusedError && !err.message.startsWith(`${where}: `)) err.message = `${where}: ${err.message}`
    throw err
  }
  return { project, ...finish(choose(artifacts, { ...at, ids }), at) }
}

// witness compares the model of the configuration, expanded for the
// release, with what GoReleaser built for it, whole and both ways; the
// first difference refuses.
export function witness(model, artifacts, { ids, tag, version, where }) {
  const at = { src: 'artifacts.json', tag, version }
  const built = choose(artifacts, { ...at, ids })
  const x = (s) => expand(s, tag, version)
  const differ = (what, gives, got) => refuse(`${where} does not describe ${tag}: ${what}the configuration gives ${gives}, GoReleaser built ${got}`)
  const mine = new Map(model.platforms.map((p) => [p.platform, p]))
  const theirs = new Map(built.platforms.map((p) => [p.platform, p]))
  for (const [k, p] of mine) if (!theirs.has(k)) differ(`${k}: `, x(p.file), 'nothing for it')
  for (const [k, p] of theirs) if (!mine.has(k)) differ(`${k}: `, 'nothing for it', p.file)
  for (const [k, p] of mine) {
    const b = theirs.get(k)
    if (x(p.file) !== b.file) differ(`${k}: `, x(p.file), b.file)
    if (p.format !== b.format) differ(`${k}: `, `the format ${p.format}`, b.format)
    const bins = p.binaries.map(x).sort()
    if (bins.join(' ') !== b.binaries.join(' ')) differ(`${k}: `, `the binaries ${bins.join(', ')}`, b.binaries.join(', '))
    if (x(p.wrap) !== b.wrap) differ(`${k}: `, p.wrap ? `the directory ${x(p.wrap)}` : 'no directory', b.wrap ? `the directory ${b.wrap}` : 'none')
    if (!b.sum) differ(`${k}: `, `${b.file} in the checksums file`, 'it outside')
    if (b.sum !== model.algorithm) differ(`${k}: `, `${model.algorithm} checksums`, `${b.sum} ones`)
  }
  if (built.split || built.checksums.length !== 1 || built.checksums[0] !== x(model.checksum)) {
    differ('', `the checksums file ${x(model.checksum)}`, built.checksums.length ? built.checksums.join(', ') : 'none')
  }
}

// makeModel is the model of a publication or a preview. config: { text,
// file } of the configuration, or { data, file } already read; metadata
// and artifacts: the witness, both or neither (a preview, which takes the
// tag). opts: ids, allowSnapshot, cue.
export async function makeModel({ config, metadata, artifacts, tag: previewTag }, opts = {}) {
  const where = config.file
  const cfg = config.data || (opts.cue ? parseConfig(await opts.cue(), config.text, where) : parseConfigYaml(config.text, where))
  if (!metadata) {
    if (!previewTag) throw new Error('makeModel: a tag or the witness')
    const version = previewTag.replace(/^v/, '')
    const model = configModel(cfg, { tag: previewTag, version, ids: opts.ids, where, resolved: !!config.resolved })
    return { ...model, tag: previewTag, version, snapshot: false, commit: '', preview: true }
  }
  const release = releaseOf(metadata, opts)
  const model = configModel(cfg, { tag: release.tag, version: release.version, ids: opts.ids, where, projectName: metadata.project_name, resolved: !!config.resolved })
  witness(model, artifacts, { ids: opts.ids, tag: release.tag, version: release.version, where })
  return { ...release, ...model }
}
