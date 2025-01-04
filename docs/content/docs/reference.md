---
title: Inputs and outputs
description: Every input and output of the action, the commands check, link, publish, render and vet, the decisions, the step summary, the exit codes, the catalog's directories, names and gate, the commit a publication writes, the showcase and its hugs.json, the record and its schema, the neighbors, the version files of the history, the link, install-action check, the example catalog, and how the versions of writers and catalogs move together.
---

# Inputs and outputs

```yaml
- uses: octomation/install-action@v0.6.0
  with:
    token: ${{ steps.catalog.outputs.token }}
    catalog-repository: example/install
```

## Commands

| `command` | What it does |
|:--|:--|
| `check` | pure, zero-network, before the tag, on the working copy: reads repository metadata from `event-file` or `repository-file`, parses `.goreleaser.yml` in pure JS without `cue`, prints the record the catalog would get without the release fields, the axes and its warnings; refuses what would be wrong at the release |
| `vet` | validates the records under `path` without publishing |
| `publish`, the default | publishes the installer of the release of the tag, its record, the project's icon and the file of the version to the catalog; an older tag only lists its version in the history |
| `link` | prints the link the other hubs put into their records about this installer, one `#InstallRef`, and writes it to `link-file`; no link for a private repository or a tag the catalog does not install |
| `render` | writes the installer to a file on the runner, and publishes nothing |

There is no `describe`: the catalog does not follow the repositories, and
publishing the record’s tag again rewrites the record. `check` and
`publish` follow the common rules of the hubs: a value the project
declares wrongly (two `kind--` topics, an invalid value of an axis, an
`icon.svg` that does not pass) is a refusal of `check` and a `null` with a
warning in `publish`. Both commands refuse an invalid series or guide
declaration. A missing `kind--` topic or a README paragraph over 400
characters is a warning in both commands. [The hubs](/hubs/) has the details, the skill that connects a
project and the move to v0.3.4.

