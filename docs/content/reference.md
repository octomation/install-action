---
title: Inputs and outputs
description: Every input and output of the action, the commands check, link, publish and render, the decisions, the step summary, the exit codes, the catalog's directories, names and gate, the commit a publication writes, the record and its schema, the neighbors, the version files of the history, the link, install-action check, the example catalog, and how the versions of writers and catalogs move together.
---

# Inputs and outputs

```yaml
- uses: octomation/install-action@v0.3.3
  with:
    token: ${{ steps.catalog.outputs.token }}
    catalog-repository: octolab/install
    catalog-url: https://install.octolab.org
```

## Commands

| `command` | What it does |
|:--|:--|
| `check` | before the tag, on the working copy: prints the record the catalog would get, without the release fields, the axes and its warnings; refuses what would be wrong at the release |
| `publish`, the default | publishes the installer of the release of the tag, its record, the project's icon and the file of the version to the catalog; an older tag only lists its version in the history |
| `link` | prints the link the other hubs put into their records about this installer, and writes it to `link-file`; no link for a private repository or a tag the catalog does not install |
| `render` | writes the installer to a file on the runner, and publishes nothing |

There is no `describe`: the catalog does not follow the repositories, and
publishing the record’s tag again rewrites the record. `check` and
`publish` follow the common rules of the OctoLab hubs: a value the project
declares wrongly (two `kind--` topics, an invalid value of an axis, an
`icon.svg` that does not pass) is a refusal of `check` and a `null` with a
warning in `publish`, which fails only on identity, admission, the model
against the release and the artifact; what is only missing or long (no
`kind--` topic, a README paragraph over 400 characters) is a warning
everywhere. [The hubs](/hubs/) has the details, the skill that connects a
project and the move to v0.3.3.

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
- a catalog repository that belongs to an organization: the gate is an
  organization variable, `PUB_INSTALL`, and the address of its site, the
  input `catalog-url`;
- a catalog token of a GitHub App installed on the catalog, with
  **Contents: read and write** and **Variables: read**, minted without
  `permission-*` inputs.

## Inputs

