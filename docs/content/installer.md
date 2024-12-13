---
title: What the installer does
description: The POSIX shell script the action publishes to a catalog, such as install.octolab.org/<name>. Its flags and BINDIR, platform detection with the armv7 and darwin/all fallbacks, curl or wget, sha256 and sha512 verification, the archive formats, wrap_in_directory, root, a mirror of github.com, exit codes, and the header that makes its bytes deterministic.
---

# What the installer does

The installer is one POSIX shell script per project, `dist/<name>` in the
catalog, served at `<website><name>`, the website of the catalog
repository: `https://install.octolab.org/<name>` for octolab/install. It installs the latest stable release of the project,
or the tag you give it:

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin
wget -qO- https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin
```

It runs in `sh`, `dash`, `bash --posix`, busybox `sh` and the `sh` of macOS,
and needs nothing beyond a POSIX system: `uname`, `tar`, `install`, `mktemp`,
`awk`, `sed`, curl or wget, and a tool that hashes.

## Usage

```text
https://install.octolab.org/maintainer installs maintainer from https://github.com/octomation/maintainer/releases

Usage: curl -sSf https://install.octolab.org/maintainer | sh -s -- [-b bindir] [-d] [-x] [tag]
  -b  installation directory, ${BINDIR} or ./bin by default
  -d  debug logging
  -x  trace every command
  -h  this help
  tag a release tag, or latest: the latest release by default

Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
```

`-h` prints the usage and the platforms of the release the script was
generated from. Piped into `sh`, the flags follow `sh -s --`, and go before
the tag: an argument after the tag is refused with
`flags go before the tag: <arguments>` and exit code 2.

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -h
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin v0.6.0
curl -sSf https://install.octolab.org/maintainer | BINDIR=~/.local/bin sh
```

The directory is `-b`, else `$BINDIR`, else `./bin` under the current
directory; it is created when missing. Each binary is installed into it
with mode 0755, replacing a file of the same name.

## Step by step

1. **The platform.** `uname -s` and `uname -m` name the machine as GoReleaser
   names its targets, `os/arch`.
2. **The release.** The script asks github.com for the latest release, or
   for the given tag, and fails when there is none. `latest` is the same as
   no tag; a tag may hold letters, digits and `._+-` only.
3. **The build.** The script looks the platform up in the `case` written
   from the release, with the fallbacks below. A platform the release
   doesn’t have fails here, before any download, and names the ones it has.
4. **The download.** The archive and the checksums file of the release go
   into a temporary directory, removed when the script exits.
5. **The checksum.** The archive’s line in the checksums file must match its
   hash, or nothing is installed.
6. **The install.** The archive is listed, then unpacked in the temporary
   directory, and every binary of the release is installed into the
   directory.

## Platforms

`uname -s`, in lower case, is the OS: `linux`, `darwin`, `freebsd`, …;
`CYGWIN_NT…`, `MINGW…` and `MSYS_NT…` are `windows`, and SunOS on illumos is
`illumos`. Windows under MSYS, Cygwin or Git Bash is mapped this way, and the tests
fake its `uname` on Linux, but ci runs no Windows machine: it is not
exercised there. `uname -m` is the architecture:

| `uname -m` | Architecture |
|:--|:--|
| `x86_64`, `amd64` | `amd64` |
| `x86`, `i386` … `i686` | `386` |
| `aarch64`, `arm64` | `arm64` |
| `armv5…`, `armv6…` | `armv5`, `armv6` |
| `armv7…`, `armv8l` | `armv7` |
| `loongarch64` | `loong64` |
| anything else | as `uname -m` prints it: `riscv64`, `ppc64le`, `s390x`, … |

An `arm64` kernel with a 32-bit userland, where `getconf LONG_BIT` says
`32`, runs arm builds only: the script takes it as `armv7`.

The script tries the platform first, then the builds the machine also runs:

| The machine | Tried in order |
|:--|:--|
| `linux/armv7` | `linux/armv7`, `linux/armv6`, `linux/armv5`, `linux/all` |
| `linux/armv6` | `linux/armv6`, `linux/armv5`, `linux/all` |
| `darwin/arm64` | `darwin/arm64`, `darwin/all` |
| any other `os/arch` | `os/arch`, `os/all` |

