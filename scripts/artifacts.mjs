// The release model: what an installer needs to know about the releases of
// a project, and what GoReleaser built for one of them. scripts/config.mjs
// makes the model from the GoReleaser configuration; the artifacts.json and
// metadata.json GoReleaser writes to a local dist directory are the witness
// render --dist and check compare it with (publish reads no dist: it holds
// the model against the assets and the checksums of the published
// release). Both go through choose. See docs/content/docs/model.md for the
// contract.

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export class UsageError extends Error {}
export class RefusedError extends Error {}

const refuse = (message) => {
  throw new RefusedError(message)
}

// SAFE is every character a name may hold: the installer quotes nothing else
// than ${VERSION} and ${TAG} inside its strings.
export const SAFE = /^[A-Za-z0-9._+-]+$/
const SAFE_PATH = /^[A-Za-z0-9._+-]+(\/[A-Za-z0-9._+-]+)*$/

// FORMATS the installer unpacks; binary is an UploadableBinary.
export const FORMATS = ['tar.gz', 'tgz', 'tar.xz', 'txz', 'tar.zst', 'tzst', 'tar', 'zip', 'gz', 'binary']
export const ALGORITHMS = ['sha256', 'sha512']

// VARIANTS are the microarchitecture levels of one GOOS/GOARCH: an installer
// takes the most compatible, which runs on every machine of that
// architecture. Numbers compare as numbers (power8 before power10), and a
// software floating point before a hardware one.
const VARIANTS = ['goamd64', 'goarm64', 'go386', 'gomips', 'goppc64', 'goriscv64']
const SOFT_FIRST = { softfloat: '0', hardfloat: '1', sse2: '1' }

// FORMAT_ORDER picks one of several formats of one archive (archives.formats
// with two entries): the one most machines unpack without extra tools.
const FORMAT_ORDER = ['tar.gz', 'tgz', 'tar', 'tar.xz', 'txz', 'zip', 'tar.zst', 'tzst', 'gz', 'binary']

// variantKey is a sortable key of an artifact's variants, the most
// compatible first.
export function variantKey(a) {
  return VARIANTS.map((k) => {
    const v = String(a[k] || '')
    // NUL ends each level: v8.0 sorts before v8.0,lse
    return `${SOFT_FIRST[v] ?? ''}${v.replace(/\d+/g, (d) => d.padStart(8, '0'))}\u0000`
  }).join('')
}

// expand writes the names of one release: ${TAG} and ${VERSION} of a
// symbolic name become the tag and its version.
export const expand = (tpl, tag, version) => tpl.split('${TAG}').join(tag).split('${VERSION}').join(version)

// platformKey is the installer's name of a target: os/arch, os/armvN.
export function platformKey(a) {
  if (a.goarch === 'arm') return `${a.goos}/armv${a.goarm || '6'}`
  return `${a.goos}/${a.goarch}`
}

const formatOf = (a) => (isUploaded(a) ? 'binary' : a.extra?.Format)

// isUploaded tells an uploaded binary (archives.formats: [binary]) from a
// build output: GoReleaser names both Binary, only the first has a Format.
const isUploaded = (a) => a.type === 'UploadableBinary' || (a.type === 'Binary' && a.extra?.Format === 'binary')


function readJSON(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    throw new UsageError(`${file}: ${err.code === 'ENOENT' ? 'not found' : err.message}`)
  }
  try {
    return JSON.parse(text)
  } catch (err) {
    refuse(`${file}: not JSON: ${err.message}`)
  }
}

// readDist reads what GoReleaser wrote to its dist directory: metadata.json
// and artifacts.json, the witness of the release, and config.yaml, the
// configuration it ran with, every default applied (null when missing),
// marked resolved: it holds the values GoReleaser fills in, such as main.
export function readDist(dir) {
  for (const f of ['metadata.json', 'artifacts.json']) {
    if (!existsSync(join(dir, f))) throw new UsageError(`${join(dir, f)}: not found; is ${dir} the dist directory of a GoReleaser run?`)
  }
  const file = join(dir, 'config.yaml')
  return {
    metadata: readJSON(join(dir, 'metadata.json')),
    artifacts: readJSON(join(dir, 'artifacts.json')),
    config: existsSync(file) ? { text: readFileSync(file, 'utf8'), file, resolved: true } : null,
  }
}

