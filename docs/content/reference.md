---
title: Inputs and outputs
description: Every input and output of the action, the commands publish and render, the decisions, the step summary, the exit codes, the catalog's layout, names, gate and records, and the commit and the tag a publication writes.
---

# Inputs and outputs

```yaml
- uses: octomation/install-action@v0.2.0
  with:
    token: ${{ steps.catalog.outputs.token }}
```

## Commands

| `command` | What it does |
|:--|:--|
| `publish`, the default | publishes the installer of the release of `source-tag` to the catalog |
| `render` | writes the installer to a file on the runner, and publishes nothing |

`render` reads the `dist` directory when it is set, else the release of
`source-tag`, and takes `repository`, `name`, `ids` and `github-token`; the
other inputs are for `publish`. [Render an installer](/render-command/#in-a-workflow)
has an example.

## Inputs

| Input | Default | |
|:------|:--------|:--|
| `command` | `publish` | `publish`, or `render` to write the installer to a file on the runner |
| `token` | | publish: a token with contents write access to the catalog; it also reads the variables that admit publishers to it |
| `name` | repository name | the installer’s name and URL, `install.octolab.org/<name>`: kebab-case, unique in the catalog |
| `dist` | | GoReleaser’s dist directory with `metadata.json` and `artifacts.json`, relative to the workspace; empty: download both from the release |
| `ids` | | comma-separated archive ids, when the release has two archives for one platform |
| `source-tag` | `github.ref_name` | the release tag, `vX.Y.Z`, of a published release |
| `repository` | `github.repository` | render: the repository of the release |
| `catalog-repository` | `octolab/install` | publish: the catalog to publish to |
| `github-token` | `github.token` | a token that reads the release |
| `dry-run` | `false` | publish: decide and log the installer, write nothing |

## Outputs

| Output | |
|:-------|:--|
| `decision` | `publish`, `unchanged`, `backport`, `skip` or `render` |
| `changed` | publish: whether this run wrote a catalog commit |
| `catalog-commit` | publish: the catalog commit that holds the installer; empty when none |
| `catalog-tag` | publish: `<name>--vX.Y.Z`, the tag of the version’s first publication in the catalog; empty when none |
| `name` | the installer’s name in the catalog |
| `script-path` | `dist/<name>` |
| `script-url` | `https://install.octolab.org/<name>` |
| `script-file` | render: the installer written on the runner, `$RUNNER_TEMP/install-<name>.sh` |
| `version` | the release tag the installer was generated from |

The decisions:

| `decision` | Meaning | `changed` | `catalog-commit` | `catalog-tag` |
|:--|:--|:--|:--|:--|
| `publish` | wrote the installer or the record; in a dry run, would have | `true`, `false` in a dry run | the new commit; empty in a dry run | the tag; empty in a dry run |
| `unchanged` | the catalog holds this very installer and record, or the installer of this release by a newer action version | `false` | the head of `main` that holds it | the tag; empty in a dry run that would create it |
| `backport` | the catalog installs a newer release: nothing to do | `false` | empty | empty |
| `skip` | a prerelease, by its tag or on GitHub | `false` | empty | empty |
| `render` | `command: render` wrote the installer to `script-file` | | | |

A failure sets no outputs: the step fails, and an `::error::` annotation
names the reason. [Troubleshooting](/troubleshooting/) lists them.

Use the outputs in a later step:

```yaml
- name: Publish the installer to install.octolab.org
  id: install
  uses: octomation/install-action@v0.2.0
  with:
    token: ${{ steps.catalog.outputs.token }}
- name: Announce the installer
  if: steps.install.outputs.changed == 'true'
  env:
    URL: ${{ steps.install.outputs.script-url }}
    VERSION: ${{ steps.install.outputs.version }}
  run: echo "curl -sSf ${URL} | sh installs ${VERSION}"
```

## The step summary

Every run that succeeds writes one table under the heading
`install.octolab.org`:

| Installer | Release | Decision | Platforms |
|:--|:--|:--|:--|
| https://install.octolab.org/maintainer | v0.6.1 | publish | darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 |

A dry run says `publish (dry run)`; a skip has no platforms, `—`.

## Exit codes

| Code | |
|:--|:--|
| 0 | done, or nothing to do |
| 1 | refused, or an API failure |
| 2 | a usage error: a missing or invalid input |

## The catalog

[octolab/install](https://github.com/octolab/install) serves its `dist/`
directory at `install.octolab.org`: `dist/<name>` is
`https://install.octolab.org/<name>`. Per project, the action writes
`dist/<name>`, the record `catalog/<name>/` and a tag `<name>--vX.Y.Z` per
version, and nothing else; the catalog’s own workflow deploys `dist/` to
GitHub Pages and builds its page from the scripts, the records and the
tags.

A name is kebab-case, lowercase letters and digits in words joined by `-`,
at most 64 characters: `maintainer`, `go-tool`. It defaults to the
repository name, lowercased, with every run of other characters as one `-`:
`octopot/Sushi.App` is `sushi-app`. These names are reserved and refused:

```text
index  vendor  lookup  404  icons
```

They are the paths octolab/install has itself, its own files under `dist/`
and the paths of its site (`RESERVED` in its `docs/catalog.mjs`, those a
kebab-case name can spell): a script there would stop the catalog’s
deployment.

The catalog admits a name for one repository: an organization variable of
octolab shared with octolab/install, `PUB_<NAME>`, holds
`<name>=<owner>/<repo>`. `<NAME>` is the name in capitals with every run of
other characters as `_`: `go-tool` is `PUB_GO_TOOL`. Only the value
decides, without regard to case; a repository the catalog doesn’t admit
under the name fails before anything is written.

Once published, a name belongs to its repository, by the `# source:` line
of the installer: a release of another repository under the same name fails.
Set the `name` input when the repository name is taken or doesn’t fit:

```yaml
with:
  token: ${{ steps.catalog.outputs.token }}
  name: tool
```

## The commit

A publication is one commit on the catalog’s `main`, made with GraphQL
`createCommitOnBranch`, so GitHub signs it as the token’s App:

```text
chore(<name>): install <tag>

Platforms: <os/arch> …
Source: <owner>/<repo>@<commit>
Publisher: octomation/install-action@v<version>
```

`<commit>` is the released commit from `metadata.json`, or the commit of the
tag on GitHub; `<version>` is the action’s own, from its `package.json`. It
changes `dist/<name>` and the files of `catalog/<name>/`, and nothing else.
Once GitHub reports it verified, the action tags it `<name>--vX.Y.Z`, a
lightweight tag that stays on the version’s first publication.

## The record

`catalog/<name>/index.json` is written from the tool’s `.github/card.json`
at the release tag, in the canonical form all OctoLab hubs share: these
keys in this order, the keys of `hub` sorted, two-space JSON, everything
beyond ASCII as `\uXXXX`, a final newline.

| Key | From the card | |
|:--|:--|:--|
| `schema` | | `1` |
| `name` | | the installer’s name |
| `repository` | | `<owner>/<repo>` of the release |
| `title`, `tagline`, `summary` | required | at most 60, 80 and 400 characters |
| `emoji`, `site`, `changelog` | optional, else `null` | `site` an https URL, `changelog` one with `{version}` |
| `kind` | required | `service`, `tool`, `library` or `template` |
| `status` | required | `active`, `experimental`, `template`, `legacy`, `fork`, `archived` or `personal` |
| `icon`, `og` | `icon`, `og`: paths in the repository | `"icon.svg"`, `"og.png"` when the file passed its check, else `null` |
| `hub` | `hubs.install` | `check` (one line, a command that prints the version), `notice` (a text), `upstream` (`owner/name`) |
| `publisher` | | `octomation/install-action@vX.Y.Z` |

The card is checked whole, the sections of the other hubs in `hubs`
included: a field the schema doesn’t know, a field of another hub in
`hubs.install` or a value of the wrong kind anywhere makes it invalid, and
the installer goes without a record, with a warning that lists every
problem.

## The installer’s contract with the catalog

octolab/install reads the installers it serves to build its page
(`parseInstallAction` in its `docs/catalog.mjs`): what each script installs,
from which release, for which platforms. These lines of the installer are a
contract with it, and `tests/installer.test.mjs` checks them on every
change:

| Line | |
|:--|:--|
| `# source: <owner>/<repo>` | the repository of the releases |
| `# version: <tag>` | the release it was generated from |
| `# generator: octomation/install-action@<version>` | what wrote it, the version optional |
| `OWNER='<owner>'`, `REPO='<repo>'` | the repository, quoted with `'` |
| `CHECKSUM_ALGORITHM='<algorithm>'` | `sha256` or `sha512` |
| `CHECKSUM="<checksums file>"` | the checksums file, templated |
| `verify "${tmpdir}/${FILE}" …` | the proof that the script verifies the archive |
| the arms of `platform()` | one `os/arch)` arm per platform, with its `FILE=` and `BINARIES=` |

A change to one of them breaks the catalog’s build unless its parser
learns it first.