So a 32-bit Raspberry Pi, even on a 64-bit kernel, takes the armv6 build GoReleaser makes by default,
and a Mac takes a universal binary, `darwin/all`, when the release has one
instead of per-architecture builds. An amd64 machine always takes the most
compatible build the release has, `v1` unless it built only higher levels;
see [the release model](/model/#one-build-per-platform).

## Downloads

The script uses curl when it is installed and wget otherwise. It asks
`https://github.com/<owner>/<repo>/releases/latest` (or `/releases/tag/<tag>`)
for the tag, with `Accept: application/json`, and downloads from
`https://github.com/<owner>/<repo>/releases/download/<tag>/`. No GitHub API,
no token and no rate limit of the API.

`INSTALLER_GITHUB_URL` points the script at a mirror of github.com that
serves the same paths:

```bash
curl -sSf https://install.octolab.org/maintainer | INSTALLER_GITHUB_URL=https://github.example.com sh
```

## Checksums

The script downloads the release’s one checksums file, finds the line of the
archive in it (`<hash>  <file>`, or `<hash> *<file>`), and compares the hash
with the archive’s. The algorithm is the release’s, `sha256` or `sha512`,
computed with the first tool present:

1. `sha256sum` or `sha512sum`;
2. `shasum -a 256` or `shasum -a 512`, as on macOS;
3. `openssl dgst -sha256` or `-sha512`.

A file without a line, or a hash that differs, fails the script before
anything is unpacked.

## Formats

| Format | Unpacked with |
|:--|:--|
| `tar.gz`, `tgz` | `tar -xzf` |
| `tar.xz`, `txz` | `tar -xJf` |
| `tar.zst`, `tzst` | `zstd -d` to a tar, then `tar -xf`; needs `zstd` |
| `tar` | `tar -xf` |
| `zip` | `unzip`; needs `unzip` |
| `gz` | `gunzip -c`, into the binary’s name |
| `binary` | copied as it is: an uploaded binary, `archives.formats: [ binary ]` |

Before it unpacks a tar or a zip archive, the script lists it twice, by name
and verbosely (`tar -tv…`; `unzip -Z` with Info-ZIP’s unzip), and refuses:

- a member with an absolute path or a `..` part;
- any link, hard or symbolic, a device or a fifo: a link could point the
  extraction, or the installed binary, at any file of the machine. busybox
  `tar` lists a hard link as `name -> target`, which is caught the same way.

With GNU tar and bsdtar, the macOS one, both refusals happen before
anything is extracted. busybox `tar` strips a leading `../` from a member
itself instead of listing it, so under busybox such a member is extracted,
inside the temporary directory, not refused. busybox `unzip` lists names
only: a zip is then checked for paths, not for links. Run as root, it passes `--no-same-owner` to `tar`, so
the files belong to root and not to the user who built the archive.

An archive made with `wrap_in_directory` holds its files in a directory;
the script knows its name from the release and takes the binaries from
there. A binary at a path inside the archive is installed under its file
name, and must be a regular file with exactly one name: a binary that is a
symbolic link, lies under one, or has another name, a hard link, is
refused. Every binary of the archive is installed, so an
archive of two binaries installs both.

## Exit codes

| Code | |
|:--|:--|
| 0 | installed, or `-h` |
| 1 | failed: no release, an unsupported platform, a download, a checksum, a missing tool or binary; the message names it |
| 2 | an unknown flag, or an argument after the tag: the usage goes to stderr |
| 130 | interrupted |

Every message goes to stderr, prefixed with the project’s name:
`maintainer: error: …`. [Troubleshooting](/troubleshooting/#the-installer)
lists them.

## The header

The action renders the installer from a template, filling in the names of
one release. Here are the header and the platform function of
octomation/maintainer v0.6.1, as the render command prints them:

```bash
npx --yes github:octomation/install-action#v0.3.0 render \
  --dist tests/fixtures/maintainer --repository octomation/maintainer \
  --catalog octolab/install
```

```sh
#!/bin/sh
# https://install.octolab.org/maintainer: installs maintainer from the GitHub releases of octomation/maintainer.
#
#   curl -sSf https://install.octolab.org/maintainer | sh -s -- [-b bindir] [-d] [-x] [tag]
#   wget -qO- https://install.octolab.org/maintainer | sh -s -- [-b bindir] [-d] [-x] [tag]
#
# source: octomation/maintainer
# version: v0.6.1
# generator: octomation/install-action
#
# Generated by octomation/install-action from the GoReleaser artifacts of
# octomation/maintainer v0.6.1. DO NOT EDIT: the next release replaces it.
# Shell functions after https://github.com/client9/shlib, public domain.
set -eu

OWNER='octomation'
REPO='maintainer'
PROJECT='maintainer'
CHECKSUM_ALGORITHM='sha256'
# INSTALLER_GITHUB_URL points the script at a mirror of github.com
GITHUB="${INSTALLER_GITHUB_URL:-https://github.com}"
GITHUB="${GITHUB%/}"

# platform sets FILE, FORMAT, BINARIES and WRAP for one OS/ARCH of the
# release; VERSION and TAG are set before it runs.
platform() {
  case "$1" in
  darwin/amd64)
    FILE="maintainer_${VERSION}_darwin-amd64.tar.gz"
    FORMAT='tar.gz'
    BINARIES="maintainer"
    WRAP=""
    ;;
  darwin/arm64)
    FILE="maintainer_${VERSION}_darwin-arm64.tar.gz"
    FORMAT='tar.gz'
    BINARIES="maintainer"
    WRAP=""
    ;;
  linux/amd64)
    FILE="maintainer_${VERSION}_linux-amd64.tar.gz"
    FORMAT='tar.gz'
    BINARIES="maintainer"
    WRAP=""
    ;;
  linux/arm64)
    FILE="maintainer_${VERSION}_linux-arm64.tar.gz"
    FORMAT='tar.gz'
    BINARIES="maintainer"
    WRAP=""
    ;;
  *) return 1 ;;
  esac
}
```

Three lines of the header say who owns the name and what the script
installs, for the next run of the action and for the catalog’s own page:

| Line | |
|:--|:--|
| `# source:` | the repository whose releases it installs: the owner of the name |
| `# version:` | the release it was generated from: an older release never replaces it |
| `# generator:` | what wrote it; a published installer has the action’s version, `octomation/install-action@v0.3.0` |

The first line and the usage name the installer’s own URL: the catalog’s
website followed by the name, or the raw file of the catalog on GitHub
when the catalog names no website.

The names are those of the release it was generated from, with the tag and
the version left as `${TAG}` and `${VERSION}`: the same script installs
`v0.6.0` or `v0.7.0` as long as the release names its archives, its
platforms and its checksums file the same way. A release that changes them
needs its own installer, and its release job publishes it.

### Why the bytes are deterministic

The script depends on the release model, the repository, the name, its URL
and the action version only: no date, no run number, platforms and binaries in a
fixed order. The same inputs give the same bytes, so a rerun of a release is
`unchanged` and writes nothing, and a diff in the catalog shows exactly what
a release changed. The last line of the script is `{ main "$@"; }`: a
download cut short anywhere defines functions and runs nothing, not even
`main` without its arguments.
