---
title: Render an installer
description: The render and check commands for maintainers. Print the installer of a GoReleaser configuration, a dist directory or a published release with npx, without publishing it; preview a configuration with the defaults of GoReleaser v2.20.3; its flags, where the repository comes from, snapshots, since, command render in a workflow, and install-action check for a catalog.
---

# Render an installer

The `render` command prints the installer of a release, the way a
publication would write it, and writes nothing to the catalog. Project
maintainers check what their GoReleaser configuration gives before a
release; catalog maintainers read the installer of any published release.

```bash
npx --yes github:octomation/install-action#v0.3.0 render --config .goreleaser.yml --tag v0.6.1
```

It needs Node.js 22 or later and no install: `npx` runs the release from
GitHub. It runs no GoReleaser: it reads the configuration, and compares it
with what a GoReleaser run wrote, when there is one.

## Flags

```text
install-action render [--dist DIR | --release TAG [--config PATH] | --config FILE --tag TAG]
                      [--repository OWNER/NAME] [--name NAME] [--ids ID,...]
                      [--since TAG] [--output FILE]
```

| Flag | Default | |
|:--|:--|:--|
| `--dist` | `dist` | a GoReleaser dist directory with `config.yaml`, `metadata.json` and `artifacts.json` |
| `--release` | | a published release tag instead: the configuration of the repository at the tag, and `metadata.json` and `artifacts.json` of the release |
| `--config` | | with `--release`, the path of the configuration in the repository; without, a local file to preview |
| `--tag` | | with `--config FILE`: the release the preview names its files after |
| `--repository` | `GITHUB_REPOSITORY`, then the `origin` remote | `OWNER/NAME` of the project on GitHub |
| `--name` | repository name | the installer’s name, as [the input](/reference/#inputs) |
| `--ids` | all | comma-separated archive ids, when two archives share a platform |
| `--since` | the tag of the release | the oldest release the installer installs; a render reads no history |
| `--output`, `-o` | stdout | write the installer to a file, mode 0755 |

The installer names no address, so the command needs no catalog. `--dist`,
`--release` and `--config FILE --tag TAG` exclude each other. Flags take a
value as `--flag value` or `--flag=value`.

## A preview of a configuration

Before any GoReleaser run, in the project’s checkout:

```bash
npx --yes github:octomation/install-action#v0.3.0 render --config .goreleaser.yml --tag v0.6.1 -o install.sh
sh install.sh -h
```

The command reads the file with the action’s table of GoReleaser’s
defaults and compares it with nothing, and says so on stderr:

```text
preview: the installer of v0.6.1 made from .goreleaser.yml with the defaults of GoReleaser v2.20.3; nothing GoReleaser built is compared with it
```

A preview shows what the action makes of the configuration and every
refusal of [the release model](/model/); a publication adds the witness of
what GoReleaser built.

## From a dist directory

After any GoReleaser run, a snapshot too:

```bash
goreleaser release --snapshot --clean
npx --yes github:octomation/install-action#v0.3.0 render --dist dist -o install.sh
```

The command reads `dist/config.yaml`, the configuration as GoReleaser ran
it, and checks it against `metadata.json` and `artifacts.json` of the same
run. The repository comes from the `origin` remote when `--repository` and
`GITHUB_REPOSITORY` are not set. A snapshot’s version is not its tag’s; the
command says so on stderr and renders it anyway:

```text
note: 0.6.2-SNAPSHOT-acd3933 is a snapshot of v0.6.1; the installer names files by the version of the release it installs
```

The installer of a snapshot installs published releases, by their own
version: the names it looks for are those the snapshot would have had as a
release.

## From a published release

A release made with `release.include_meta: true` carries the witness:

```bash
GITHUB_TOKEN="$(gh auth token)" npx --yes github:octomation/install-action#v0.3.0 \
  render --release v0.6.1 --repository octomation/maintainer
```

`GITHUB_TOKEN`, if set, reads the configuration and the release: a private
repository needs it, and it raises the API’s rate limit. The release must
be published, not a draft.

## The script it prints

It is the script a publication writes, byte for byte, but for two lines:
the action writes its version into `# generator:`,
`octomation/install-action@v0.3.0`, where the command writes
`octomation/install-action`, and a publication’s `SINCE` may reach back
further than the tag, where the command takes `--since` or the tag.
[What the installer does](/installer/#the-header) shows one.

## In a workflow

`command: render` writes the installer to a file on the runner, from the
`dist` input or from the configuration and the release of `source-tag`, and
publishes nothing:

```yaml
- name: Render the installer
  id: render
  uses: octomation/install-action@v0.3.0
  with:
    command: render
    dist: dist
- name: Install the release with it
  env:
    SCRIPT: ${{ steps.render.outputs.script-file }}
  run: sh "${SCRIPT}" -b "${RUNNER_TEMP}/bin"
```

The file is `install-<name>.sh` in `RUNNER_TEMP`. `repository` sets the
project, the workflow’s repository by default; `name`, `ids`, `config`,
`since` and `github-token` work as for `publish`. It sets the outputs
`decision` (`render`), `name`, `script-path`, `script-file` and `version`,
and writes the step summary. This repository’s `ci` runs it on
`tests/fixtures/maintainer`, installs octomation/maintainer v0.6.1 with the
result on Linux amd64 and arm64, both macOS architectures and Alpine, and
installs the latest maintainer release without a tag, against github.com,
printing the installer’s log when that fails. The last step couples `ci` to
maintainer’s next releases: one that renames its archives fails it until
`tests/fixtures/maintainer` is refreshed from that release.
`cd` runs all of `ci` on a version tag, as a reusable workflow, before it
releases the action.

## Check a catalog

```text
install-action check [--root DIR] [--gate required]
```

checks the records of a catalog checkout: every `catalog/<name>/` holds
exactly `index.json` and `install.sh`, the record passes the schema and
agrees with its installer, and, with `PUB_INSTALL` in the environment, is
admitted. [The check](/reference/#the-check) has every rule.

```bash
PUB_INSTALL="$(gh variable get PUB_INSTALL --org octolab)" \
  npx --yes github:octomation/install-action#v0.3.0 check --root . --gate required
```

## Exit codes

`0` printed, or every record passes; `1` refused (a configuration the
model refuses, a witness that differs, a release without its metadata, a
record that fails the check); `2` usage (an unknown flag, `--dist` with
`--release`, `--config FILE` without `--tag`, `--tag` without
`--config FILE`, a repository that is not `OWNER/NAME`, an invalid name or
tag).

`-h`, `help` and `render -h` print the usage and exit 0; with no command at
all, the usage exits 2.
