---
title: Render an installer
description: The render command for maintainers. Print the installer of a GoReleaser dist directory or of a published release with npx, without publishing it; its flags, the catalog URL the installer names, where the repository comes from, snapshots, and command render in a workflow.
---

# Render an installer

The `render` command prints the installer of a release, the way a
publication would write it, and writes nothing to the catalog. Project
maintainers check what their GoReleaser configuration gives before a
release; catalog maintainers read the installer of any published release.

```bash
npx --yes github:octomation/install-action#v0.3.0 render --dist dist --catalog octolab/install
```

It needs Node.js 22 or later and no install: `npx` runs the release from
GitHub. It reads no `.goreleaser.yml` and runs no GoReleaser: it reads what a
GoReleaser run wrote.

## Flags

```bash
npx --yes github:octomation/install-action#v0.3.0 render \
  (--catalog OWNER/NAME | --catalog-url URL) \
  [--dist DIR | --release TAG] [--repository OWNER/NAME] [--name NAME] \
  [--ids ID,...] [--output FILE]
```

| Flag | Default | |
|:--|:--|:--|
| `--catalog` | | `OWNER/NAME` of the catalog: the installer’s URL is `<website><name>`, the website of the repository on GitHub, else its raw `dist/<name>` |
| `--catalog-url` | | another https site instead of the catalog’s website: the URL is `<URL><name>`; for a preview, or without GitHub |
| `--dist` | `dist` | a GoReleaser dist directory with `metadata.json` and `artifacts.json` |
| `--release` | | a published release tag instead: both files are downloaded from it |
| `--repository` | `GITHUB_REPOSITORY`, then the `origin` remote | `OWNER/NAME` of the project on GitHub |
| `--name` | repository name | the installer’s name, as [the input](/reference/#inputs) |
| `--ids` | all | comma-separated archive ids, when two archives share a platform |
| `--output`, `-o` | stdout | write the installer to a file, mode 0755 |

The installer names its own URL, in its first line and its usage, so the
command needs `--catalog`, or `--catalog-url` alone to render without
GitHub. With `--catalog`, it reads the catalog’s website as a publication
does, with `GITHUB_TOKEN` when it is set; a catalog without a plain https
website prints `note: …` on stderr, and the installer names its raw file
on GitHub. `--dist` and `--release` exclude each other. Flags take a value as `--flag value` or `--flag=value`.

## From a dist directory

After any GoReleaser run, a snapshot too, in the project’s checkout:

```bash
goreleaser release --snapshot --clean
npx --yes github:octomation/install-action#v0.3.0 render --dist dist \
  --catalog octolab/install -o install.sh
sh install.sh -h
```

The repository comes from the `origin` remote when `--repository` and
`GITHUB_REPOSITORY` are not set. A snapshot’s version is not its tag’s; the
command says so on stderr and renders it anyway:

```text
note: 0.6.2-SNAPSHOT-acd3933 is a snapshot of v0.6.1; the installer names files by the version of the release it installs
```

The installer of a snapshot installs published releases, by their own
version: the names it looks for are those the snapshot would have had as a
release.

## From a published release

A release made with `release.include_meta: true` carries both files:

```bash
GITHUB_TOKEN="$(gh auth token)" npx --yes github:octomation/install-action#v0.3.0 \
  render --release v0.6.1 --repository octomation/maintainer --catalog octolab/install
```

`GITHUB_TOKEN`, if set, reads the release: a private repository needs it,
and it raises the API’s rate limit. The release must be published, not a
draft.

## The script it prints

It is the script a publication writes, byte for byte, but for one line: the
action writes its version into `# generator:`, `octomation/install-action@v0.3.0`,
and the command writes `octomation/install-action`. [What the installer does](/installer/#the-header)
shows one.

## In a workflow

`command: render` writes the installer to a file on the runner, from the
`dist` input or from the release of `source-tag`, and publishes nothing:

```yaml
- name: Render the installer
  id: render
  uses: octomation/install-action@v0.3.0
  with:
    command: render
    dist: dist
    catalog-repository: octolab/install
- name: Install the release with it
  env:
    SCRIPT: ${{ steps.render.outputs.script-file }}
  run: sh "${SCRIPT}" -b "${RUNNER_TEMP}/bin"
```

The file is `install-<name>.sh` in `RUNNER_TEMP`. `catalog-repository` is
required: the installer’s URL comes from the catalog’s website, read with
`github-token`, and a catalog without one gives the same `::notice::` as a
publication. `repository` sets the project, the workflow’s repository by
default; `name`, `ids` and `github-token` work as for `publish`. It sets
the outputs `decision` (`render`), `name`, `script-path`, `script-url`,
`script-file` and `version`, and writes the step summary, under the heading
of `catalog-repository`. This repository’s `ci` runs it on
`tests/fixtures/maintainer`, installs octomation/maintainer v0.6.1 with the
result on Linux amd64 and arm64, both macOS architectures and Alpine, and
installs the latest maintainer release without a tag, against github.com,
printing the installer’s log when that fails. The last step couples `ci` to
maintainer’s next releases: one that renames its archives fails it until
`tests/fixtures/maintainer` is refreshed from that release.
`cd` runs all of `ci` on a version tag, as a reusable workflow, before it
releases the action.

## Exit codes

`0` printed, `1` refused (a release the installer can’t install, a release
without its metadata), `2` usage (an unknown flag, `--dist` with
`--release`, neither `--catalog` nor `--catalog-url`, a `--catalog-url`
that is not a plain https URL, a directory without GoReleaser output, a repository that
is not `OWNER/NAME`, an invalid name).

`-h`, `help` and `render -h` print the usage and exit 0; with no command at
all, the usage exits 2.
