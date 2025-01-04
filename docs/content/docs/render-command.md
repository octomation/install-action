---
title: Render an installer
description: The render, check, preview and link commands for maintainers. Print the installer of a GoReleaser configuration, a dist directory or a published release with npx, without publishing it; preview a configuration with the defaults of GoReleaser v2.20.3; its flags, where the repository comes from, snapshots, since, command render in a workflow, install-action check for a catalog and its history, and the links of the other hubs as refs of the Hugs contract.
---

# Render an installer

The `render` command prints the installer of a release, the way a
publication would write it, and writes nothing to the catalog. Project
maintainers check what their GoReleaser configuration gives before a
release; catalog maintainers read the installer of any published release.

```bash
npx --yes github:octomation/install-action#v0.5.1 render --config .goreleaser.yml --tag v0.6.1
```

It needs Node.js 22 or later and no install: `npx` runs the release from
GitHub. It runs no GoReleaser: it reads the configuration, and compares it
with what a GoReleaser run wrote, or with what a release published, when
there is one.

## Flags

```text
install-action render [--dist DIR | --release TAG [--config PATH] | --config FILE --tag TAG]
                      [--repository OWNER/NAME] [--name NAME] [--ids ID,...]
                      [--since TAG] [--output FILE]
```

| Flag | Default | |
|:--|:--|:--|
| `--dist` | `dist` | a GoReleaser dist directory with `config.yaml`, `metadata.json` and `artifacts.json` |
| `--release` | | a published release tag instead: the configuration of the repository at the tag, checked against the release’s assets and checksums file |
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
npx --yes github:octomation/install-action#v0.5.1 render --config .goreleaser.yml --tag v0.6.1 -o install.sh
sh install.sh -h
```

The command reads the file with the action’s table of GoReleaser’s
defaults and compares it with nothing, and says so on stderr:

```text
preview: the installer of v0.6.1 made from .goreleaser.yml with the defaults of GoReleaser v2.20.3; nothing GoReleaser built is compared with it
```

A preview shows what the action makes of the configuration and every
refusal of [the release model](/model/); a publication adds the check
against what the release published.

## From a dist directory

After any GoReleaser run, a snapshot too:

```bash
goreleaser release --snapshot --clean
npx --yes github:octomation/install-action#v0.5.1 render --dist dist -o install.sh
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

As a publication does: the configuration of the repository at the tag,
read through the API, with the action’s table of defaults, and every
archive held against the release’s assets and the sums of its checksums
file. The release needs no `include_meta`:

```bash
GITHUB_TOKEN="$(gh auth token)" npx --yes github:octomation/install-action#v0.5.1 \
  render --release v0.6.1 --repository octomation/maintainer
```

`GITHUB_TOKEN`, if set, reads the configuration and the release: a private
repository needs it, and it raises the API’s rate limit. The release must
be published, not a draft. `--config PATH` names the configuration in the
repository when it is not one of the names GoReleaser looks for.

## The script it prints