`render` reads the `dist` directory when it is set, else the configuration
and the release of the tag, and takes `repository`, `name`, `ids`,
`config`, `since` and `github-token`. The installer names no address, so
`render` needs no catalog. [Render an installer](/render-command/#in-a-workflow)
has an example.

## Requirements

`publish` needs:

- a project that releases with GoReleaser v2 from a `version: 2`
  configuration the [release model](/model/) reads, whose published release
  holds every archive of the model and the checksums file that lists them;
- a Linux or macOS runner, amd64 or arm64, that can download from
  github.com: the action reads the configuration and checks the record with
  `cue` v0.18.0, which has pinned builds there only, and downloads it when
  the runner has no `cue` of that version;
- a catalog repository that belongs to an organization, a showcase of the
  Hugs contract: `hugs.json` at its root names the type `install` and the
  contract it accepts, 1 or later (see [The showcase](#the-showcase)); the
  gate is an organization variable, `PUB_INSTALL`;
- a catalog token of a GitHub App installed on the catalog, with
  **Contents: read and write** and **Variables: read**, minted without
  `permission-*` inputs.

## Inputs

| Input | Default | |
|:------|:--------|:--|
| `command` | `publish` | `check`, `publish`, `link`, or `render` to write the installer to a file on the runner. Use `vet` to check a showcase checkout |
| `event-file` | | `check` only: path to a GitHub Actions event JSON payload containing `.repository` (such as `${{ github.event_path }}`); mutually exclusive with `repository-file`, one required on `check`, no implicit fallback to `GITHUB_EVENT_PATH` |
| `repository-file` | | `check` only: path to a local GitHub repository JSON object; mutually exclusive with `event-file`, one required on `check` |
| `path` | `.` | `vet` only. The root of the showcase to check. The check reads local records and writes nothing |
| `token` | | publish only: a token with contents write access to the catalog; it also reads `PUB_INSTALL`, the variable that admits publishers to it by their repository id (Variables: read). Rejected on `check` |
| `name` | repository name | the installer’s name, its directory `catalog/<name>/`: kebab-case, at most 64 characters |
| `config` | | the path of the GoReleaser configuration in the repository, when it is not `.goreleaser.yml`, `.goreleaser.yaml`, `goreleaser.yml` or `goreleaser.yaml` |
| `ids` | | comma-separated archive ids, when the release has two archives for one platform |
| `since` | | the oldest release the installer installs, `vX.Y.Z`: the project’s word that every release from it to the tag has the layout of the tag; empty: see [since](/publish/#since-how-far-back-an-installer-goes); `link` gives no `since` without it |
| `version-command` | | the command that prints the installed version: one of the binaries and plain arguments, `maintainer version`; `check` validates its syntax against the binaries of `.goreleaser.yml` without executing any binary (use `install-action verify-dist` locally on a snapshot `dist`); `publish` checks its form only and writes it as given |
| `notice` | | one line the catalog shows by the install command, at most 200 characters |
| `tag` | | publish, link and render: the released tag, `vX.Y.Z`, of a published release; empty: the latest stable release of the repository (published, neither a draft nor a prerelease), read through the API |
| `links` | | publish: the links of the link steps of the release, a JSON array of `#Neighbor`, the output `links` of the job `links` of `cd.hub.yml` (`jq -s '.' .hub-links/*.json`); the record keeps them as `neighbors` by the rule of [the hubs](/hubs/#links-and-neighbors); empty: `neighbors: []` |
| `link-file` | | link: the file the link is written to, `.hub-links/<channel>.json`, such as `.hub-links/install.json`; no link, no file |
| `dist` | | render only: a dist directory to render from. `check` refuses it (use `install-action verify-dist` locally on a snapshot `dist`); `publish` refuses it since v0.3.1 |
| `repository` | `github.repository` | render: the repository of the release. Rejected on `check` |
| `catalog-repository` | | publish and link: the catalog, `owner/name`; required. link names it as the `showcase` of its ref; publish reads its `hugs.json` first and claims the name in its `ownership.yml`. Rejected on `check` |
| `github-token` | `github.token` | a token that reads the release, the configuration and the repository; ignored on `check` |
| `dry-run` | `false` | publish: decide and log the installer, write nothing |

## Outputs

| Output | |
|:-------|:--|
| `decision` | check: `pass` or `refuse`; link: `link` or `none`; publish: `publish`, `unchanged`, `history` or `skip`; render: `render` |
| `changed` | whether this run wrote a catalog commit; `false` for every command but publish |
| `catalog-commit` | publish: the catalog commit this run wrote; empty when it wrote none |
| `link` | link: the `#InstallRef` as one line of JSON; empty when there is none |
| `name` | the installer’s name in the catalog |
| `script-path` | `catalog/<name>/install.sh` |
| `script-file` | render: the installer written on the runner, `$RUNNER_TEMP/install-<name>.sh` |
| `version` | the release tag the installer was generated from |

The decisions:

| `decision` | Meaning | `changed` | `catalog-commit` |
|:--|:--|:--|:--|
| `publish` | wrote the installer, the record or the version file; in a dry run, would have | `true`, `false` in a dry run | the new commit; empty in a dry run |
| `unchanged` | the catalog holds this very installer, record and version file, or the installer of this release by a newer action version | `false` | empty |
| `history` | the catalog installs a newer release: this older one is listed in `history/<name>/`, or was already | `true` when it wrote the version file, else `false` | the new commit; empty when it wrote none and in a dry run |
| `skip` | a prerelease, by its tag or on GitHub, or a draft | `false` | empty |
| `link` | `command: link` printed the link | `false` | |
| `none` | `command: link` gave no link and said why | `false` | |
| `render` | `command: render` wrote the installer to `script-file` | `false` | |
| `pass` | `command: check` passed | `false` | |
| `refuse` | `command: check` refused: the step fails | `false` | |

A failure sets no outputs, but for `refuse` of `check`: the step fails, and
an `::error::` annotation names the reason. [Troubleshooting](/troubleshooting/) lists them.

Use the outputs in a later step:

```yaml
- name: Publish the installer
  id: install
  uses: octomation/install-action@v0.6.0
  with:
    token: ${{ steps.catalog.outputs.token }}
    catalog-repository: example/install
- name: Announce the installer
  if: steps.install.outputs.changed == 'true'
  env:
    COMMIT: ${{ steps.install.outputs.catalog-commit }}
    VERSION: ${{ steps.install.outputs.version }}
  run: echo "example/install@${COMMIT} installs ${VERSION}"
```

The action has no output of the installer’s address: the catalog decides
where it serves `catalog/<name>/install.sh`, and whether and how it shows the address.

## The step summary

Every run that succeeds writes one table under the heading of the catalog
repository, `example/install`:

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
`catalog-repository`, in an organization. The action owns two directories
of it per name, `catalog/<name>/` and `history/<name>/`:

```text
hugs.json                              the showcase: its contract, type and site (the catalog's)
ownership.yml                          the installer names, one line per name: the repository it belongs to
catalog/<name>/index.json              the record
catalog/<name>/install.sh              the current installer
catalog/<name>/icon.svg                the project's icon, when the record names it
history/<name>/<tag>.json              the file of a version
history/<name>/install.<layout>.sh     the installer of an earlier layout, while a version uses it
```

A publication writes them and deletes anything else in the two
directories, in one commit, with the line of the name in `ownership.yml`
when it claims the name; `hugs.json` it only reads. `catalog/` and `history/` are reserved names of
the catalog, and hold only the directories of names: the check fails on a
file directly under them, such as `catalog/README.md`. It reads and writes no other path of the catalog and no
property of it, and holds no constant of a particular catalog. Where the
catalog serves `install.sh`, which page shows the record, the commands it
shows, and how it deploys are the catalog’s, from its own `hugs.json`. The
installer, the record and the version file name no address.

### The showcase

`publish` reads `hugs.json` at the head of the catalog's `main` before
anything else of the catalog, `#Showcase` of the schema package:

```json
{
  "schema": 1,
  "type": "install",
  "site": "https://install.example.org"
}
```

It refuses a catalog without `hugs.json`, one whose `hugs.json` is not a
JSON object, of a `type` other than `install`, or whose `schema` is not a
contract number or is lower than the contract this action writes, 1;
[Troubleshooting](/troubleshooting/#the-showcase) quotes each message. A
higher number passes: the showcase reads what earlier writers wrote. The
`site` is the catalog's: the action writes it nowhere.

A name is kebab-case, lowercase letters and digits in words joined by `-`,
at most 64 characters: `maintainer`, `go-tool`. It defaults to the
repository name, lowercased, with every run of other characters as one `-`:
`octopot/Sushi.App` is `sushi-app`. Which names a catalog can serve is the
catalog’s rule; the action reserves none. A name belongs to one
repository: the one whose record, and history, the catalog holds under it
(see [The owner of a name](#the-owner-of-a-name)).

### The gate

The catalog admits publishers, not names: the organization variable
`PUB_INSTALL` of the catalog’s owner, shared with the catalog repository
alone (`visibility: selected`), is a JSON object of GitHub repository id to
`owner/repo`:

```json
{"325270885": "octomation/maintainer"}
```

The catalog token reads it with
`GET repos/<catalog>/actions/organization-variables`, which needs the App’s
Variables: read, so the token is minted without `permission-*` inputs. The
repository that runs the release is admitted when its id is a key of the
object; the id comes from `GET repos/<owner>/<repo>` and must be the
workflow’s `GITHUB_REPOSITORY_ID`. That is the whole check. One key admits
every installer of the repository. The value names the repository for the
reader and decides nothing: repositories are renamed and moved, the id
stays. A value that is not the caller’s current `owner/repo` is a notice
with the command that updates it, never a refusal.

The gate fails closed. Everything else refuses before anything is written:
an id the variable lacks, no variable, a value that is not such an object, a
key that is not a repository id (a decimal integer, as a string), a value
that is not an `owner/repo` string, a token that can’t read it, an API that
doesn’t answer. A gate of the form before v0.4.0, installer name to
repository id, is refused with the form it must have. The messages are fixed
and never show a key or a value of the variable.
[Troubleshooting](/troubleshooting/#the-gate) quotes each message.

### The owner of a name

An installer name belongs to one repository, the one its line of
`ownership.yml` at the root of the catalog gives:

```yaml
maintainer: {"325270885": "octomation/maintainer"}
```

One line per name, sorted bytewise by name, each name once, nothing else:
no comments, blank lines or indentation; LF line ends and a final newline;
an empty file holds no names. The id decides, the label is for the reader.
The first publication of a name claims it, its line in the same commit as
the record; a maintainer reserves a name by adding its line by hand; only
removing the line frees a name. `install-action check` holds the catalog
to it: the file is there and parses, every name with records has a line,
and the record and every file of the history carry the `repository_id` of
the line; a line without records is a reservation. Publish refuses a name
held by another repository id, and a record or a file of the history of
another id: it never replaces another repository’s record or history
([ownership.yml](/publish/#ownershipyml) has every case). The gate never
reads the file. A renamed or moved repository keeps its id, and with it its
name; publish writes the new `owner/repo` into its line. Set the `name`
input when the repository name is taken or doesn’t fit:

```yaml
with:
  token: ${{ steps.catalog.outputs.token }}
  catalog-repository: example/install
  name: tool
```

### Administering the gate

A variable and a commit cannot change together, and the variable has no
conditional write, so its owner follows these rules:

- One owner edits the gate at a time. The read-back at the end of each
  command shows that the id is there after the write; it does not make two
  concurrent edits safe.
- Admitting a repository admits every installer it publishes, under any
  name that `ownership.yml` of the catalog does not give to another
  repository.
- To end a publisher: remove the key of its repository. That stops every
  installer of the repository, not one name; its records stay until the
  owner removes them. `revoke.mjs` of the skill takes names out of the
  catalog and leaves the gate as it is: it prints the command that removes
  the key, for the owner to decide. It leaves `ownership.yml` too: a revoke
  does not free a name.
- To give a name to another repository: take the record and the history of
  the name out of the catalog first (`revoke.mjs`), then move its line in
  `ownership.yml` to the new repository, or remove it to free the name,
  a maintainer’s commit; then the new repository, admitted, publishes
  under it.
- To move the gate from the form before v0.4.0: write one key per
  repository, its id, with its `owner/repo` as the value; the names leave
  the variable.

## The commit

A publication is one commit on the catalog’s `main`, made with GraphQL
`createCommitOnBranch`, so GitHub signs it as the token’s App:

```text
chore(<name>): install <tag>

Platforms: <os/arch> …
Source: <owner>/<repo>@<commit>
Publisher: octomation/install-action@v<version>
```

`<commit>` is the commit the tag points to on GitHub, the record’s `sha`;
`<version>` is the action’s own, from its `package.json`. It changes
`catalog/<name>/` and `history/<name>/`, and `ownership.yml` when it claims
the name or writes its label again, and nothing else. A publication of
a tag older than the record’s is `chore(<name>): list <tag>` and changes
`history/<name>/` alone. The catalog gets no tag: one installer and one
record per name, rewritten by each publication of a newer release, and a
small file per version in the history.

## The record

`catalog/<name>/index.json`, the card, is what the catalog knows about one
installer: `#InstallRecord` of the Hugs contract 1, the schema package
copied unchanged into
[`dist/schema/hugs/`](https://github.com/octomation/install-action/tree/main/dist/schema/hugs).
The common core every hub writes with the same names and meaning comes
first, then the fields of this channel. The action checks the record with
`cue vet -c -d '#InstallRecord'` against the files of the package before
anything is written. The card omits `project.series` and `project.guides` when
absent. Other unknown values are `null` where the contract allows it. No key holds an address of the catalog or a command: the
catalog makes those from its `hugs.json`.

| Key | |
|:--|:--|
| `schema` | `1`, the contract |
| `type` | `install` |
| `profile` | `published`: written by `publish` |
| `repository_id` | the GitHub id of the repository, which survives a rename or a transfer |
| `repository` | `<owner>/<repo>`, the name at the publication; a rename reaches the record with the next publication |
| `tag` | the release the installer was generated from, `vX.Y.Z` |
| `sha` | the commit the tag points to |
| `published_at` | when the release was published, in UTC to the second |
| `slogan` | the release title `<tag> — Slogan.` less the tag and the period, at most 48 characters, or `null` |
| `links` | `release`: the GitHub release |
| `written_by` | `octomation/install-action@vX.Y.Z`, the version that wrote the record and the installer |
| `project` | `name` (the installer's name, its directory), `title` and `description` (the heading of `README.md` at the tag and the paragraph under it), `emoji` and `about` (the repository description), `url` (its https homepage), `kind`, `theme`, `family`, `status` (the topics `kind--…`, `theme--…`, `family--…`, `status--…`), `archived`, `fork`, `upstream`, `license` (the SPDX id) |
| `project.series` | the optional `series--<slug>` topic within the project’s family |
| `project.guides` | one or both of `human` and `agent`, [relative to the website](/hubs/#series-and-guides) |
| `neighbors` | the links of the other channels of the release, the input `links`; `[]` when there is none |
| `icon` | `icon.svg` when `docs/public/icon.svg` at the tag passes, copied next to the record; else `null` |
| `since` | the oldest release the installer is said to install, never later than `tag` |
| `platforms` | the platforms of the release, `os/arch`, sorted |
| `binaries` | the commands the installer puts into the directory, sorted |
| `checksum` | `sha256` or `sha512`: what the installer verifies every download with |
| `layout` | the sha256 of the release model with the version taken out: two releases of one layout are installed by one installer |
| `script` | `install.sh`, the file next to the record |
| `version_command` | the input `version-command`, or `null` |
| `notice` | the input `notice`, or `null` |

The bytes are canonical: two-space JSON, every character past ASCII as
`\uXXXX`, a final newline. How each value of the core is read from the
repository, the release and the files at the tag is the common
specification of the hubs; [The hubs](/hubs/) lists what a project
prepares for each.

A card of the previous contract, as v0.3.3 and earlier wrote it (with
`publisher`, `link`, or `schema: 2`), is refused by the check: `data of the
previous contract: publish it again with an action of the new contract
(install-action v0.3.4 or later), once the showcase has moved to it`.
Nothing rewrites it in place: publishing the record's tag, or a newer one,
writes the card of this contract over it, while `publish` of an older tag
is refused with the same fix until the card is of this contract. The record
of v0.1.0 to v0.3.0, with `name` at the top and a `project` of four keys, is
refused too, to be published again or removed.

A catalog reads the record and serves `install.sh` and `icon.svg` as opaque
files: it never parses the installer.

### The neighbors

`neighbors` is an array of `#Neighbor` of the schema package: refs of the
types `brew`, `install`, `skills`, `vanity` and `changelog`, each naming its
showcase, the project's name there, the tag and the facts of its channel,
in the order the input `links` gives them. `publish` checks each with `cue`:
a ref that does not pass, `links` that is not JSON or not an array, or a
second ref of one `type` into one `showcase` refuses the publication; the
ref to the catalog of this run is dropped with a note. They are what the
publisher passed at the publication, and the next publication corrects
them. [Links and neighbors](/hubs/#links-and-neighbors) has how they
travel.

## The history

`history/<name>/<tag>.json` is the file of one version, `#InstallVersion`
of the schema package, written by every publication in the same commit,
checked with `cue vet -c -d '#InstallVersion'`:

| Key | |
|:--|:--|
| `schema` | `1` |
| `type` | `install` |
| `profile` | `published`, written by `publish`; `derived`, written by an initial filling of the history after a check of the installer, which a later publication turns into `published` |
| `repository_id`, `tag`, `sha` | whose version, and the commit of its tag; another `sha` for the same tag is a refusal |
| `published_at`, `slogan`, `links` | of the release, as in the record; read again when the tag is published again |
| `listed_at` | when the version came into the catalog; kept by every later publication of the tag, `null` when nobody knows |
| `notes` | `url` and `slogan` of the first `changelog` neighbour with notes, else `null` |
| `written_by` | the action and its version that wrote the file |
| `platforms`, `layout` | of this version |
| `installer` | `catalog/<name>/install.sh` or `history/<name>/install.<layout>.sh`, from the root of the catalog; the catalog makes the command that runs it |

A version names the current installer only when its `layout` is the
record’s and its tag is not older than the record’s `since`; otherwise it
names the installer of its layout in `history/<name>/`, whose `since` is no
later than the tag. When a release changes the layout, the installer it
replaces is kept for the versions the new one doesn’t install; installers
of the same bytes are kept once, and one no version uses is deleted. A
file of another repository id is never deleted or replaced: it holds the
name for that repository, and the publication is refused.

The files of the previous contract, with `publisher` or `install`, are
refused with the same fix as a card. A publication that would leave one in
the history of its name is refused too, naming the file. Its tag is
published again once the card is of this contract; when the card is still
of the previous one, the catalog's owner removes the old file first.

## The link

`command: link`, and `install-action link` of the package, print the link
of the channel, `#InstallRef` of the schema package, facts only:

| Key | |
|:--|:--|
| `type` | `install` |
| `showcase` | the input `catalog-repository`, the catalog the installer is published to |
| `name` | the installer's name in it |
| `tag` | the released tag |
| `since` | the input `since`, else `null`: the link reads no catalog |
| `platforms` | the platforms of the model of the configuration at the tag |

The other channels keep it as a neighbour; the catalog that shows it makes
the page and the commands from the facts and its own `hugs.json`.

It takes the inputs of `publish` that shape the installer, `name`,
`since`, `config`, `ids` and `tag`, and `catalog-repository`, required, and
`link-file`. An empty `tag` is the latest stable release. There is no link,
no file, an empty output and the decision `none` for a private repository,
a tag that is not a stable `vX.Y.Z`, or a release that is missing, a draft
or a prerelease; the step logs why and stays green.

```text
install-action link --catalog-repository OWNER/NAME [--tag TAG] [--repository OWNER/NAME]
                    [--name NAME] [--since TAG] [--config PATH] [--ids ID,...]
                    [--output FILE]
install-action link --hub DIR --catalog-repository OWNER/NAME [--output FILE]
```

`--hub` reads the records of a working copy of the catalog and prints the
ref of every record by `repository_id`, with the `tag`, `since` and
`platforms` of its record; a repository with several names gives the ref
of its main one, the rule of every hub: the name equal to the repository's
name, case aside, else the one whose record has the newest tag, a tie by
the order of the names; a notice on stderr names the others.

## The check

The action owns the contract; a catalog follows it. The npm package of the
action holds `bin/`, `schema/`, `scripts/` and `examples/`, so a catalog
pins the release it follows as a dev dependency:

```json
{
  "devDependencies": {
    "octomation-install-action": "github:octomation/install-action#v0.5.1"
  }
}
```

and runs the check the package ships before its deploy:

```sh-template
GITHUB_TOKEN='…' npx install-action check
```

```text
install-action check [--root DIR]
```

It checks `ownership.yml` and every directory `catalog/<name>/` and
`history/<name>/` under the root (`.` by default):

- `ownership.yml` is there and parses; every name with a record or a
  history has a line (`<name> has records but no line in ownership.yml`);
  the record and every file of the history are of the repository id of
  the line (`<path>: repository <id> does not hold <name>; ownership.yml
  gives it to <owner/repo> (<id>)`); a line without records reserves the
  name;

- the directory holds `index.json` and `install.sh`, and `icon.svg`
  exactly when the record names it, nothing else;
- the record passes `#InstallRecord` of the schema package with the
  pinned `cue`, is of its directory’s name and has `since` no later than
  `tag`; a card of the previous contract is refused with the fix;
- the icon, when the record names it, is one a hub takes: an SVG of at
  most 64 KiB with an `svg` root, and no scripts, event attributes or
  external references;
- the installer agrees with its record: the name, the tag, `since`, the
  checksum algorithm, the platforms, the binaries, the layout and
  `written_by`;
- the repository the installer downloads from, its
  `OWNER` and `REPO`, is the record’s `repository`, or an earlier name of
  the same repository: the check asks GitHub, `GET /repos/{OWNER}/{REPO}`,
  and a rename is a warning only when GitHub answers with the record’s
  `repository_id`; a 404, another id, an error of the API or no network
  is a refusal: an installer that downloads from another repository is
  never served;
- every file of `history/<name>/` is `<tag>.json`, which passes `#InstallVersion`,
  is named after its `tag` and has the record’s `repository_id`, or
  `install.<layout>.sh`; a file of another `repository_id` than the line
  of the name is told once, by the check of `ownership.yml`;
- the file of the record’s tag agrees with the record: `repository_id`,
  `tag`, `sha`, `published_at`, `slogan`, `links.release`, `notes` (of
  the record's first `changelog` neighbour with notes), `profile`,
  `written_by`, `platforms` and `layout`;
- the `installer` of each version exists, is an installer of the same
  name, has the version’s layout, and its `since` is no later than the tag;
- a file of the previous contract is refused with the fix;
- a history without a record is a refusal: revoking a name removes both.
  A record without the file of its tag, and an installer no version uses,
  are warnings.

The check asks GitHub with `GITHUB_TOKEN`, else `GH_TOKEN`, else without a
token, where the API allows 60 requests an hour; it asks only for an
installer whose `OWNER/REPO` is not the record’s
`repository`, once per name. A catalog runs it with a token: in a
workflow, its own `GITHUB_TOKEN`, passed in the step’s `env`.

Each problem is one line on stderr, each warning a line `warning: …`, and
the exit code is 1 when there is a problem. A pass prints one line on
stdout:

```text
4 record(s): each a whole pair, each name of one repository
```

The check reads no organization variable: `PUB_INSTALL` admits publishers,
and only publish reads it; the gate never reads `ownership.yml`. Since v0.4.0 the check takes no `--gate`; an old
command line with it fails as an unknown option.
The check reads nothing else of the catalog but `ownership.yml`, `hugs.json` included: the
catalog's own build checks it; of the network, it reads the
pinned `cue`, when the machine has no `cue` of that version, and the
answers of GitHub above. `publish` runs the same functions on its
directories as its commit would leave them, and confirms a rename
the same way with their own API client, so what the catalog’s check
refuses, the action has refused before its push. A catalog writes none of
these rules itself; its own rules, its pages and its paths, are its
owner's.

The package also ships an example catalog, `examples/catalog/`, written by
the action’s own tests from the fixture release and kept current by them,
with an example of the gate that admits its publisher, `PUB_INSTALL.json`
(one key for both names; the check does not read it), its `ownership.yml`
(both names, of the one repository), and the `hugs.json`
of the synthetic showcase `example/install`; `install-action check --root
examples/catalog` passes, and asks GitHub nothing:
each installer downloads from its record’s repository. A catalog tests its
build on it; it can’t make more examples by copying, since the check
compares each installer with its record. Its two names, both of one
repository, `octomation/hello`, are the cases a catalog meets:

- `hello`: `schema: 1` of this version, archives for seven platforms, with
  the whole card (the title and the paragraph of the README, the emoji,
  about, homepage, kind, theme and license), two neighbours (a `brew` ref
  and a `changelog` ref without notes), `icon.svg` beside the record, and
  `history/hello/v1.2.3.json`;
- `hello-raw`: `schema: 1` of this version, uploaded binaries, another
  layout, from a repository with no description, homepage, topics or
  license, and no README or icon at the tag, so the card is `null` where it
  has no source, `icon` is `null` and `neighbors` is `[]`; its version file is
  `history/hello-raw/v1.2.3.json`.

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

v0.3.0 is the first writer of `catalog/` under this contract. v0.1.0 wrote
`dist/<name>` only, which the check does not read; a catalog treats it as
a leftover it may replace. v0.2.0 cannot pass the gate any more.

v0.3.3 was the one exception to the first rule, made once while the hubs
were below 1.0: the number of the card became the number every hub writes,
`schema: 1`. v0.3.4 is the second, the move to the Hugs contract 1: the
contract is the number now, the catalog declares the one it accepts in its
`hugs.json`, and the data of v0.3.3 and earlier is refused rather than read
on. The catalog moves first, adding `hugs.json` and pinning v0.3.4 for its
check; its projects publish again with v0.3.4, since `publish` refuses a
catalog without `hugs.json`, and every card and version file of the
previous contract fails the catalog's check until it is published again.

v0.4.0 changes no number: the gate admits repositories by their id and
holds no names, and the check reads no gate. No value of `PUB_INSTALL` is
valid for both v0.3.4 and v0.4.0, so the switch is one step: the owner
rewrites the variable together with moving every publisher's pin and the
catalog's check pin, which drops `--gate`, to v0.4.0. After the rewrite
v0.3.4 refuses with `PUB_INSTALL holds a value that is not a repository
id`; before it, v0.4.0 refuses with `PUB_INSTALL: a key is not a
repository id; …`. The [release note](/changelog/v0.4.0/) has the rewrite
of the whole variable.