// releaseOf reads the tag, the version and the commit of metadata.json.
// opts.allowSnapshot accepts a snapshot run, whose version is not its tag's.
export function releaseOf(metadata, opts = {}) {
  if (!metadata || typeof metadata !== 'object') refuse('metadata.json: not an object')
  const { project_name: project, tag, version } = metadata
  if (typeof project !== 'string' || !SAFE.test(project)) refuse(`metadata.json: project_name ${JSON.stringify(project)} is not a plain name`)
  if (typeof tag !== 'string' || !SAFE.test(tag)) refuse(`metadata.json: tag ${JSON.stringify(tag)} is not a plain tag`)
  if (typeof version !== 'string' || !SAFE.test(version)) refuse(`metadata.json: version ${JSON.stringify(version)} is not a plain version`)
  const snapshot = version !== tag.replace(/^v/, '')
  if (snapshot && !opts.allowSnapshot) {
    refuse(`metadata.json: version ${version} is not the version of ${tag}: a snapshot run, a prefixed tag or a version template, not a release whose installer computes its version from its tag`)
  }
  // the commit goes into the catalog's commit message: a hash or nothing
  return { project, tag, version, snapshot, commit: /^[0-9a-f]{7,64}$/.test(metadata.commit || '') ? metadata.commit : '' }
}

const plainPath = (p) => SAFE_PATH.test(p) && !p.split('/').some((s) => s === '..' || s === '.')