| Input | Default | |
|:------|:--------|:--|
| `command` | `publish` | `check`, `publish`, `link`, or `render` to write the installer to a file on the runner |
| `token` | | publish: a token with contents write access to the catalog; it also reads `PUB_INSTALL`, the variable that admits names to it (Variables: read). check: when given with `catalog-repository`, only to read `PUB_INSTALL` |
| `name` | repository name | the installer’s name, its directory `catalog/<name>/`: kebab-case, at most 64 characters |
| `config` | | the path of the GoReleaser configuration in the repository, when it is not `.goreleaser.yml`, `.goreleaser.yaml`, `goreleaser.yml` or `goreleaser.yaml` |
| `ids` | | comma-separated archive ids, when the release has two archives for one platform |
| `since` | | the oldest release the installer installs, `vX.Y.Z`: the project’s word that every release from it to the tag has the layout of the tag; empty: see [since](/publish/#since-how-far-back-an-installer-goes); `link` gives no `since` without it |
| `version-command` | | the command that prints the installed version: one of the binaries and plain arguments, `maintainer version`; check runs it on a snapshot build in `dist`; publish checks its form only and writes it as given |
| `notice` | | one line the catalog shows by the install command, at most 200 characters |
| `tag` | | publish, link and render: the released tag, `vX.Y.Z`, of a published release; empty: the latest stable release of the repository (published, neither a draft nor a prerelease), read through the API |
| `links` | | publish: the links of the other hubs, a JSON object of hub to link, the output `links` of the job `links` of `cd.hub.yml`; the record keeps them as `neighbors` by the rule of [the hubs](/hubs/#links-and-neighbors); empty: no neighbors and a warning |
| `link-file` | | link: the file the link is written to, such as `.hub-links/install.json`; no link, no file |
| `catalog-url` | | check, link and publish, required by all three, an input of this channel: the https address of the catalog’s site with no path, such as `https://install.octolab.org`, where the link points; `check` shows the link in its preview, `link` prints it, `publish` writes it into the card and the commands of every file of the history; the action names no address of its own. `check` asks for it so that a workflow without it fails on its pull request, not after the release |
| `dist` | | check only: the dist directory of `goreleaser release --snapshot`, whose archive for the runner runs `version-command`; render: a dist directory to render from. publish refuses it |
| `repository` | `github.repository` | render: the repository of the release |
| `catalog-repository` | | publish: the catalog, `owner/name`; required. check: with `token`, the catalog whose admission it reads |
| `github-token` | `github.token` | a token that reads the release, the configuration and the repository |
| `dry-run` | `false` | publish: decide and log the installer, write nothing |

## Outputs

| Output | |
|:-------|:--|
| `decision` | check: `pass` or `refuse`; link: `link` or `none`; publish: `publish`, `unchanged`, `history` or `skip`; render: `render` |
| `changed` | whether this run wrote a catalog commit; `false` for every command but publish |
| `catalog-commit` | publish: the catalog commit this run wrote; empty when it wrote none |
| `link` | link: the link as one line of JSON; empty when there is none |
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
- name: Publish the installer to install.octolab.org
  id: install
  uses: octomation/install-action@v0.3.3
  with:
    token: ${{ steps.catalog.outputs.token }}
    catalog-repository: octolab/install
    catalog-url: https://install.octolab.org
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
`catalog-repository`, in an organization. The action owns two directories
of it per name, `catalog/<name>/` and `history/<name>/`:

```text
catalog/<name>/index.json              the record
catalog/<name>/install.sh              the current installer
catalog/<name>/icon.svg                the project's icon, when the record names it
history/<name>/<tag>.json              the file of a version
history/<name>/install.<layout>.sh     the installer of an earlier layout, while a version uses it
```

A publication writes them and deletes anything else in the two
directories, in one commit. `catalog/` and `history/` are reserved names of
the catalog, and hold only the directories of names: the check fails on a
file directly under them, such as `catalog/README.md`. It reads and writes no other path of the catalog and no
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
  catalog-url: https://install.octolab.org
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
  above; a commit that removes `catalog/<name>/` and `history/<name>/`;
  `install-action check` of `main` with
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

`<commit>` is the commit the tag points to on GitHub, the record’s `sha`;
`<version>` is the action’s own, from its `package.json`. It changes
`catalog/<name>/` and `history/<name>/` and nothing else. A publication of
a tag older than the record’s is `chore(<name>): list <tag>` and changes
`history/<name>/` alone. The catalog gets no tag: one installer and one
record per name, rewritten by each publication of a newer release, and a
small file per version in the history.

## The record

`catalog/<name>/index.json`, the card, is what the catalog knows about one
installer. The action writes `schema: 1`, the one number of the card of
every hub: the common core every OctoLab hub writes with the same names and
meaning, then the fields of this channel and the card's own link. The shape
grows within `schema: 1` by fields a reader may ignore; a number above 1 is
a change of the shape every hub makes together. It checks the
record with `cue vet -c -d '#Record'` against
[`schema/core.cue`](https://github.com/octomation/install-action/blob/main/schema/core.cue)
and
[`schema/install.cue`](https://github.com/octomation/install-action/blob/main/schema/install.cue)
together before anything is written. Every key is present; a value the
action could not read is `null`.

| Key | |
|:--|:--|
| `schema` | `1` |
| `profile` | `published`: written by `publish` |
| `repository_id` | the GitHub id of the repository, which survives a rename or a transfer |
| `repository` | `<owner>/<repo>`, the name at the publication; a rename reaches the record with the next publication |
| `tag` | the release the installer was generated from, `vX.Y.Z` |
| `sha` | the commit the tag points to |
| `published_at` | when the release was published, in UTC to the second |
| `slogan` | the release title `<tag> — Slogan.` less the tag and the period, at most 48 characters, or `null` |
| `links` | `release`: the GitHub release |
| `publisher` | `octomation/install-action@vX.Y.Z`, the version that wrote the record and the installer |
| `project` | `name` (the installer's name, its directory), `title` and `description` (the heading of `README.md` at the tag and the paragraph under it), `emoji` and `about` (the repository description), `url` (its https homepage), `kind`, `theme`, `family`, `status` (the topics `kind--…`, `theme--…`, `family--…`, `status--…`), `archived`, `fork`, `upstream`, `license` (the SPDX id) |
| `icon` | `icon.svg` when `docs/public/icon.svg` at the tag passes, copied next to the record; else `null` |
| `since` | the oldest release the installer is said to install, never later than `tag` |
| `platforms` | the platforms of the release, `os/arch`, sorted |
| `binaries` | the commands the installer puts into the directory, sorted |
| `checksum` | `sha256` or `sha512`: what the installer verifies every download with |
| `layout` | the sha256 of the release model with the version taken out: two releases of one layout are installed by one installer |
| `script` | `install.sh`, the file next to the record |
| `version_command` | the input `version-command`, or `null` |
| `notice` | the input `notice`, or `null` |
| `link` | the card's own link, the one `link` prints for the neighbours: `url`, the project's page, and `install`, the two ways that install the current version, `curl` then `wget`; see [The link](#the-link) |
| `neighbors` | optional: what the record keeps of the input `links`, the hubs and fields below; absent when there is none |

The bytes are canonical: two-space JSON, every character past ASCII as
`\uXXXX`, a final newline. How each value of the core is read from the
repository, the release and the files at the tag is the common
specification of the hubs; [The hubs](/hubs/) lists what a project
prepares for each.

v0.3.1 to v0.3.2 wrote the same card as `schema: 2`, without `link`; the
check refuses it and names the fix: publish the name again, or rewrite the
cards of the catalog in place, `install-action rewrite --root .
--catalog-url <catalog-url>`, which changes `schema` and adds `link` and
nothing else. The record of v0.1.0 to v0.3.0, with `name` at the top and a
`project` of four keys, is read by no version any more: no catalog holds
one, and one found is refused, to be published again or removed.

A catalog reads the record and serves `install.sh` and `icon.svg` as opaque
files: it never parses the installer.

### The neighbors

`neighbors` holds the hubs this catalog shows by a project and the fields
it takes from their links:

| Hub | Fields |
|:--|:--|
| `brew` | `url`, `install` (the commands, `{ id, command }`), `name`, `service` |
| `skills` | `url` |
| `vanity` | `url`, `install` |
| `changelog` | `url`, `slogan` |

`url` is an https URL. `publish` drops its own link, an unknown hub and an
unknown field silently, a fact the record doesn’t take and a link without
an https `url` with a warning; `links` that is not JSON writes no
`neighbors`, with a warning. They are what the publisher passed at the
publication, and the next publication corrects them.
[Links and neighbors](/hubs/#links-and-neighbors) has how they travel.

## The history

`history/<name>/<tag>.json` is the file of one version, `#Version` of
`schema/install.cue`, written by every publication in the same commit,
checked with `cue vet -c -d '#Version'` against both schema files:

| Key | |
|:--|:--|
| `schema` | `1` |
| `repository_id`, `tag`, `sha` | whose version, and the commit of its tag; another `sha` for the same tag is a refusal |
| `published_at`, `slogan`, `links` | of the release, as in the record; read again when the tag is published again |
| `listed_at` | when the version came into the catalog; kept by every later publication of the tag, absent when nobody knows |
| `notes` | optional: `url` and `slogan` of the `changelog` link the publication had |
| `profile` | `published`, written by `publish`; `derived`, written by an initial filling of the history after a check of the installer, which a later publication turns into `published` |
| `publisher` | the action and its version that wrote the file |
| `platforms`, `layout` | of this version |
| `installer` | `catalog/<name>/install.sh` or `history/<name>/install.<layout>.sh`, from the root of the catalog |
| `install` | the commands that install exactly this version, in the two ways of the card: the `installer` at its address, `<catalog-url>/<name>` for the current one and `<catalog-url>/history/<name>/install.<layout>.sh` for an earlier layout, piped to `sh -s -- -b ~/.local/bin <tag>`; written again whenever the `installer` moves |

A version names the current installer only when its `layout` is the
record’s and its tag is not older than the record’s `since`; otherwise it
names the installer of its layout in `history/<name>/`, whose `since` is no
later than the tag. When a release changes the layout, the installer it
replaces is kept for the versions the new one doesn’t install; installers
of the same bytes are kept once, one no version uses is deleted, and the
files of another repository id are deleted by the same commit. The rule of
addresses of octolab/install serves an earlier installer at
`https://install.octolab.org/history/<name>/install.<layout>.sh`, so the
file of `v0.6.1` of an earlier layout of `maintainer` carries

```json
"install": [
  { "id": "curl", "command": "curl -sSf https://install.octolab.org/history/maintainer/install.<layout>.sh | sh -s -- -b ~/.local/bin v0.6.1" },
  { "id": "wget", "command": "wget -qO- https://install.octolab.org/history/maintainer/install.<layout>.sh | sh -s -- -b ~/.local/bin v0.6.1" }
]
```

The files a publication of v0.3.2 or earlier wrote have no `install`: the
check refuses them with the fix, and the next publication of the name, or
`install-action rewrite`, writes it into every file of the name.

## The link

`command: link`, and `install-action link` of the package, print the link
of `#Link`:

| Key | |
|:--|:--|
| `url` | the project’s page in the catalog, `<catalog-url>/catalog/<name>/` |
| `install` | two commands, in this order: `{ "id": "curl", "command": "curl -sSf <catalog-url>/<name> \| sh -s -- -b ~/.local/bin" }` and `{ "id": "wget", "command": "wget -qO- <catalog-url>/<name> \| sh -s -- -b ~/.local/bin" }` |
| `since` | the input `since`, only when set: the link reads no catalog |
| `platforms` | the platforms of the model of the configuration at the tag |

`url` and `install` are the link of the card, `link` in `index.json`: one
rule of addresses, one code path, for the neighbours and for the card. The
schema holds each command to its form: `curl -sSf` or `wget -qO-` of an
https address of the installer, piped to `sh -s -- -b ~/.local/bin`, with
the tag after it in a file of the history and nothing else, so a reader
of the schema alone may show it as it is. The
shape is the one every hub shares, `{ url, install: [{ id, command }],
life? }`, where `life` lists the commands of the roles `upgrade`, `remove`,
`start` and `stop`; an installer has none, and the card of this channel
carries no `life`.

It takes the inputs of `publish` that shape the installer, `name`,
`since`, `config`, `ids` and `tag`, and `catalog-url` and `link-file`.
An empty `tag` is the latest stable release. There is no link, no file, an
empty output and the decision `none` for a private repository, a tag that
is not a stable `vX.Y.Z`, or a release that is missing, a draft or a
prerelease; the step logs why and stays green.

```text
install-action link --catalog-url URL [--tag TAG] [--repository OWNER/NAME]
                    [--name NAME] [--since TAG] [--config PATH] [--ids ID,...]
                    [--output FILE]
install-action link --hub DIR --catalog-url URL [--output FILE]
```

`--hub` reads the records of a working copy of the catalog and prints
`#HubLinks`: the links of every record by
`repository_id`, each with its `repository` and the `since` of its record;
a repository with several names gives the link of its main one, the rule
of every hub: the name equal to the repository's name, case aside, else
the one whose record has the newest tag, a tie by the order of the names;
a notice on stderr names the others.

## The check

The action owns the contract; a catalog follows it. The npm package of the
action holds `bin/`, `schema/`, `scripts/` and `examples/`, so a catalog
pins the release it follows as a dev dependency:

```json
{
  "devDependencies": {
    "octomation-install-action": "github:octomation/install-action#v0.3.3"
  }
}
```

and runs the check the package ships before its deploy:

```sh
PUB_INSTALL='…' GITHUB_TOKEN='…' npx install-action check --gate required --catalog-url https://install.octolab.org
```

```text
install-action check [--root DIR] [--gate required] [--catalog-url URL]
install-action rewrite --catalog-url URL [--root DIR]
```

It checks every directory `catalog/<name>/` and `history/<name>/` under
the root (`.` by default):

- the directory holds `index.json` and `install.sh`, and `icon.svg`
  exactly when the record names it, nothing else;
- the record passes `#Record` of `schema/core.cue` and `schema/install.cue`
  together with the pinned `cue`, as `schema: 1`, is of its directory’s
  name and has `since` no later than `tag`; a card of `schema: 2`, as
  v0.3.1 to v0.3.2 wrote it, is refused with the fix;
- the card's `link` is the one the rule of addresses gives for its name at
  the site of its own `url`: `<site>/catalog/<name>/` and the two commands
  of `<site>/<name>`; every card of the catalog is of one site, the one of
  `--catalog-url` when it is given. A link that differs is refused, naming
  the fix: publish the name again, or `install-action rewrite`;
- the icon, when the record names it, is one a hub takes: an SVG of at
  most 64 KiB with an `svg` root, and no scripts, event attributes or
  external references;
- the installer agrees with its record: the name, the tag, `since`, the
  checksum algorithm, the platforms, the binaries, the layout and the
  publisher;
- the repository the installer downloads from, its
  `OWNER` and `REPO`, is the record’s `repository`, or an earlier name of
  the same repository: the check asks GitHub, `GET /repos/{OWNER}/{REPO}`,
  and a rename is a warning only when GitHub answers with the record’s
  `repository_id`; a 404, another id, an error of the API or no network
  is a refusal: an installer that downloads from another repository is
  never served;
- with `PUB_INSTALL` in the environment, every record is admitted for its
  `repository_id`; `--gate required` fails without the
  variable, and needs `--catalog-url`, the site every link is held to. An
  empty `PUB_INSTALL` is the same as none;
- every file of `history/<name>/` is `<tag>.json`, which passes `#Version`,
  is named after its `tag` and has the record’s `repository_id`, or
  `install.<layout>.sh`;
- the file of the record’s tag agrees with the record: `repository_id`,
  `tag`, `sha`, `published_at`, `slogan`, `links.release`, `notes` (the
  record's `changelog` neighbour, `url` and `slogan`), `profile`,
  `publisher`, `platforms` and `layout`;
- the `installer` of each version exists, is an installer of the same
  name, has the version’s layout, and its `since` is no later than the tag;
- the `install` of each version runs its `installer` at its address by
  the rule of addresses, at the site of the card's link, with its tag; a
  file without `install`, as v0.3.2 and earlier wrote it, is refused with
  the fix;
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
4 record(s): each a whole pair, admitted by PUB_INSTALL
4 record(s): each a whole pair; their admission is not checked: PUB_INSTALL is not set, and --gate required makes that a failure
```

The second is a pass without the gate, as on a pull request from a fork or
on a maintainer’s machine: the line says what was left out. A deploy runs
with `--gate required`.
The check reads nothing else of the catalog; of the network, it reads the
pinned `cue`, when the machine has no `cue` of that version, and the
answers of GitHub above. `publish` runs the same functions on its
directories as its commit would leave them, and confirms a rename
the same way with their own API client, so what the catalog’s check
refuses, the action has refused before its push. A catalog writes none of
these rules itself; its own rules, its pages and its paths, apply when its
owner admits a name.

`install-action rewrite` writes the cards and the files of the history of
a working copy in the form of this version, in place and without the
network: a card of `schema: 2` becomes `schema: 1` with its `link`, by the
rule of addresses of `--catalog-url`, a card of `schema: 1` gets its `link`
again, and each `history/<name>/<tag>.json` gets the `install` of its
`installer`. Nothing else changes: the installers and the icons keep their
bytes, and a card keeps its `publisher`, which its installer's
`# generator:` line repeats. The result is the bytes a publication of this
version would write for the same release. It names each file it wrote on
stdout and each file it left on stderr, a record of the form of v0.1.0 to
v0.3.0 among them, and exits 1 when it left one. Run `install-action check`
after it.

The package also ships an example catalog, `examples/catalog/`, written by
the action’s own tests from the fixture release and kept current by them,
with the `PUB_INSTALL.json` that admits it; `install-action check --root
examples/catalog --gate required --catalog-url https://install.octolab.org`
passes with it, and asks GitHub nothing:
each installer downloads from its record’s repository. A catalog tests its
build on it; it can’t make more examples by copying, since the check
compares each installer with its record. Its two names, both of one
repository, `octomation/hello`, are the cases a catalog meets, each with
its link of `https://install.octolab.org`:

- `hello`: `schema: 1` of this version, archives for seven platforms, with
  the whole card (the title and the paragraph of the README, the emoji,
  about, homepage, kind, theme and license), `icon.svg` beside the
  record, and `history/hello/v1.2.3.json`;
- `hello-raw`: `schema: 1` of this version, uploaded binaries, another
  layout, from a repository with no description, homepage, topics or
  license, and no README or icon at the tag, so the card is `null` where it
  has no source and `icon` is `null`; its version file is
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

v0.3.3 is the one exception to the first rule, made once while the hubs
are below 1.0: the number of the card becomes the number every hub writes,
`schema: 1`, and the card of v0.3.1 to v0.3.2, `schema: 2`, is refused
rather than read on. So the move is one step for a catalog and one for its
writers: the catalog pins v0.3.3 and rewrites its cards and history with
`install-action rewrite` in one commit; its projects move to v0.3.3 before
their next publication, since a card that v0.3.1 to v0.3.2 writes after it is refused
by the catalog's check.
