// The model made from the GoReleaser configuration of a project: what its
// releases hold per platform, with ${VERSION} and ${TAG} where a name
// depends on the release. The configuration is read with the pinned cue;
// where GoReleaser left a value out, the defaults of DEFAULTS apply, those
// of the GoReleaser version ci pins. A publication then compares the model
// with what GoReleaser built for the release at hand (witness), so a
// GoReleaser whose defaults differ is a refusal, not a wrong installer.
// See docs/content/model.md.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { choose, expand, finish, RefusedError, releaseOf, SAFE } from './artifacts.mjs'
import { evaluate, releaseFields, value } from './template.mjs'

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

const refuse = (message) => {
  throw new RefusedError(message)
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
export function artifactsOf(cfg, { project, where }) {
  const rel = releaseFields(project)

  // builds
  const builds = Array.isArray(cfg.builds) && cfg.builds.length ? cfg.builds : [{}]
  let binaries = []
  builds.forEach((b, i) => {
    const key = `builds[${i}]`
    if (!b || typeof b !== 'object') refuse(`${key} is not a mapping`)
    if (flag(b.skip, `${key}.skip`)) return
    const builder = scalar(b.builder, `${key}.builder`) || DEFAULTS.builder
    if (builder !== 'go') refuse(`${key}.builder: ${builder}; the action reads the builds of Go`)
    const mode = scalar(b.buildmode, `${key}.buildmode`)
    if (['c-shared', 'c-archive'].includes(mode)) refuse(`${key}.buildmode: ${mode} builds a library, not a program an installer installs`)
    const id = scalar(b.id, `${key}.id`) || project
    const tpl = template(b.binary, `${key}.binary`, project)
    for (const t of targetsOf(b, key)) {
      const bin = evaluate(tpl, { ...rel, ...targetFields(t) }, `${key}.binary`)
      const ext = extOf(t)
      binaries.push({ type: 'Binary', ...t, name: bin.s + ext, extra: { ID: id, Binary: base(bin.s), Ext: ext }, binDep: bin.dep, binKey: `${key}.binary` })
    }
  })

  // universal binaries: darwin/all of the darwin binaries of their ids
  const universal = Array.isArray(cfg.universal_binaries) ? cfg.universal_binaries : []
  const made = []
  universal.forEach((u, i) => {
    const key = `universal_binaries[${i}]`
    const id = scalar(u?.id, `${key}.id`) || project
    const ids = list(u?.ids, `${key}.ids`)
    const of = ids.length ? ids : [id]
    const replace = flag(u?.replace, `${key}.replace`)
    const darwin = binaries.filter((a) => a.goos === 'darwin' && of.includes(a.extra.ID))
    if (!darwin.length) return
    const name = evaluate(template(u?.name_template, `${key}.name_template`, DEFAULTS.universalName), rel, `${key}.name_template`)
    const names = new Set(darwin.map((a) => a.extra.Binary))
    // GoReleaser takes the extra of the first of them, in no fixed order
    const binary = names.size === 1 ? darwin[0].extra.Binary : null
    made.push({ type: 'UniversalBinary', goos: 'darwin', goarch: 'all', name: name.s, extra: { ID: id, Binary: binary, Ext: '' }, binDep: darwin[0].binDep, binKey: darwin[0].binKey, universal: key })
    if (replace) binaries = binaries.filter((a) => !darwin.includes(a))
  })
  binaries.push(...made)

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
    const groups = new Map()
    for (const a of taken) {
      const k = fullPlatform(a)
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k).push(a)
    }
    if (!formats.includes('binary') && !allowDifferent && new Set([...groups.values()].map((g) => g.length)).size > 1) {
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
      const over = overrides.find((o) => o.goos && o.formats.length && first.goos.startsWith(o.goos))
      for (const format of over ? over.formats : formats) {
        if (format === 'none') continue
        if (format === 'binary') {
          for (const a of group) {
            const name = named(nameT, `${key}.name_template`, a)
            out.push({ type: 'UploadableBinary', goos: a.goos, goarch: a.goarch, ...variantsOf(a), name: name.s + a.extra.Ext, extra: { ID: id, Format: 'binary', Binary: base(a.name) } })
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
export function configModel(cfg, { tag, version, ids, where, projectName }) {
  if (!cfg || typeof cfg !== 'object') refuse(`${where}: not a mapping`)
  if (cfg.version !== 2) refuse(`${where}: version ${JSON.stringify(cfg.version ?? null)}; the action reads GoReleaser configurations of version: 2`)
  const project = scalar(cfg.project_name, 'project_name') || projectName
  if (!project) refuse(`${where}: no project_name; GoReleaser guesses it from Cargo.toml, go.mod or the git remote, which the action does not read: set project_name`)
  if (!SAFE.test(project)) refuse(`${where}: project_name ${JSON.stringify(project)} is not a plain name`)
  const at = { src: where, tag, version }
  let artifacts
  try {
    artifacts = artifactsOf(cfg, { project, where })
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
export async function makeModel({ config, metadata, artifacts, tag: previewTag }, opts) {
  const where = config.file
  const cfg = config.data || parseConfig(await opts.cue(), config.text, where)
  if (!metadata) {
    if (!previewTag) throw new Error('makeModel: a tag or the witness')
    const version = previewTag.replace(/^v/, '')
    const model = configModel(cfg, { tag: previewTag, version, ids: opts.ids, where })
    return { ...model, tag: previewTag, version, snapshot: false, commit: '', preview: true }
  }
  const release = releaseOf(metadata, opts)
  const model = configModel(cfg, { tag: release.tag, version: release.version, ids: opts.ids, where, projectName: metadata.project_name })
  witness(model, artifacts, { ids: opts.ids, tag: release.tag, version: release.version, where })
  return { ...release, ...model }
}
