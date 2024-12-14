---
title: Inputs and outputs
description: Every input and output of the action, the commands publish and render, the decisions, the step summary, the exit codes, the catalog's directory, names and gate, the commit a publication writes, the record and its schema, install-action check, the example catalog, and how the versions of writers and catalogs move together.
---

# Inputs and outputs

```yaml
- uses: octomation/install-action@v0.3.0
  with:
    token: ${{ steps.catalog.outputs.token }}
    catalog-repository: octolab/install
```

## Commands

| `command` | What it does |
|:--|:--|
| `publish`, the default | publishes the installer of the release of `source-tag` to the catalog |
| `render` | writes the installer to a file on the runner, and publishes nothing |

`render` reads the `dist` directory when it is set, else the configuration
and the release of `source-tag`, and takes `repository`, `name`, `ids`,
`config`, `since` and `github-token`. The installer names no address, so
`render` needs no catalog. [Render an installer](/render-command/#in-a-workflow)
has an example.

## Requirements

`publish` needs:

- a project that releases with GoReleaser v2 from a `version: 2`
  configuration the [release model](/model/) reads;
- a Linux or macOS runner, amd64 or arm64, that can download from
  github.com: the action reads the configuration and checks the record with
  `cue` v0.18.0, which has pinned builds there only, and downloads it when
  the runner has no `cue` of that version;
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
| `name` | repository name | the installer’s name, its directory `catalog/<name>/`: kebab-case, at most 64 characters |
| `dist` | | GoReleaser’s dist directory with `config.yaml`, `metadata.json` and `artifacts.json`, relative to the workspace; empty: read the configuration of the repository at the tag, and both files from the release |
| `config` | | without `dist`: the path of the GoReleaser configuration in the repository, when it is not `.goreleaser.yml`, `.goreleaser.yaml`, `goreleaser.yml` or `goreleaser.yaml` |
| `ids` | | comma-separated archive ids, when the release has two archives for one platform |
| `since` | | the oldest release the installer installs, `vX.Y.Z`: the project’s word that every release from it to `source-tag` has the layout of `source-tag`; empty: see [since](/publish/#since-how-far-back-an-installer-goes) |
| `source-tag` | `github.ref_name` | the release tag, `vX.Y.Z`, of a published release |
| `repository` | `github.repository` | render: the repository of the release |
| `catalog-repository` | | publish: the catalog, `owner/name`; required |
| `github-token` | `github.token` | a token that reads the release, the configuration and the repository |
| `dry-run` | `false` | publish: decide and log the installer, write nothing |

## Outputs

| Output | |
|:-------|:--|
| `decision` | `publish`, `unchanged`, `backport`, `skip` or `render` |
| `changed` | publish: whether this run wrote a catalog commit |
| `catalog-commit` | publish: the catalog commit that holds the installer; empty when none |
| `name` | the installer’s name in the catalog |
| `script-path` | `catalog/<name>/install.sh` |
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
  uses: octomation/install-action@v0.3.0
  with:
    token: ${{ steps.catalog.outputs.token }}
    catalog-repository: octolab/install
- name: Announce the installer
  if: steps.install.outputs.changed == 'true'
  env:
    COMMIT: ${{ steps.install.outputs.catalog-commit }}
    VERSION: ${{ steps.install.outputs.version }}
  run: echo "octolab/install@${COMMIT} installs ${VERSION}"
```

The action has no output of the installer’s address: the catalog decides
where it serves `catalog/<name>/install.sh`, and whether and how it shows the address.

## The step summary

Every run that succeeds writes one table under the heading of the catalog
repository, `octolab/install`:

| Installer | Release | Decision | Platforms |
|:--|:--|:--|:--|
| catalog/maintainer/install.sh | v0.6.1 | publish | darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 |

A dry run says `publish (dry run)`; a skip has no platforms, `—`.

## Exit codes

| Code | |
|:--|:--|
| 0 | done, or nothing to do |
| 1 | refused, or an API failure |
| 2 | a usage error: a missing or invalid input |

## The catalog

A catalog is a GitHub repository the caller names with
`catalog-repository`, in an organization. The action owns one directory of
it per name, `catalog/<name>/`, and holds exactly two files there:

```text
catalog/<name>/index.json   the record
catalog/<name>/install.sh   the installer
```

A publication writes both and deletes anything else in the directory, in
one commit. `catalog/` itself holds only the directories of names: the
check fails on a file directly under it, such as `catalog/README.md`. It reads and writes no other path of the catalog and no
property of it, and holds no constant of a particular catalog. Where the
catalog serves `install.sh`, which page shows the record, and how it
deploys are the catalog’s: [octolab/install](https://github.com/octolab/install)
serves it at `https://install.octolab.org/<name>`. The installer names no
address of its own.

A name is kebab-case, lowercase letters and digits in words joined by `-`,
at most 64 characters: `maintainer`, `go-tool`. It defaults to the
repository name, lowercased, with every run of other characters as one `-`:
`octopot/Sushi.App` is `sushi-app`. Which names a catalog can serve is the
catalog’s rule, applied when its owner admits a name; the action reserves
none.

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

The gate decides who owns a name. A record of another repository id in the
directory is replaced by the repository the gate admits; a renamed or moved
repository keeps its id, and with it its name. Set the `name` input when
the repository name is taken or doesn’t fit:

```yaml
with:
  token: ${{ steps.catalog.outputs.token }}
  catalog-repository: octolab/install
  name: tool
```

### Administering the registry

A variable and a commit cannot change together, and the variable has no
conditional write, so its owner follows these rules:

- One owner edits a registry at a time. The read-back at the end of each
  command shows that the pair is there after the write; it does not make
  two concurrent edits safe.
- Before admitting a name in a catalog with rules of its own, the owner
  checks the whole candidate value against the catalog, then writes it.
- A registry changes only while no publication of the names it changes is
  running and none can start: the owner sees that the project’s release
  workflows are idle and, for a project he does not run himself, takes the
  Releaser credentials from it first. The action reads the gate again on
  each retry, which narrows what a slip can do and does not replace the
  rule.
- To end a publisher, in this order: stop and drain its publications as
  above; a commit that takes its records over (`publisher: "manual"`, or
  the removal of `catalog/<name>/`); `install-action check` of `main` with
  the candidate value of the variable in the environment; then the removal
  of the name from the variable.
- To give a name to another repository: the same, with the new id in the
  candidate value; the new repository’s first publication replaces what is
  left.

If a publication slips between these steps, the catalog fails its check on
that record until the record is taken over too; the procedure prevents it,
nothing in the code can.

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
changes `catalog/<name>/` and nothing else. The catalog gets no tag: one
installer and one record per name, rewritten by each publication.

## The record

`catalog/<name>/index.json` is what the catalog knows about one installer:
the data a catalog needs to show a project well and correctly. The action
builds it from the release and the repository, checks it with
`cue vet -c -d '#Record'` against
[`schema/install.cue`](https://github.com/octomation/install-action/blob/main/schema/install.cue)
before anything is written, and writes it in the commit of the installer.
Every field is required, in this order:

| Key | |
|:--|:--|
| `schema` | `1` |
| `name` | the installer’s name: kebab-case, at most 64 characters |
| `project` | `title`, `emoji`, `about`, `url`: the project’s name for people, `null` when it is the installer’s name, then the repository’s description on GitHub, `<emoji> <text>`, and its homepage when it is an https URL with a host; each `null` when absent |
| `repository` | `<owner>/<repo>` of the release, as it was named then; the name is never `.` or `..` |
| `repository_id` | its GitHub id, which survives a rename or a transfer |
| `tag` | the release the installer was generated from, `vX.Y.Z` |
| `since` | the oldest release the installer is said to install, `vX.Y.Z`, never later than `tag` |
| `sha` | the released commit, 40 hex digits |
| `published_at` | when the release was published, in UTC to the second |
| `platforms` | the platforms of the release, `os/arch`, sorted |
| `binaries` | the commands the installer puts into the directory, sorted; never `.` or `..` |
| `checksum` | the algorithm the installer verifies every download with: `sha256` or `sha512` |
| `layout` | the sha256 of the release model with the version taken out, in canonical JSON: two releases of one layout are installed by one installer |
| `script` | `install.sh`, the file next to the record |
| `links` | `release`: the GitHub release |
| `publisher` | `octomation/install-action@vX.Y.Z`, or `manual` for a record written by hand |

The bytes are canonical: two-space JSON, every character past ASCII as
`\uXXXX`, a final newline. Two runs of one release write the same bytes.
`title` is one trimmed line of at most 64 characters; the action writes
`null`, so a title written by hand into a record of the action is `null`
again after the next publication, and only a `manual` record keeps one.
The emoji is at most 8 code points with no ASCII character, letter, digit
or space; `about` is one trimmed line with single spaces; `url` is an https
URL with a host, holding letters, digits and `._~:/?#@!$&()*+,;=%-` only:
no quotes, angle brackets, backslashes, spaces or controls, but `&`, `;`,
`$` and parentheses may be there, so a catalog escapes it in HTML and never
puts it unquoted on a shell line.

A catalog reads the record and serves `install.sh` as an opaque file: it
never parses the installer.

## The check

The action owns the contract; a catalog follows it. The npm package of the
action holds `bin/`, `schema/`, `scripts/` and `examples/`, so a catalog
pins the release it follows as a dev dependency:

```json
{
  "devDependencies": {
    "octomation-install-action": "github:octomation/install-action#v0.3.0"
  }
}
```

and runs the check the package ships before its deploy:

```sh
PUB_INSTALL='…' npx install-action check --gate required
```

```text
install-action check [--root DIR] [--gate required]
```

It checks every directory `catalog/<name>/` under the root (`.` by
default):

- the directory holds exactly `index.json` and `install.sh`;
- the record passes `schema/install.cue` with the pinned `cue`, is of its
  directory’s name, has `since` no later than `tag` and a `project.url`
  the URL parser reads;
- the installer agrees with its record: the name, the repository, the tag,
  `since`, the checksum algorithm, the platforms, the binaries, the layout
  and, unless `manual`, the publisher;
- with `PUB_INSTALL` in the environment, every record not written by hand
  is admitted for its `repository_id`; `--gate required` fails without the
  variable. An empty `PUB_INSTALL` is the same as none.

Each problem is one line on stderr, and the exit code is 1 when there is
one. A pass prints one line on stdout:

```text
3 record(s): each a whole pair, admitted by PUB_INSTALL
3 record(s): each a whole pair; their admission is not checked: PUB_INSTALL is not set, and --gate required makes that a failure
```

The second is a pass without the gate, as on a pull request from a fork or
on a maintainer’s machine: the line says what was left out. A deploy runs
with `--gate required`.
The check reads nothing else of the catalog and nothing of the network but
the pinned `cue`. `publish` runs the same functions on its directory as the
commit would leave it, so what the catalog’s check refuses, the action has
refused before its push. A catalog writes none of these rules itself; its
own rules, its pages and its paths, apply when its owner admits a name.

The package also ships an example catalog, `examples/catalog/`, written by
the action’s own tests from the fixture release and kept current by them,
with the `PUB_INSTALL.json` that admits it; `install-action check --root
examples/catalog --gate required` passes with it. A catalog tests its build
on it; it can’t make more examples by copying, since the check compares
each installer with its record. Its three names are the cases a catalog
meets:

- `hello`: archives for seven platforms, with the card of a repository
  that has a description and a homepage;
- `hello-raw`: uploaded binaries, another layout, from a repository with no
  description and no homepage, so every field of `project` is `null`;
- `hello-legacy`: a record the catalog took over by hand,
  `publisher: "manual"`, with a title, `Hello Legacy`, which passes without
  an entry in `PUB_INSTALL.json`.

## Versions

The version of the action is the version of the contract, for the
workflows that call it and the catalogs that pin its schema. Writers and
checkers of different versions meet in one catalog: a workflow file lives
in every old tag of a project and can run again years later, with the
version of the action it pinned. So a catalog’s check must take everything
a writer it still admits can write:

- a rule that a writer the catalog still admits can break is never added to
  an existing `schema` number: it comes with a new number, and the check of
  a version takes each record by its number. A new number reaches the
  catalog first and the writers after it: the catalog pins the version
  whose check takes both numbers and deploys with it, and only then a
  project moves to the version that writes the new one;
- a rule no writer can break, a key every version writes, may be required
  in place, after every record the catalog holds passes it;
- a catalog renders every value its pinned schema takes, of every number,
  without failing.

v0.3.0 is the first writer of `catalog/` under this contract, `schema: 1`.
v0.1.0 wrote `dist/<name>` only, which the check does not read; a catalog
treats it as a leftover it may replace. v0.2.0 cannot pass the gate any
more.
