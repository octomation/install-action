---
title: The release model
description: How the action makes the installer from a project's GoReleaser configuration at the tag, with the defaults of GoReleaser v2.20.3. Where the configuration comes from, the keys it reads, the templates it understands, the check against the assets and checksums of the published release, the witness of a dist directory, the project's side of the contract, the platform key, the most compatible build, the ids input, ${TAG} and ${VERSION}, the checksums file, and every refusal.
---

# The release model

The action makes the installer from the project’s GoReleaser configuration,
`.goreleaser.yml`, as godownloader did before it: GoReleaser builds the
archives from the configuration, and the action turns the same configuration
into the script that installs them, with GoReleaser’s defaults where the
configuration says nothing. Then it checks its reading against what the
release at hand published: every archive is an asset of the release, with
the sum its checksums file gives. A configuration the action reads one way
and GoReleaser another is a refusal, never a wrong installer.

What the action makes of a configuration is the release model: what an
installer needs to know about the releases of a project. This page is its
contract; `scripts/config.mjs`, `scripts/template.mjs`,
`scripts/artifacts.mjs` and `scripts/published.mjs` implement it.

## The project’s side

One installer serves a project’s releases from the first to the current
one, because the project keeps its configuration, and so its inventory,
uniform: the same archives, formats, binaries, wrapping directory and
checksums file in every release, up to the version in the names. That is
the project’s side of the contract, and a requirement on every project that
connects install-action. The action makes the installer of one release and
names it after that release; it can’t know what earlier releases held.