It is the script a publication writes, byte for byte, but for two lines:
the action writes its version into `# generator:`,
`octomation/install-action@v0.5.1`, where the command writes
`octomation/install-action`, and a publication’s `SINCE` may reach back
further than the tag, where the command takes `--since` or the tag.
[What the installer does](/installer/#the-header) shows one.

## In a workflow

`command: render` writes the installer to a file on the runner, from the
`dist` input or from the configuration and the release of the tag (`tag`;
empty, the latest stable release of `repository`), and publishes nothing:

```yaml
- name: Render the installer
  id: render
  uses: octomation/install-action@v0.5.1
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
install-action check [--root DIR]
```

checks the records of a catalog checkout: every `catalog/<name>/` holds
`index.json` and `install.sh`, and `icon.svg` when the record names it;
the record passes `#InstallRecord` of the schema package in `dist/schema/hugs/`,
the icon is one a hub takes, and the record agrees with its installer. A
name belongs to one repository, the one its line of `ownership.yml` gives:
the file must be there and parse, every name with records has a line, and
the record and the files of its history carry the id of that line. A card or a version
file of the previous contract, as v0.3.3 and earlier wrote it, is refused
with the fix. Every `history/<name>/` belongs to a record: each version
file passes `#InstallVersion`, the file of the record’s tag agrees with the
record, and each version’s installer exists and installs it. An installer
that downloads from another name than the record’s `repository` passes only
when GitHub confirms it is the same repository, so the check asks the API,
with `GITHUB_TOKEN` or `GH_TOKEN` when set. The check reads no `hugs.json`
and no organization variable, and names no address. [The check](/reference/#the-check) has every rule.

```bash
GITHUB_TOKEN="$(gh auth token)" \
  npx --yes github:octomation/install-action#v0.6.0 check --root .
```

## Preview a project

```text
install-action preview (--event-file FILE|- | --repository-file FILE|-)
                       [--path DIR] [--repository OWNER/NAME] [--name NAME]
                       [--config PATH] [--ids ID,...] [--since TAG]
                       [--version-command CMD] [--notice TEXT]
```

is the action’s pure, zero-network `command: check` on a working copy,
before the tag: it reads repository metadata from `--event-file` (a GitHub
Actions event payload with `.repository`) or `--repository-file` (a bare
GitHub repository JSON object; pass `-` for stdin), reads `README.md`,
`docs/public/icon.svg`, `.github/hugs.json` and the GoReleaser
configuration at `DIR` (`.` by default) in pure JS without `cue` or network
calls, and prints the record the catalog would get without the fields of
the release, a line per axis, `axis <axis>: <value>` (`—` when there is
none, and a note for a value no project uses yet), and its warnings.
[The hubs](/hubs/#three-commands) has what it refuses.

```bash
gh api repos/<owner>/<repo> | npx -y github:octomation/install-action#v0.6.0 preview --path . --repository-file -
```

## Verify a local snapshot dist

```text
install-action verify-dist --dist DIR [--path DIR] [--config PATH]
                           [--ids ID,...] [--version-command CMD]
```

checks a local GoReleaser snapshot `dist` directory after
`goreleaser release --snapshot --clean` against the working copy’s
GoReleaser configuration and, when `--version-command` is given, unpacks
the archive for this machine and verifies that the command prints the
snapshot’s version.

```bash
npx -y github:octomation/install-action#v0.6.0 verify-dist --dist dist --path . --version-command "<binary> version"
```

## Links for the other hubs

```text
install-action link --catalog-repository OWNER/NAME [--tag TAG] [--repository OWNER/NAME]
                    [--name NAME] [--since TAG] [--config PATH] [--ids ID,...]
                    [--output FILE]
install-action link --hub DIR --catalog-repository OWNER/NAME [--output FILE]
```

prints the link the other hubs put into their records about the installer
of `TAG`, one `#InstallRef` of the Hugs contract: `type` `install`, the
`showcase` of `--catalog-repository`, the installer's `name` there, the
`tag`, `since` (`--since`, else `null`) and the platforms of the
configuration at `TAG`; facts only, no address or command. Without
`--tag`, of the latest stable release. No link prints nothing, writes no
`--output`, says why on stderr and exits 0: a private repository, a tag
that is not a stable `vX.Y.Z`, or a release that is missing, a draft or a
prerelease. `--hub` reads the records of a working copy of the catalog and
prints the refs of all of them by `repository_id`, with the `tag`, `since`
and `platforms` of each record; a repository with several names gives the
ref of its main one (the name equal to the repository's, else the newest
tag), and a line `notice: …` names the others.
[The link](/reference/#the-link) has the fields.

```bash
npx -y github:octomation/install-action#v0.6.0 link --hub . --catalog-repository example/install
```

## Exit codes

`0` printed, every record passes, the preview passes, or `link` printed a
link or said why there is none; `1` refused (a configuration the model
refuses, a witness that differs, a release without an archive of the model
or with a sum its checksums file doesn’t give, a record or a history that
fails the check, a form error of the card); `2` usage (an unknown flag, `--dist` with
`--release`, `--config FILE` without `--tag`, `--tag` without
`--config FILE`, a repository that is not `OWNER/NAME`, an invalid name or
tag).

`-h`, `help` and `render -h` print the usage and exit 0; with no command at
all, the usage exits 2.