// choose picks what an installer downloads from a list of artifacts in the
// shape of artifacts.json: one archive or uploaded binary per platform, the
// most compatible variant, of the given archive ids. Both models use it: the
// one made from the configuration, whose names hold ${VERSION} and ${TAG},
// and the one GoReleaser built, the witness. src names the source in
// messages; tag and version expand a symbolic name to check it. Returns {
// platforms, checksums }: per platform the file, format, binaries, wrapping
// directory, archive id and the algorithm of its checksum (null when it is
// not in the checksums file); the names of the checksum files.
export function choose(artifacts, { ids: wanted, src, tag, version }) {
  if (!Array.isArray(artifacts)) refuse(`${src}: not a list`)
  const ids = wanted?.length ? new Set(wanted) : null
  const inIds = (a) => !ids || ids.has(a.extra?.ID)
  if (ids) {
    const known = new Set(artifacts.filter((a) => a.type === 'Archive' || isUploaded(a)).map((a) => a.extra?.ID).filter(Boolean))
    const unknown = [...ids].filter((id) => !known.has(id))
    if (unknown.length) refuse(`${src}: no archive with the id(s) ${unknown.join(', ')}; the ids are ${[...known].sort().join(', ')}`)
  }
  // an archive of files only (meta: true) has no platform: nothing to install
  const meta = (a) => a.type === 'Archive' && !a.goos && !a.extra?.Binaries?.length
  const installable = artifacts.filter((a) => (a.type === 'Archive' || isUploaded(a)) && !meta(a) && inIds(a))
  if (!installable.length) {
    refuse(`${src}: no archive or uploaded binary${ids ? ` with the id(s) ${[...ids].join(', ')}` : ''}; GoReleaser builds nothing to install`)
  }
  const plain = (name) => expand(name, tag, version)

  // one artifact per platform: the most compatible variant, of one id; two
  // ids on one platform need the ids input
  const byPlatform = new Map()
  for (const a of installable) {
    if (typeof a.goos !== 'string' || typeof a.goarch !== 'string') refuse(`${src}: ${a.name} has no goos or goarch; leave it out with the ids input`)
    const key = platformKey(a)
    if (!/^[a-z0-9]+\/[a-z0-9]+$/.test(key)) refuse(`${src}: ${a.name}: platform ${key} is not a plain os/arch`)
    if (!byPlatform.has(key)) byPlatform.set(key, [])
    const list = byPlatform.get(key)
    if (list.length && (list[0].extra?.ID || '') !== (a.extra?.ID || '')) {
      refuse(`${src}: ${key} has the archives ${list[0].name} (id ${list[0].extra?.ID}) and ${a.name} (id ${a.extra?.ID}); choose one with the ids input`)
    }
    list.push(a)
  }
  const chosen = new Map()
  for (const [key, all] of byPlatform) {
    // several uploaded binaries of one platform, whatever their variants:
    // one per build, and the installer downloads one file
    const uploaded = all.filter(isUploaded)
    const builds = new Set(uploaded.map((a) => a.extra?.Binary))
    if (builds.size > 1) {
      refuse(`${src}: ${key} has ${builds.size} uploaded binaries (${uploaded.map((a) => a.name).join(', ')}); the installer downloads one file per platform, put the binaries in an archive`)
    }
    // the formats the installer unpacks, unless there is no other
    const usable = all.filter((a) => FORMATS.includes(formatOf(a)))
    const list = usable.length ? usable : all
    const best = list.map(variantKey).sort()[0]
    const level = list.filter((a) => variantKey(a) === best)
    // an archive beside an uploaded binary of one id (formats: [tar.gz,
    // binary]) is fine: the archive wins below
    const uploads = level.filter(isUploaded)
    if (uploads.length > 1) {
      refuse(`${src}: ${key} has ${uploads.length} uploaded binaries (${uploads.map((a) => a.name).join(', ')}); the installer downloads one file per platform, put the binaries in an archive`)
    }
    // several formats of one archive: the most portable one
    level.sort((x, y) => FORMAT_ORDER.indexOf(formatOf(x)) - FORMAT_ORDER.indexOf(formatOf(y)))
    chosen.set(key, level[0])
  }

  const platforms = []
  for (const [key, a] of [...chosen].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) {
    if (typeof a.name !== 'string' || !SAFE.test(plain(a.name))) refuse(`${src}: ${JSON.stringify(a.name)} is not a plain file name`)
    let format
    let binaries
    let wrap = ''
    if (isUploaded(a)) {
      format = 'binary'
      let bin = a.extra?.Binary || ''
      if (a.extra?.Ext && !bin.endsWith(a.extra.Ext)) bin += a.extra.Ext
      binaries = [bin.split('/').pop()]
    } else {
      format = a.extra?.Format
      binaries = a.extra?.Binaries
      wrap = a.extra?.WrappedIn || ''
      // gzip compresses one file: nothing is wrapped in a directory
      if (format === 'gz' && binaries?.length) {
        if (binaries.length !== 1) refuse(`${src}: ${a.name}: a gz holds one binary, not ${binaries.length}`)
        binaries = [binaries[0].split('/').pop()]
        wrap = ''
      }
    }
    if (!FORMATS.includes(format)) refuse(`${src}: ${a.name}: format ${JSON.stringify(format)} is not one the installer unpacks (${FORMATS.join(', ')})`)
    if (!Array.isArray(binaries) || !binaries.length) refuse(`${src}: ${a.name} holds no binary; an archive of files only is nothing to install`)
    for (const b of binaries) {
      if (typeof b !== 'string' || !plainPath(plain(b))) refuse(`${src}: ${a.name}: binary ${JSON.stringify(b)} is not a plain path`)
    }
    if (wrap && !plainPath(plain(wrap))) refuse(`${src}: ${a.name}: wrap_in_directory ${JSON.stringify(wrap)} is not a plain path`)
    // the installer puts every binary into one directory under its base
    // name: two paths of one base name would overwrite each other
    const byBase = new Map()
    for (const b of new Set(binaries)) {
      const base = b.split('/').pop()
      if (byBase.has(base)) {
        refuse(`${src}: ${a.name}: the binaries ${byBase.get(base)} and ${b} both install as ${base}, one over the other; give the builds different binary names`)
      }
      byBase.set(base, b)
    }
    // GoReleaser sets Checksum on exactly the artifacts of the checksums file
    const sum = a.extra?.Checksum
    platforms.push({
      platform: key,
      file: a.name,
      format,
      // GoReleaser lists the binaries of an archive in no fixed order
      binaries: [...new Set(binaries)].sort(),
      wrap,
      id: a.extra?.ID || '',
      sum: typeof sum === 'string' && /^[a-z0-9-]+:[0-9a-f]+$/.test(sum) ? sum.split(':')[0] : null,
    })
  }
  // the file names of every release must differ per platform, or the
  // installer would download one file for two platforms
  if (new Set(platforms.map((p) => p.file)).size !== platforms.length) refuse(`${src}: two platforms share a file name`)

  const checksums = artifacts.filter((a) => a.type === 'Checksum')
  // checksum.split writes one digest file per artifact, each with ChecksumOf
  const split = checksums.some((c) => c.extra?.ChecksumOf)
  return { platforms, checksums: checksums.map((c) => c.name), split }
}

