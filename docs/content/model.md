---
title: The release model
description: What the action reads from GoReleaser's metadata.json and artifacts.json, and the model it builds. Which artifacts count, the platform key, the most compatible build, the ids input, ${TAG} and ${VERSION} in names, the checksums file, and every refusal.
---

# The release model

The action never reads `.goreleaser.yml`. It reads the two files GoReleaser
writes to its `dist` directory for every run: `metadata.json`, the release,
and `artifacts.json`, everything the run built. In them every default,
template and override of the configuration is already applied, so the
installer installs what GoReleaser built and nothing else.

From the two files the action builds the release model: what an installer
needs to know about one release. This page is its contract;
`scripts/artifacts.mjs` implements it.

## metadata.json

| Key | Used as |
|:--|:--|
| `project_name` | the project’s name in the installer’s messages |
| `tag` | the release tag, `vX.Y.Z`; must be `source-tag` when publishing |
| `version` | the version; must be the tag without its `v` |
| `commit` | the released commit, in the catalog commit’s message; kept only when it is a hex hash of 7 to 64 digits, else left out |

`project_name`, `tag` and `version` must be plain names: letters, digits and
`._+-`. A version that is not the tag’s is a snapshot run
(`goreleaser release --snapshot`): publishing refuses it, the render command
accepts it with a note.

## Which artifacts count

An artifact of `artifacts.json` is installable when it is:

- an `Archive`: what `archives` builds, in any format the installer unpacks;
- an uploaded binary: a `Binary` whose `extra.Format` is `binary`, which is
  how GoReleaser v2 lists an archive with `formats: [ binary ]`, or an
  `UploadableBinary` of older releases.

A `Binary` without `extra.Format` is a build output, not an asset of the
release, and doesn’t count. Neither do the checksums file, the metadata,
Homebrew formulas, packages, signatures, SBOMs or anything else: the
installer installs binaries from archives.

An archive of files only, `meta: true` in `archives`, has no platform and no
binaries: it is skipped, not refused.

The `ids` input narrows the installable artifacts to the archives with those
ids, `extra.ID` in `artifacts.json`, the `id` of an entry of `archives`. An
id that no archive or uploaded binary has is refused, and the refusal lists
the ids the release has.

## The platform

Each installable artifact has a platform, its `goos` and `goarch`:

| Artifact | Platform |
|:--|:--|
| `goos: linux`, `goarch: amd64` | `linux/amd64` |
| `goos: linux`, `goarch: arm`, `goarm: 7` | `linux/armv7` |
| `goos: linux`, `goarch: arm`, no `goarm` | `linux/armv6`, GoReleaser’s default |
| `goos: darwin`, `goarch: all` | `darwin/all`: a universal binary |
| `goos: windows`, `goarch: amd64` | `windows/amd64` |

