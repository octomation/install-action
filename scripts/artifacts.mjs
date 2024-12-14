// The release model: what an installer needs to know about one GoReleaser
// release, read from the artifacts.json and metadata.json GoReleaser writes
// to its dist directory (and uploads to the release with
// release.include_meta). See docs/content/model.md for the contract.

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

const TAG_PLACEHOLDER = '\u0000TAG\u0000'
const VERSION_PLACEHOLDER = '\u0000VERSION\u0000'

// template turns a name of this release into the name of any release: the
// tag becomes ${TAG}, the version ${VERSION}, each only where no digit
// touches it (1.2.3 in tool_1.2.3_linux, not in tool_11.2.30_linux).
export function template(name, tag, version) {
  const at = (s, needle, mark) => (needle ? s.replace(new RegExp(`(?<![0-9])${needle.replace(/[.+]/g, '\\$&')}(?![0-9])`, 'g'), mark) : s)
  return at(at(name, tag, TAG_PLACEHOLDER), version, VERSION_PLACEHOLDER).split(TAG_PLACEHOLDER).join('${TAG}').split(VERSION_PLACEHOLDER).join('${VERSION}')
}

// templated is template that refuses a name whose version it cannot tell
// from a longer number: such an installer would name another release's
// file wrongly.
function templated(name, tag, version, what) {
  const t = template(name, tag, version)
  if (version && t.includes(version)) refuse(`artifacts.json: ${what} ${name} holds ${version} inside a longer number; the installer cannot tell the version in it`)
  return t
}

// expand is the reverse of template, for one release.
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

// readDist reads metadata.json and artifacts.json of a GoReleaser dist directory.
export function readDist(dir) {
  for (const f of ['metadata.json', 'artifacts.json']) {
    if (!existsSync(join(dir, f))) throw new UsageError(`${join(dir, f)}: not found; is ${dir} the dist directory of a GoReleaser run?`)
  }
  return { metadata: readJSON(join(dir, 'metadata.json')), artifacts: readJSON(join(dir, 'artifacts.json')) }
}

