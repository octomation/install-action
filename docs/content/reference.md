---
title: Inputs and outputs
description: Every input and output of the action, the commands publish and render, the decisions, the step summary, the exit codes, the catalog's layout, URL, names and gate, the commit a publication writes, the record and its schema, and how a catalog pins the schema.
---

# Inputs and outputs

```yaml
- uses: octomation/install-action@v0.2.0
  with:
    token: ${{ steps.catalog.outputs.token }}
    catalog-repository: octolab/install
```

## Commands

| `command` | What it does |
|:--|:--|
| `publish`, the default | publishes the installer of the release of `source-tag` to the catalog |
| `render` | writes the installer to a file on the runner, and publishes nothing |

`render` reads the `dist` directory when it is set, else the release of
`source-tag`, and takes `repository`, `name`, `ids`, `catalog-repository`
and `github-token`; it needs `catalog-repository`, because the installer
names its own URL, which it reads from the catalog’s website with
`github-token`. The other inputs are for `publish`. [Render an installer](/render-command/#in-a-workflow)
has an example.

## Requirements

`publish` needs:

- a Linux or macOS runner, amd64 or arm64, that can download from
  github.com: the action checks the record with `cue` v0.18.0, which has
  pinned builds there only, and downloads it when the runner has no `cue`
  of that version;
- a catalog repository that belongs to an organization: the gate is an
  organization variable, `PUB_INSTALL`;
- a catalog token of a GitHub App installed on the catalog, with
  **Contents: read and write** and **Variables: read**, minted without
  `permission-*` inputs.

## Inputs

| Input | Default | |
|:------|:--------|:--|
| `command` | `publish` | `publish`, or `render` to write the installer to a file on the runner |
| `token` | | publish: a token with contents write access to the catalog; it also reads `PUB_INSTALL`, the variable that admits names to it (Variables: read) |
| `name` | repository name | the installer’s name, `dist/<name>`, and the last part of its URL: kebab-case, unique in the catalog |
| `dist` | | GoReleaser’s dist directory with `metadata.json` and `artifacts.json`, relative to the workspace; empty: download both from the release |
| `ids` | | comma-separated archive ids, when the release has two archives for one platform |
| `source-tag` | `github.ref_name` | the release tag, `vX.Y.Z`, of a published release |
| `repository` | `github.repository` | render: the repository of the release |
| `catalog-repository` | | the catalog, `owner/name`: required to publish, and to render the installer’s URL, which comes from the catalog’s website |
| `github-token` | `github.token` | a token that reads the release and the repository |
| `dry-run` | `false` | publish: decide and log the installer, write nothing |

## Outputs

| Output | |
|:-------|:--|
| `decision` | `publish`, `unchanged`, `backport`, `skip` or `render` |
| `changed` | publish: whether this run wrote a catalog commit |
| `catalog-commit` | publish: the catalog commit that holds the installer; empty when none |
| `name` | the installer’s name in the catalog |
| `script-path` | `dist/<name>` |
| `script-url` | the installer’s URL: `<website of the catalog><name>`, else `https://raw.githubusercontent.com/<catalog>/main/dist/<name>`; empty when the release is skipped |
| `script-file` | render: the installer written on the runner, `$RUNNER_TEMP/install-<name>.sh` |
| `version` | the release tag the installer was generated from |

The decisions:

| `decision` | Meaning | `changed` | `catalog-commit` |
|:--|:--|:--|:--|
| `publish` | wrote the installer or the record; in a dry run, would have | `true`, `false` in a dry run | the new commit; empty in a dry run |
| `unchanged` | the catalog holds this very installer and record, or the installer of this release by a newer action version | `false` | the head of `main` that holds it |
| `backport` | the catalog installs a newer release: nothing to do | `false` | empty |
| `skip` | a prerelease, by its tag or on GitHub | `false` | empty |
| `render` | `command: render` wrote the installer to `script-file` | | |

A failure sets no outputs: the step fails, and an `::error::` annotation
names the reason. [Troubleshooting](/troubleshooting/) lists them.

Use the outputs in a later step:

```yaml
- name: Publish the installer to install.octolab.org
  id: install
  uses: octomation/install-action@v0.2.0
  with:
    token: ${{ steps.catalog.outputs.token }}
    catalog-repository: octolab/install
- name: Announce the installer
  if: steps.install.outputs.changed == 'true'
  env:
    URL: ${{ steps.install.outputs.script-url }}
    VERSION: ${{ steps.install.outputs.version }}
  run: echo "curl -sSf ${URL} | sh installs ${VERSION}"
```

## The step summary

Every run that succeeds writes one table under the heading of the catalog
repository, `octolab/install`:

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

A catalog is a GitHub repository the caller names with `catalog-repository`.
Per installer, the action writes `dist/<name>` and its record
`catalog/<name>/index.json` on `main`, and nothing else; the catalog’s own
workflow deploys `dist/` to its site and builds its page from the scripts
and the records. [octolab/install](https://github.com/octolab/install)
serves its `dist/` at `install.octolab.org`, so `dist/<name>` is
`https://install.octolab.org/<name>`.

The installer names its own URL, in its header and its usage. The catalog
owns that address: it is the website of the catalog repository on GitHub
(Settings → About → Website), read with the catalog token at every
publication. When the website is a plain https URL, letters, digits and
`._~:/%+-` only, the URL is `<website><name>`, with a final `/` added to
the website; when it is empty, or anything else, the URL is the raw file
on GitHub, `https://raw.githubusercontent.com/<catalog>/main/dist/<name>`,
with a notice or a warning. When the catalog moves its site, the next
publication of each installer follows it; a rerun of the same release
publishes again, since the bytes differ. A workflow that still passes the
`catalog-url` input of earlier drafts gets GitHub’s “Unexpected input”
warning, and nothing else.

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

### The gate

The catalog admits a name for one repository: the organization variable
`PUB_INSTALL` of the catalog’s owner, shared with the catalog repository
alone (`visibility: selected`), is a JSON object of installer name to GitHub
repository id:

```json
{"maintainer": 325270885}
```

The catalog token reads it with
`GET repos/<catalog>/actions/organization-variables`, which needs the App’s
Variables: read, so the token is minted without `permission-*` inputs. A
name is admitted when it maps to the id of the repository that runs the
release; the id comes from `GET repos/<owner>/<repo>` and must be the
workflow’s `GITHUB_REPOSITORY_ID`. Everything else refuses before anything
is written: a name the variable lacks, a name of another id, no variable,
a value that is not such an object, a token that can’t read it, an API that
doesn’t answer. [Troubleshooting](/troubleshooting/#the-gate) quotes each
message.

Once published, a name belongs to its repository, by the `# source:` line
of the installer and the record’s `repository_id`: a release of another
repository under the same name fails. A renamed or moved repository keeps
it: its record holds the same id, or GitHub serves the installer’s old
`# source:` as the same repository. Set the `name` input when the repository name is taken or doesn’t
fit:

```yaml
with:
  token: ${{ steps.catalog.outputs.token }}
  catalog-repository: octolab/install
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
changes `dist/<name>` and `catalog/<name>/index.json`, and nothing else. The
catalog gets no tag: one installer and one record per name, rewritten by
each publication.

## The record

`catalog/<name>/index.json` is what the catalog knows about one installer.
The action builds it from the release and the repository, checks it with
`cue vet -c -d '#Record'` against
[`schema/install.cue`](https://github.com/octomation/install-action/blob/main/schema/install.cue)
before anything is written, and writes it in the commit of the installer.
Every field is required, in this order:

| Key | |
|:--|:--|
| `schema` | `1` |
| `name` | the installer’s name: kebab-case, at most 64 characters, none of the reserved names |
| `project` | `emoji`, `about`, `url`: the repository’s description on GitHub, `<emoji> <text>`, and its homepage when it is a plain https URL; each `null` when absent |
| `repository` | `<owner>/<repo>` of the release, as it was named then; the name is never `.` or `..` |
| `repository_id` | its GitHub id, which survives a rename or a transfer |
| `tag` | the release the installer was generated from, `vX.Y.Z` |
| `sha` | the released commit, 40 hex digits |
| `published_at` | when the release was published, in UTC to the second |
| `platforms` | the platforms of the release, `os/arch`, sorted |
| `binaries` | the commands the installer puts into the directory, sorted; never `.` or `..` |
| `script` | `dist/<name>` |
| `links` | `release`: the GitHub release |
| `publisher` | `octomation/install-action@vX.Y.Z`, or `manual` for a record written by hand |

The bytes are canonical: two-space JSON, every character past ASCII as
`\uXXXX`, a final newline. Two runs of one release write the same bytes.
The emoji is at most 8 code points with no ASCII character, letter, digit
or space; `about` is one trimmed line with single spaces; `url` holds
letters, digits and `._~:/?#@!$&()*+,;=%-` only: no quotes, angle
brackets, backslashes, spaces or controls, but `&`, `;`, `$` and
parentheses may be there, so a catalog escapes it in HTML and never puts it
unquoted on a shell line.

### The schema in a catalog

The action owns the contract; the catalog follows it. The npm package of
the action holds `bin/`, `schema/` and `scripts/`, so a catalog pins the
release it follows as a dev dependency:

```json
{
  "devDependencies": {
    "octomation-install-action": "github:octomation/install-action#v0.2.0"
  }
}
```

and checks its records with the same schema at build time:

```sh
cue vet -c -d '#Record' node_modules/octomation-install-action/schema/install.cue catalog/*/index.json
```

What CUE can’t see, the catalog checks across its files: the directory is
the record’s name, the installer `dist/<name>` exists, one
`repository_id` holds a name, and `PUB_INSTALL` admits every record whose
publisher is not `manual`.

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