A platform is lowercase letters and digits on both sides of the slash; the
installer names the machine the same way. [What the installer does](/installer/#platforms)
says how it matches one to the other.

### One build per platform

A platform has one entry in the installer. When the release has several
builds of one platform that differ only in their microarchitecture level,
`goamd64` `v1` and `v3` for instance, the model takes the most compatible
one: it runs on every machine of that architecture. The same holds for
`goarm64`, `go386`, `gomips`, `goppc64` and `goriscv64`: levels compare as
numbers, `power8` before `power10`, and a software floating point comes
before a hardware one.

An archive in several formats, `archives.formats: [ tar.gz, zip ]`, is one
archive per format on the same platform. Formats the installer unpacks
win: an unsupported one, plain `xz` for instance, is left aside, and refused
only when it is the only format. Among the rest the model takes the one most
machines unpack without extra tools, in this order: `tar.gz`, `tgz`, `tar`,
`tar.xz`, `txz`, `zip`, `tar.zst`, `tzst`, `gz`, `binary`.

Two archives of one platform with different ids are another matter: an
archive and an uploaded binary of the same build, say. The action can’t
choose, and refuses; the `ids` input chooses:

```yaml
with:
  token: ${{ steps.catalog.outputs.token }}
  ids: default
```

Uploaded binaries of several builds on one platform, distinct
`extra.Binary`, are refused too, even on different CPU levels: the installer
downloads one file per platform. Put the binaries in an archive. One build
uploaded on two levels is one binary: the model takes the most compatible
level.

## What a platform holds

| Field | From |
|:--|:--|
| file | the artifact’s `name`, templated |
| format | `extra.Format` of an archive; `binary` for an uploaded binary |
| binaries | `extra.Binaries` of an archive, unique and sorted, templated; for an uploaded binary, `extra.Binary` with `extra.Ext`, as `hello.exe` |
| wrap | `extra.WrappedIn`, the directory of `wrap_in_directory`, templated |

A file name holds letters, digits and `._+-` only, a binary or the wrapping
directory may be a path of such names, without `.` or `..`. Every binary of
an archive is installed; a `gz` or an uploaded binary holds exactly one, and
is never wrapped in a directory.

The formats are those the installer unpacks: `tar.gz`, `tgz`, `tar.xz`,
`txz`, `tar.zst`, `tzst`, `tar`, `zip`, `gz` and `binary`. Two platforms
can’t share a file name: the installer would download one file for both.

## ${TAG} and ${VERSION}

The installer installs the latest release, not only the one it was generated
from, so the names in it are templates. In every file name, binary and
wrapping directory, and in the checksums file’s name, each occurrence of the
tag becomes `${TAG}`, then each occurrence of the version becomes
`${VERSION}`, but only where no digit touches it:

| In v1.2.3 | In the installer |
|:--|:--|
| `maintainer_1.2.3_linux-amd64.tar.gz` | `maintainer_${VERSION}_linux-amd64.tar.gz` |
| `hello-v1.2.3-linux-armv7.tar.gz` | `hello-${TAG}-linux-armv7.tar.gz` |
| `hello_1.2.3_checksums.txt` | `hello_${VERSION}_checksums.txt` |
| `tool_11.2.30_linux.tar.gz` | refused: `1.2.3` only inside a longer number |

A name that still holds the version inside a longer number, after the
replacement, is refused: the installer could not tell the version in it, and
would ask another release for a wrong file.

The installer sets `TAG` to the release it resolves and `VERSION` to the tag
without its `v`. A release that names its files another way than the release
the installer was made from needs its own installer: its release job
publishes it.

## The checksums file

The installer verifies every download, so the release needs GoReleaser’s
checksums file, and exactly one:

- no `Checksum` artifact is refused: keep `checksum` enabled, it is by
  default;
- `checksum.split` is refused: it writes a digest file per artifact, and
  the installer reads one combined file; so are two checksums files of any
  other origin;
- every archive the installer downloads must be in that file: GoReleaser
  records it as `extra.Checksum`, `algorithm:hex`, on exactly the artifacts
  it checksums. An archive without it is refused: add its id to
  `checksum.ids`, or leave it out with `ids`;
- the algorithm is the one of `extra.Checksum`, the part before the colon,
  `sha3-256` too; all archives must agree,
  and it must be `sha256`, GoReleaser’s default, or `sha512`. There is no
  fallback: an algorithm the release doesn’t record is never assumed.

The file’s name is templated like the archives’.

## The model of a release

For octomation/maintainer v0.6.1, `tests/fixtures/maintainer`:

| Platform | File | Format | Binaries | Wrap |
|:--|:--|:--|:--|:--|
| `darwin/amd64` | `maintainer_${VERSION}_darwin-amd64.tar.gz` | `tar.gz` | `maintainer` | |
| `darwin/arm64` | `maintainer_${VERSION}_darwin-arm64.tar.gz` | `tar.gz` | `maintainer` | |
| `linux/amd64` | `maintainer_${VERSION}_linux-amd64.tar.gz` | `tar.gz` | `maintainer` | |
| `linux/arm64` | `maintainer_${VERSION}_linux-arm64.tar.gz` | `tar.gz` | `maintainer` | |

with `checksums.txt`, `sha256`. The fixture of the tests,
`tests/fixtures/project`, exercises the rest: two binaries per archive, `v1`
and `v3` amd64 builds, armv6 and armv7, a zip for Windows, wrapped archives,
and a second archive of uploaded binaries that needs `ids`.

## Before publishing

Publishing ties the model to the release: `metadata.json` must be of
`source-tag`, and every file the installer of this release would download,
each platform’s file and the checksums file, must be an asset of the GitHub
release. A release published without one of them is refused before anything
is written.

## Refusals

Every refusal exits 1 and names the reason; `<…>` are the release’s values.
[Troubleshooting](/troubleshooting/#the-release-model) has the fix of each.

- `metadata.json: not an object`
- `artifacts.json: not a list`
- `<file>: not JSON: <reason>`
- `metadata.json: project_name "<name>" is not a plain name`
- `metadata.json: tag "<tag>" is not a plain tag`
- `metadata.json: version "<version>" is not a plain version`
- `metadata.json: version <version> is not the version of <tag>: a snapshot run, not a release`
- `artifacts.json: no archive or uploaded binary; GoReleaser built nothing to install`
- `artifacts.json: no archive with the id(s) <ids>; the ids are <known ids>`
- `artifacts.json: <name> has no goos or goarch; leave it out with the ids input`
- `artifacts.json: <name>: platform <os/arch> is not a plain os/arch`
- `artifacts.json: <os/arch> has the archives <name> (id <id>) and <name> (id <id>); choose one with the ids input`
- `artifacts.json: <os/arch> has <n> uploaded binaries (<name>, <name>); the installer downloads one file per platform, put the binaries in an archive`
- `artifacts.json: "<name>" is not a plain file name`
- `artifacts.json: <name>: format "<format>" is not one the installer unpacks (tar.gz, tgz, tar.xz, txz, tar.zst, tzst, tar, zip, gz, binary)`
- `artifacts.json: <name> holds no binary; an archive of files only is nothing to install`
- `artifacts.json: <name>: a gz holds one binary, not <n>`
- `artifacts.json: <name>: binary "<path>" is not a plain path`
- `artifacts.json: <name>: wrap_in_directory "<path>" is not a plain path`
- `artifacts.json: <name> is not in the checksums file; add its id to checksum.ids, or leave it out with the ids input`
- `artifacts.json: the <archive|binary|directory|checksums file> <name> holds <version> inside a longer number; the installer cannot tell the version in it`
- `artifacts.json: no checksum file; the installer verifies every download, keep checksum enabled`
- `artifacts.json: split checksum files (checksum.split); the installer reads one combined file`
- `artifacts.json: <n> checksum files (checksum.split); the installer reads one combined file`
- `artifacts.json: checksum file "<name>" is not a plain file name`
- `artifacts.json: archives checksummed with <algorithm> and <algorithm>`
- `artifacts.json: checksum algorithm <algorithm> is not one the installer verifies (sha256, sha512)`
- `artifacts.json: two platforms share a file name`