- **The installer’s range is `since`.** The record and the installer hold
  `since`, the oldest release the installer is said to install. The action
  keeps it while the next releases have the same layout and every stable
  release in between was published through it; otherwise it starts again
  at the release at hand. The input `since` is the project’s word for the
  range, which the action checks against the releases on GitHub.
  [What the action does](/publish/#since-how-far-back-an-installer-goes)
  has every rule.
- **A change of layout is noticed.** A release whose layout differs from
  the record’s starts its own range, with a warning; a late publication of
  an older release that the range is wrong about fails and says how to
  repair it. The installer answers a tag before `since` with where the
  older releases are, instead of a failed download; the catalog keeps the
  installer of an earlier layout in its history for the releases it
  installs.

## Where the configuration comes from

| Path | The configuration | Defaults | Checked against |
|:--|:--|:--|:--|
| `publish`, `link`, `render --release TAG` | the configuration of the repository at the tag, read through the API: the first of `.goreleaser.yml`, `.goreleaser.yaml`, `goreleaser.yml`, `goreleaser.yaml`, or the path of the input `config` (`--config`) | the action’s table, of GoReleaser v2.20.3 | the assets of the published release and its checksums file; `link` against nothing |
| `render --dist DIR` | `DIR/config.yaml`, which GoReleaser writes with every default applied | those of the GoReleaser that ran | the witness, `DIR/metadata.json` and `DIR/artifacts.json` |
| `render --config FILE --tag TAG`, `check` and `preview` | the file, or the configuration of the working copy | the action’s table | nothing: a preview; with a `dist`, `check` compares the snapshot’s witness with it and warns when it is stale |

Every publication is checked against its release; `publish` takes no
`dist`, and the release needs no `release.include_meta`. A preview says so
on stderr,
`preview: the installer of <tag> made from <file> with the defaults of GoReleaser v2.20.3; nothing GoReleaser built is compared with it`.

The configuration must be of `version: 2`; any other is refused. The action
reads YAML with the pinned `cue` (`cue export --out json`), the tool it
already runs for the record: anchors and merge keys work, and no npm
dependency is added.

## What is read

| Key | |
|:--|:--|
| `project_name` | the project’s name; required, since GoReleaser guesses it from files the action doesn’t read. With a `dist`, the `project_name` of `metadata.json` stands in when the configuration has none |
| `builds[]` | `id`, `binary`, `builder` (only `go`), `buildmode` (not `c-shared` or `c-archive`), `skip`, `targets`, else `goos`, `goarch`, the variants `goamd64` `go386` `goarm` `goarm64` `gomips` `goppc64` `goriscv64`, and `ignore` |
| `universal_binaries[]` | `id`, `ids`, `name_template`, `replace` |
| `archives[]` | `id`, `ids` (and the deprecated `builds`), `formats` (and `format`), `format_overrides`, `name_template`, `wrap_in_directory`, `strip_binary_directory`, `allow_different_binary_count`, `meta` |
| `checksum` | `name_template`, `algorithm`, `ids`, `disable`, `split` |

Nothing else of the configuration counts: `release`, `brews`, `nfpms`,
`signs`, hooks and the rest are GoReleaser’s business.

### The defaults

Where the configuration leaves a key out, the action uses the default of
GoReleaser v2.20.3, the version this repository’s `ci` pins, from its
sources:

| Key | Default |
|:--|:--|
| `builds` | one build, of id `project_name` and binary `project_name` |
| `goos`, `goarch` | `linux darwin windows`, `amd64 arm64 386`, without the pairs Go doesn’t build |
| the variants | `goamd64: v1`, `go386: sse2`, `goarm: 6`, `goarm64: v8.0`, `gomips: hardfloat`, `goppc64: power8`, `goriscv64: rva20u64` |
| the binary of windows | with `.exe`; of `wasm`, with `.wasm` |
| `archives` | one archive, of id `default`, `formats: [ tar.gz ]`, every build |
| `archives[].name_template` | `{{ .ProjectName }}_{{ .Version }}_{{ .Os }}_{{ .Arch }}{{ with .Arm }}v{{ . }}{{ end }}{{ with .Mips }}_{{ . }}{{ end }}{{ if not (eq .Amd64 "v1") }}{{ .Amd64 }}{{ end }}`; with `binary` among the formats, `{{ .Binary }}_…` |
| `universal_binaries[]` | id `project_name`, `ids` its id, `name_template: '{{ .ProjectName }}'` |
| `checksum` | `algorithm: sha256`, `name_template: '{{ .ProjectName }}_{{ .Version }}_checksums.txt'`, every archive |

GoReleaser of another version may differ. On the path with `dist`, the
defaults are those of the GoReleaser that ran; on the path of a
publication, a default that gives another name or format shows as an
archive the release doesn’t have, and a refusal that names it. Nothing more
is promised across GoReleaser v2.

## Templates

GoReleaser’s names are Go templates. The action evaluates them itself, in a
closed subset, so that every name it writes into the installer is the same
for every release, but for the tag and the version:

- **Fields**: `.ProjectName`, `.Binary`, `.Os`, `.Arch`, `.Arm`, `.Arm64`,
  `.Amd64`, `.I386`, `.Mips`, `.Ppc64`, `.Riscv64`, `.Version`, `.Tag`.
- **Functions**: `eq`, `ne`, `and`, `or`, `not`, `title`, `tolower`,
  `toupper`, `replace`, `trimprefix`, `trimsuffix`, `trim`; pipes, `if`,
  `else if`, `with`, comments and trim markers. `title` takes one word of
  ASCII letters and digits and gives what GoReleaser gives: its first
  letter up, every other letter down (`linux` is `Linux`, `macOS` is
  `Macos`, `386sx` is `386Sx`); anything else, `a.b` or `x86_64`, is
  refused, since GoReleaser breaks such words by Unicode rules the action
  doesn’t follow.
- **The release is written out, never decided on.** `.Version` becomes
  `${VERSION}` in the installer, `.Tag` becomes `${TAG}`. They, and every
  value made from them, such as a `binary` that holds `.Version`, may only
  be written into a name: a condition over them, or a function of them, is
  refused, in every branch, taken or not, since another release would take
  another branch.
- **Anything else is refused by name**: `.Env`, `.Date`, `.Commit`,
  `.Major`, `.RawVersion`, `.Var`, variables, numbers, `printf`,
  `envOrDefault`, `range`, `template`, and a field GoReleaser does not set
  where it is used, such as `.Os` in `checksum.name_template`. A name with
  `$` is refused too: the installer could not write it.
- **Every other key is plain.** A template in a key the model reads that is
  not a name, `skip: '{{ eq .Version "1.2.3" }}'` or
  `checksum.disable: '{{ … }}'`, is refused with the key named: a release
  must decide nothing about what is built.

A literal version in a name, `tool_1.2.3_{{ .Version }}`, stays a literal.

## Against the published release

On the paths of a publication and of `render --release`, the model of the
configuration, its names expanded for the release’s tag and version, is
held against what the release published:

- every archive of the model, and the checksums file, is an asset of the
  release;
- the checksums file has a line for every archive, and the sum of the
  asset is that line’s. For `sha256` the action takes the asset’s
  `digest`, which GitHub computes on upload; for `sha512`, or without a
  digest, it downloads the asset through the API and hashes it.

The first difference refuses, naming the file: the installer would
download a file the release doesn’t have, or one whose sum it would refuse.
What this proves: the installer of this release, as the action renders it,
downloads files the release has and verifies them; for another release it
holds as far as nothing in the model depends on the release, which the
template rules make true.

## The witness of a dist

With a `dist` directory, for `render --dist` and for the snapshot `check`
and `preview` run `version-command` on, the model of `DIR/config.yaml` is
compared with the model read from `artifacts.json`, whole and in both
directions, for the chosen archive ids:

- the same set of platforms;
- for each platform, the file name, the format, the binaries and the
  wrapping directory;
- the checksums file and its algorithm, and every chosen file in it.

The first difference refuses:
`<configuration> does not describe <tag>: <os/arch>: the configuration gives <X>, GoReleaser built <Y>`.
`metadata.json` gives the tag and the version; a snapshot’s version is not
its tag’s, which `render` notes and accepts.

## Which archives count

From the builds and the archives, the model takes what the installer can
download:

- an archive: an entry of `archives` in a format the installer unpacks;
- an uploaded binary: an entry with `formats: [ binary ]`, one file per
  build;
- a universal binary of `universal_binaries`, `darwin/all`; with
  `replace: true` it replaces the darwin builds it is made of.

An archive of files only, `meta: true`, is left out. A build with `skip`
is left out, and an archive that takes no build has nothing for that
platform. `format_overrides` apply to a `goos` by prefix, as in GoReleaser,
and the format `none` leaves the platform out.

The `ids` input narrows the archives to those with these ids, the `id` of
an entry of `archives`, `default` unless set. An id that no archive has is
refused, and the refusal lists the ids there are.

## The platform

Each archive has a platform, its `goos` and `goarch`:

| Build | Platform |
|:--|:--|
| `goos: linux`, `goarch: amd64` | `linux/amd64` |
| `goos: linux`, `goarch: arm`, `goarm: 7` | `linux/armv7` |
| `goos: linux`, `goarch: arm`, no `goarm` | `linux/armv6`, GoReleaser’s default |
| a universal binary | `darwin/all` |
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

An archive in several formats, `formats: [ tar.gz, zip ]`, is one archive
per format on the same platform. Formats the installer unpacks win: an
unsupported one, plain `xz` for instance, is left aside, and refused only
when it is the only format. Among the rest the model takes the one most
machines unpack without extra tools, in this order: `tar.gz`, `tgz`, `tar`,
`tar.xz`, `txz`, `zip`, `tar.zst`, `tzst`, `gz`, `binary`.

Two archives of one platform with different ids are another matter: an
archive and an uploaded binary of the same build, say. The action can’t
choose, and refuses; the `ids` input chooses:

```yaml
with:
  token: ${{ steps.catalog.outputs.token }}
  catalog-repository: octolab/install
  catalog-url: https://install.octolab.org
  ids: default
```

Uploaded binaries of several builds on one platform are refused too, even
on different CPU levels: the installer downloads one file per platform. Put
the binaries in an archive.

## What a platform holds

| Field | From |
|:--|:--|
| file | the archive’s `name_template` with its format’s extension; for an uploaded binary, the name with the `.exe` of windows |
| format | the archive’s format, after `format_overrides` |
| binaries | the `binary` of every build in the archive, with `.exe` on windows, under its path unless `strip_binary_directory`; for an uploaded binary, the binary’s base name |
| wrap | `wrap_in_directory`: `true` is the archive’s name without its extension, a template is evaluated, `false` or none is no directory |

A file name holds letters, digits and `._+-` only, a binary or the wrapping
directory may be a path of such names, without `.` or `..`. Every binary of
an archive is installed, into one directory under its base name: two
binaries of one platform with the same base name, `one/tool` and
`two/tool`, are refused, since one would overwrite the other. A `gz` or an
uploaded binary holds exactly one, and is never wrapped in a directory. An archive whose platforms hold different
numbers of binaries is refused unless `allow_different_binary_count`, as
GoReleaser refuses it.

The formats are those the installer unpacks: `tar.gz`, `tgz`, `tar.xz`,
`txz`, `tar.zst`, `tzst`, `tar`, `zip`, `gz` and `binary`. Two platforms
can’t share a file name: the installer would download one file for both.

## ${TAG} and ${VERSION}

The installer installs the latest release, not only the one it was made
from, so the names in it are templates: `{{ .Version }}` in the
configuration is `${VERSION}` in the installer, `{{ .Tag }}` is `${TAG}`.

| Template | In the installer |
|:--|:--|
| `{{ .ProjectName }}_{{ .Version }}_{{ .Os }}-{{ .Arch }}` | `maintainer_${VERSION}_linux-amd64.tar.gz` |
| `{{ .ProjectName }}-{{ .Tag }}-{{ .Os }}-{{ .Arch }}{{ with .Arm }}v{{ . }}{{ end }}` | `hello-${TAG}-linux-armv7.tar.gz` |
| `{{ .ProjectName }}_{{ .Version }}_checksums.txt` | `hello_${VERSION}_checksums.txt` |

The installer sets `TAG` to the release it resolves and `VERSION` to the tag
without its `v`. A tag with a prefix, or a version template of GoReleaser’s
own, gives a version that is not the tag’s, and is refused: the installer
computes the version from the tag.

## The checksums file

The installer verifies every download, so the release needs GoReleaser’s
checksums file, and exactly one:

- `checksum.disable` is refused: keep `checksum` enabled, it is by default;
- `checksum.split` is refused: it writes a digest file per artifact, and
  the installer reads one combined file;
- every archive the installer downloads must be in that file: an archive
  that `checksum.ids` leaves out is refused; add its id to `checksum.ids`,
  or leave it out with the `ids` input;
- the algorithm is `checksum.algorithm`, and must be `sha256`, GoReleaser’s
  default, or `sha512`.

The file’s name is `checksum.name_template`, written with `${VERSION}` and
`${TAG}` like the archives’.

## The model of a release

octomation/maintainer, `tests/fixtures/maintainer`, has one build for
darwin and linux, amd64 and arm64, one archive and a checksums file:

```yaml
version: 2
project_name: maintainer
builds:
  - id: maintainer
    binary: maintainer
    goos: [ darwin, linux ]
    goarch: [ amd64, arm64 ]
archives:
  - id: maintainer
    formats: [ tar.gz ]
    name_template: "{{.ProjectName}}_{{.Version}}_{{.Os}}-{{.Arch}}"
checksum: { name_template: checksums.txt }
```

| Platform | File | Format | Binaries | Wrap |
|:--|:--|:--|:--|:--|
| `darwin/amd64` | `maintainer_${VERSION}_darwin-amd64.tar.gz` | `tar.gz` | `maintainer` | |
| `darwin/arm64` | `maintainer_${VERSION}_darwin-arm64.tar.gz` | `tar.gz` | `maintainer` | |
| `linux/amd64` | `maintainer_${VERSION}_linux-amd64.tar.gz` | `tar.gz` | `maintainer` | |
| `linux/arm64` | `maintainer_${VERSION}_linux-arm64.tar.gz` | `tar.gz` | `maintainer` | |

with `checksums.txt`, `sha256`. The fixture of the tests,
`tests/fixtures/project`, exercises the rest: two binaries per archive, `v1`
and `v3` amd64 builds, armv6 and armv7, a zip for Windows, wrapped archives,
and a second archive of uploaded binaries that needs `ids`;
`tests/fixtures/matrix` holds real GoReleaser runs of the defaults,
universal binaries and the formats, each compared with the action’s own
table.

## Before publishing

Publishing ties the model to the release: every file the installer of this
release would download, each platform’s file and the checksums file, must
be an asset of the GitHub release, with the sum the checksums file gives. A
release published without one of them, or with an asset replaced after the
sums were written, is refused before anything is written.

## Refusals

Every refusal exits 1 and names the reason; `<…>` are the project’s values,
and `<configuration>` is `.goreleaser.yml`, the path of `config`, or
`dist/config.yaml`. [Troubleshooting](/troubleshooting/#the-release-model)
has the fix of each.

- `<configuration>: version <n>; the action reads GoReleaser configurations of version: 2`
- `<configuration>: not YAML cue reads: <reason>`, `<configuration>: not a mapping`
- `<configuration>: no project_name; … set project_name`
- `<configuration>: project_name "<name>" is not a plain name`
- `<configuration>: builds[<i>].builder: <builder>; the action reads the builds of Go`
- `<configuration>: builds[<i>].buildmode: <mode> builds a library, not a program an installer installs`
- `<configuration>: <key>: "<value>" is a template; the action reads a plain value here, so that a release decides nothing`
- `<configuration>: <key> "<template>": <action>: <field or function>, which the action does not read: …`
- `<configuration>: <key> "<template>": <action>: <function> takes .Version, which differs per release; …`, and the same of a condition over `.Version` or `.Tag`
- `<configuration>: <key> "<template>": <action>: title takes "<value>"; the action title-cases a single word of ASCII letters and digits`
- `<configuration>: <key>: its platforms hold different numbers of binaries, which GoReleaser refuses without allow_different_binary_count`
- `<configuration>: checksum.disable: the installer verifies every download; keep checksum enabled`
- `<configuration>: checksum.split: split checksum files; the installer reads one combined file`
- `<configuration> does not describe <tag>: <os/arch>: the configuration gives <X>, GoReleaser built <Y>`
- `<configuration>: no archive or uploaded binary; GoReleaser builds nothing to install`
- `<configuration>: no archive with the id(s) <ids>; the ids are <known ids>`
- `<configuration>: <os/arch> has the archives <name> (id <id>) and <name> (id <id>); choose one with the ids input`
- `<configuration>: <os/arch> has <n> uploaded binaries (<name>, …); the installer downloads one file per platform, put the binaries in an archive`
- `<configuration>: "<name>" is not a plain file name`
- `<configuration>: <name>: format "<format>" is not one the installer unpacks (tar.gz, tgz, tar.xz, txz, tar.zst, tzst, tar, zip, gz, binary)`
- `<configuration>: <name>: a gz holds one binary, not <n>`
- `<configuration>: <name>: binary "<path>" is not a plain path`, and the same of `wrap_in_directory`
- `<configuration>: <name>: the binaries <path> and <path> both install as <base name>, one over the other; give the builds different binary names`
- `<configuration>: <name> is not in the checksums file; add its id to checksum.ids, or leave it out with the ids input`
- `<configuration>: checksum algorithm <algorithm> is not one the installer verifies (sha256, sha512)`
- `<configuration>: two platforms share a file name`
- `<owner>/<repo> <tag>: the release has no <files>, which the model of .goreleaser.yml at <tag> names; the installer would download nothing`
- `<owner>/<repo> <tag>: <checksums> has no line for <name>`
- `<owner>/<repo> <tag>: the <algorithm> of <name> is <sum>, but <checksums> says <sum>; the installer would refuse the download`
- `<owner>/<repo> <tag>: <checksums> could not be downloaded`, `<owner>/<repo> <tag>: <name> could not be downloaded to check its sum`
- `metadata.json: not an object`, `artifacts.json: not a list`, `<file>: not JSON: <reason>`