// releaseModel builds the model of one release. opts.ids narrows the archives
// to the given archive ids (extra.ID); opts.allowSnapshot accepts a snapshot run,
// whose version is not its tag's.
export function releaseModel({ metadata, artifacts }, opts = {}) {
  if (!metadata || typeof metadata !== 'object') refuse('metadata.json: not an object')
  if (!Array.isArray(artifacts)) refuse('artifacts.json: not a list')
  const project = metadata.project_name
  const tag = metadata.tag
  const version = metadata.version
  if (typeof project !== 'string' || !SAFE.test(project)) refuse(`metadata.json: project_name ${JSON.stringify(project)} is not a plain name`)
  if (typeof tag !== 'string' || !SAFE.test(tag)) refuse(`metadata.json: tag ${JSON.stringify(tag)} is not a plain tag`)
  if (typeof version !== 'string' || !SAFE.test(version)) refuse(`metadata.json: version ${JSON.stringify(version)} is not a plain version`)
  const snapshot = version !== tag.replace(/^v/, '')
  if (snapshot && !opts.allowSnapshot) {
    refuse(`metadata.json: version ${version} is not the version of ${tag}: a snapshot run, not a release`)
  }

  const ids = opts.ids?.length ? new Set(opts.ids) : null
  const wanted = (a) => !ids || ids.has(a.extra?.ID)
  if (ids) {
    const known = new Set(artifacts.filter((a) => a.type === 'Archive' || isUploaded(a)).map((a) => a.extra?.ID).filter(Boolean))
    const unknown = [...ids].filter((id) => !known.has(id))
    if (unknown.length) refuse(`artifacts.json: no archive with the id(s) ${unknown.join(', ')}; the ids are ${[...known].sort().join(', ')}`)
  }
  // an archive of files only (meta: true) has no platform: nothing to install
  const meta = (a) => a.type === 'Archive' && !a.goos && !a.extra?.Binaries?.length
  const installable = artifacts.filter((a) => (a.type === 'Archive' || isUploaded(a)) && !meta(a) && wanted(a))
  if (!installable.length) {
    refuse(`artifacts.json: no archive or uploaded binary${ids ? ` with the id(s) ${[...ids].join(', ')}` : ''}; GoReleaser built nothing to install`)
  }

  // one artifact per platform: the most compatible variant, of one id; two
  // ids on one platform need the ids input
  const byPlatform = new Map()
  for (const a of installable) {
    if (typeof a.goos !== 'string' || typeof a.goarch !== 'string') refuse(`artifacts.json: ${a.name} has no goos or goarch; leave it out with the ids input`)
    const key = platformKey(a)
    if (!/^[a-z0-9]+\/[a-z0-9]+$/.test(key)) refuse(`artifacts.json: ${a.name}: platform ${key} is not a plain os/arch`)
    if (!byPlatform.has(key)) byPlatform.set(key, [])
    const list = byPlatform.get(key)
    if (list.length && (list[0].extra?.ID || '') !== (a.extra?.ID || '')) {
      refuse(`artifacts.json: ${key} has the archives ${list[0].name} (id ${list[0].extra?.ID}) and ${a.name} (id ${a.extra?.ID}); choose one with the ids input`)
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
      refuse(`artifacts.json: ${key} has ${builds.size} uploaded binaries (${uploaded.map((a) => a.name).join(', ')}); the installer downloads one file per platform, put the binaries in an archive`)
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
      refuse(`artifacts.json: ${key} has ${uploads.length} uploaded binaries (${uploads.map((a) => a.name).join(', ')}); the installer downloads one file per platform, put the binaries in an archive`)
    }
    // several formats of one archive: the most portable one
    level.sort((x, y) => FORMAT_ORDER.indexOf(formatOf(x)) - FORMAT_ORDER.indexOf(formatOf(y)))
    chosen.set(key, level[0])
  }

  const algorithms = new Set()
  const platforms = []
  for (const [key, a] of [...chosen].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) {
    if (typeof a.name !== 'string' || !SAFE.test(a.name)) refuse(`artifacts.json: ${JSON.stringify(a.name)} is not a plain file name`)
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
        if (binaries.length !== 1) refuse(`artifacts.json: ${a.name}: a gz holds one binary, not ${binaries.length}`)
        binaries = [binaries[0].split('/').pop()]
        wrap = ''
      }
    }
    if (!FORMATS.includes(format)) refuse(`artifacts.json: ${a.name}: format ${JSON.stringify(format)} is not one the installer unpacks (${FORMATS.join(', ')})`)
    if (!Array.isArray(binaries) || !binaries.length) refuse(`artifacts.json: ${a.name} holds no binary; an archive of files only is nothing to install`)
    for (const b of binaries) {
      if (typeof b !== 'string' || !SAFE_PATH.test(b) || b.split('/').some((s) => s === '..' || s === '.')) {
        refuse(`artifacts.json: ${a.name}: binary ${JSON.stringify(b)} is not a plain path`)
      }
    }
    if (wrap && (!SAFE_PATH.test(wrap) || wrap.split('/').some((s) => s === '..' || s === '.'))) {
      refuse(`artifacts.json: ${a.name}: wrap_in_directory ${JSON.stringify(wrap)} is not a plain path`)
    }
    // GoReleaser sets Checksum on exactly the artifacts of the checksums
    // file: one without it (checksum.ids) could never be verified
    const sum = a.extra?.Checksum
    if (typeof sum !== 'string' || !/^[a-z0-9-]+:[0-9a-f]+$/.test(sum)) refuse(`artifacts.json: ${a.name} is not in the checksums file; add its id to checksum.ids, or leave it out with the ids input`)
    algorithms.add(sum.split(':')[0])
    platforms.push({
      platform: key,
      file: templated(a.name, tag, version, 'the archive'),
      format,
      // GoReleaser lists the binaries of an archive in no fixed order
      binaries: [...new Set(binaries)].sort().map((b) => templated(b, tag, version, 'the binary')),
      wrap: templated(wrap, tag, version, 'the directory'),
      id: a.extra?.ID || '',
    })
  }

  const checksums = artifacts.filter((a) => a.type === 'Checksum')
  if (!checksums.length) refuse('artifacts.json: no checksum file; the installer verifies every download, keep checksum enabled')
  // checksum.split writes one digest file per artifact, each with ChecksumOf
  if (checksums.some((c) => c.extra?.ChecksumOf)) refuse('artifacts.json: split checksum files (checksum.split); the installer reads one combined file')
  if (checksums.length > 1) refuse(`artifacts.json: ${checksums.length} checksum files (checksum.split); the installer reads one combined file`)
  const checksum = checksums[0].name
  if (typeof checksum !== 'string' || !SAFE.test(checksum)) refuse(`artifacts.json: checksum file ${JSON.stringify(checksum)} is not a plain file name`)
  if (algorithms.size > 1) refuse(`artifacts.json: archives checksummed with ${[...algorithms].join(' and ')}`)
  const algorithm = [...algorithms][0]
  if (!ALGORITHMS.includes(algorithm)) refuse(`artifacts.json: checksum algorithm ${algorithm} is not one the installer verifies (${ALGORITHMS.join(', ')})`)

  // the file names of every release must differ per platform, or the
  // installer would download one file for two platforms
  const files = new Set(platforms.map((p) => p.file))
  if (files.size !== platforms.length) refuse('artifacts.json: two platforms share a file name')

  return {
    project,
    tag,
    version,
    snapshot,
    // the commit goes into the catalog's commit message: a hash or nothing
    commit: /^[0-9a-f]{7,64}$/.test(metadata.commit || '') ? metadata.commit : '',
    checksum: templated(checksum, tag, version, 'the checksums file'),
    algorithm,
    platforms,
  }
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
