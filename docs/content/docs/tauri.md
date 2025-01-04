---
title: "Beyond GoReleaser: Tauri apps"
description: A design note, not implemented, and open again since v0.3.0 makes the installer from the GoReleaser configuration. How a Tauri app such as octopot/sushi could get an installer at install.octolab.org, by writing GoReleaser's metadata.json and artifacts.json itself and teaching the installer to install a macOS app bundle.
---

# Beyond GoReleaser: Tauri apps

> **Status: a plan, open again.** Nothing on this page is implemented, and
> since v0.3.1 its first step does not apply at all: `publish` reads no
> `metadata.json` and holds the model against the release's assets and
> checksums file. Before that, since v0.3.0 the action
> makes the installer from the project’s GoReleaser configuration of Go
> builds, and of Rust builds since v0.5.1, and only checks it against `metadata.json` and `artifacts.json`
> (see [the release model](/model/)). A release without a GoReleaser
> configuration has no model. The plan below was written when the action
> read GoReleaser’s output; it needs a new first step before anything else.

This page planned an installer from `metadata.json` and `artifacts.json` in
GoReleaser’s shape, written by a project that doesn’t release with
GoReleaser:
[octopot/sushi](https://github.com/octopot/sushi), a macOS app built with
Tauri.

## Sushi’s release today

Sushi is a Tauri app for Apple silicon Macs with macOS 26 or later.
`src-tauri/tauri.conf.json` bundles one target, `app`, and its release job in
`.github/workflows/cd.yml` runs on a `macos-26` runner:

1. `npm run bundle` builds `Sushi.app`, signed with a Developer ID,
   notarized and stapled when the Apple secrets are set, signed ad hoc
   otherwise;
2. `release.mjs package` zips it with `ditto`, which keeps the bundle’s
   extended attributes, and writes `checksums.txt` for exactly those bytes;
3. the release is published with two assets:

   ```text
   sushi_0.3.1_darwin-arm64.zip    Sushi.app, zipped
   checksums.txt                   <sha256>  sushi_0.3.1_darwin-arm64.zip
   ```

4. a `tap` job renders a Homebrew cask from the published checksum and
   writes it to the tap.

This is the shape of a GoReleaser release with one platform, `darwin/arm64`,
one `zip` archive and one checksums file. Only the metadata is missing, and
the binary is a directory.

## 1. The release writes GoReleaser’s metadata

The release job writes the two files GoReleaser would have written, and
publishes them with the release, as `release.include_meta` does:

```json
{
  "project_name": "sushi",
  "tag": "v0.3.1",
  "version": "0.3.1",
  "commit": "<the released commit>"
}
```

```json
[
  {
    "name": "sushi_0.3.1_darwin-arm64.zip",
    "goos": "darwin",
    "goarch": "arm64",
    "type": "Archive",
    "extra": {
      "ID": "sushi",
      "Format": "zip",
      "Binaries": ["Sushi.app"],
      "Checksum": "sha256:<the sha256 of the zip>"
    }
  },
  {
    "name": "checksums.txt",
    "type": "Checksum",
    "extra": {}
  }
]
```

`release.mjs package` already knows every value: the version, the asset’s
name and its sha256. It writes `metadata.json` and `artifacts.json` next to
`checksums.txt`, and `gh release create` uploads the four files.

The model side is what v0.3.0 changed: the action reads these two files as
the witness of a configuration, not as the model. Before v0.3.0 they gave
one `Archive` for `darwin/arm64`, `sushi_${VERSION}_darwin-arm64.zip`,
format `zip`, the binary `Sushi.app`, and `checksums.txt` with `sha256`.
Sushi’s `cd.yml` gets the `install` job of [Get started](/quick-start/#3-add-the-job),
after `release`, next to `tap`.

## 2. The installer installs an app bundle

Today’s installer would refuse Sushi at the last step: it installs files
into `-b`, and `Sushi.app` is a directory, so it fails with
`sushi_0.3.1_darwin-arm64.zip has no Sushi.app`. The installer has to learn
app bundles first, and the action should refuse an `.app` binary until it
has. The plan:

- **An app bundle is a binary whose name ends in `.app`.** The installer
  treats it as a directory, on `darwin` only.
- **Unpacked with `ditto`.** `ditto -x -k` reverses `ditto -c -k`: it keeps
  the bundle’s symlinks, extended attributes and resource forks, which
  `unzip` may lose. macOS always has `ditto`.
- **Installed into `${APPDIR:-$HOME/Applications}`.** The bundle is copied
  with `ditto`, replacing an earlier one of the same name, so its code
  signature stays intact. `$HOME/Applications` needs no root; `APPDIR=/Applications`
  installs for every user. `-b` keeps its meaning for command-line binaries,
  so a release with both installs each where it belongs.
- **No quarantine to clear.** curl and wget set no `com.apple.quarantine`
  attribute, so Gatekeeper doesn’t stop the first launch as it does for a
  browser download. A notarized build is what the plan assumes anyway: the
  installer neither adds nor removes attributes.

Linux packages of Tauri, an AppImage or a `.deb`, are a later step: an
AppImage is close to an uploaded binary, a `.deb` needs `dpkg` and root, and
neither is built by Sushi today.

## 3. What stays the same

- **Checksums.** The zip is verified against `checksums.txt` before
  anything is unpacked, with `shasum -a 256` on a Mac.
- **The latest release.** The installer resolves the tag on github.com and
  downloads `sushi_${VERSION}_darwin-arm64.zip` of that release.
- **Platforms.** An Intel Mac fails before downloading:
  `darwin/amd64 is not supported by octopot/sushi v0.3.1; supported: darwin/arm64`.
- **The catalog.** One installer, `catalog/sushi/install.sh`, with its
  record, served at `install.octolab.org/sushi`.
- **The decisions.** Publish, unchanged, history, skip, and the refusals,
  exactly as for a GoReleaser release.

Homebrew stays the recommended way to install Sushi; the installer is for a
scripted setup of a Mac, a dotfiles run for instance, where one `curl` line
is simpler than a tap.

## Open questions

- Sushi needs macOS 26 or later, `minimumSystemVersion` in
  `tauri.conf.json`. The installer doesn’t check the OS version: an older
  macOS gets an app that refuses to start. A check needs the minimum in the
  metadata, which `artifacts.json` has no place for.
- An ad hoc build, made without the Apple secrets, installs the same way and
  isn’t notarized; whether the action should refuse to publish one is open.