// finish refuses what an installer cannot verify, and returns the model's
// checksum file, algorithm and platforms.
export function finish({ platforms, checksums, split }, { src, tag, version }) {
  if (!checksums.length) refuse(`${src}: no checksum file; the installer verifies every download, keep checksum enabled`)
  if (split) refuse(`${src}: split checksum files (checksum.split); the installer reads one combined file`)
  if (checksums.length > 1) refuse(`${src}: ${checksums.length} checksum files (checksum.split); the installer reads one combined file`)
  const [checksum] = checksums
  if (typeof checksum !== 'string' || !SAFE.test(expand(checksum, tag, version))) refuse(`${src}: checksum file ${JSON.stringify(checksum)} is not a plain file name`)
  for (const p of platforms) if (!p.sum) refuse(`${src}: ${p.file} is not in the checksums file; add its id to checksum.ids, or leave it out with the ids input`)
  const algorithms = new Set(platforms.map((p) => p.sum))
  if (algorithms.size > 1) refuse(`${src}: archives checksummed with ${[...algorithms].join(' and ')}`)
  const [algorithm] = algorithms
  if (!ALGORITHMS.includes(algorithm)) refuse(`${src}: checksum algorithm ${algorithm} is not one the installer verifies (${ALGORITHMS.join(', ')})`)
  return { checksum, algorithm, platforms: platforms.map(({ sum: _, ...p }) => p) }
}

// readArtifacts is the model GoReleaser built, read from artifacts.json
// alone, with the names of this one release: the witness the model of the
// configuration is compared with. opts: ids, allowSnapshot.
export function readArtifacts({ metadata, artifacts }, opts = {}) {
  const release = releaseOf(metadata, opts)
  const at = { src: 'artifacts.json', tag: release.tag, version: release.version }
  return { ...release, ...finish(choose(artifacts, { ...at, ids: opts.ids }), at) }
}

// assetsOf lists the file names an installer of this release downloads.
export function assetsOf(model) {
  const names = model.platforms.map((p) => expand(p.file, model.tag, model.version))
  names.push(expand(model.checksum, model.tag, model.version))
  return names
}

// canonicalJSON is JSON with the keys of every object sorted and no
// whitespace: one text for one value.
export function canonicalJSON(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJSON).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJSON(v[k])}`).join(',')}}`
  return JSON.stringify(v)
}

// layoutOf is the layout of a release: the sha256 of its installation model
// with the version taken out, in canonical JSON. Two releases of one layout
// have the same files per platform up to the version in their names, the
// same formats, binaries and wrapping directories, and the same checksum
// file and algorithm: one installer installs both. The project's name and
// the archive ids are not in it, they change no download.
export function layoutOf(model) {
  const layout = {
    algorithm: model.algorithm,
    checksum: model.checksum,
    platforms: [...model.platforms]
      .map((p) => ({ platform: p.platform, file: p.file, format: p.format, binaries: [...p.binaries], wrap: p.wrap }))
      .sort((x, y) => (x.platform < y.platform ? -1 : x.platform > y.platform ? 1 : 0)),
  }
  return createHash('sha256').update(canonicalJSON(layout)).digest('hex')
}
