# 📦 Install action

A GitHub Action that publishes the installer of a GoReleaser project to an
install catalog such as [octolab/install](https://github.com/octolab/install),
behind `install.octolab.org`. After a stable release it makes one POSIX shell
script from the project's GoReleaser configuration, checks it against the
release's assets and checksums, and writes it with its record in one signed
commit.

The project's release workflow calls it through `cd.hub.yml`, the layout
every OctoLab hub shares. The configuration is read at the tag through the
API, with GoReleaser's defaults where it says nothing, as godownloader did.
The commit writes `catalog/<name>/install.sh`, its record
`catalog/<name>/index.json` and the file of the version
`history/<name>/<tag>.json`, checked against the schema package of the Hugs
contract the action ships, `dist/schema/hugs/`. The catalog is a showcase of that
contract: its `hugs.json` names the type `install` and the contract it
accepts, and it takes installers only from the repositories it admits: its
organization variable `PUB_INSTALL` holds their ids. An installer name
belongs to one repository, the one its line of the catalog's
`ownership.yml` gives; the first publication claims it. The records
hold facts only;
the catalog serves the script and makes its commands where it decides:

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin
```

📚 The documentation is at <https://install-action.octolab.org/>: a quick
start, the guides, the reference and the changelog.
<!-- 📦 Publishes the curl installer of a release. -->

## 🚀 Publish from a project

The owner of the catalog's organization admits the repository once: the
organization variable `PUB_INSTALL`, shared with the catalog repository
alone, is a JSON object of GitHub repository id to `owner/repo`, such as
`{"325270885": "octomation/maintainer"}` (see
[The catalog refused the publication](#-the-catalog-refused-the-publication)).
The id admits; the value only names the repository for the reader, so a
renamed or moved repository stays admitted. One key admits every installer
of the repository. The gate holds no installer names: a name belongs to the
repository whose record holds it in the catalog.

The project keeps its GoReleaser configuration, `.goreleaser.yml` of
`version: 2`, uniform from release to release: the same archives, formats,
binaries and checksums. That is its side of the contract, and what lets one
installer install every release. The action reads the configuration at the
tag through the API and checks the installer against the published
release: no `dist` to hand over, no `release.include_meta`.

The skill [`skills/install-action/`](skills/install-action/) connects a
project:

```bash
node skills/install-action/scripts/connect.mjs --repo . --catalog octolab/install
```

It writes `.github/workflows/cd.hub.yml`, the workflow `Hubs` the OctoLab
hubs share, with the step `Link install` and the job `install`; the job
`hub` in the release workflow, after the release, which calls it with the
tag; and the job `hub-check` in CI. The job `install`, shortened:

```yaml
  install:
    name: Install
    needs: [ tag, links ]
    if: ${{ !cancelled() && needs.tag.result == 'success' }}
    runs-on: ubuntu-24.04
    steps:
      # … the check of the Releaser credentials
      - name: Mint the hub token
        id: hub
        uses: actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3.4.0
        with:
          client-id: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          private-key: ${{ secrets.OCTOLAB_RELEASER_KEY }}
          owner: octolab
          repositories: install
          # no permission-* inputs: the token inherits the App's Contents:
          # write and Variables: read, which the gate needs
      - name: Publish the installer
        uses: octomation/install-action@v0.5.0
        with:
          command: publish
          tag: ${{ needs.tag.outputs.tag }}
          links: ${{ needs.links.outputs.links }}
          token: ${{ steps.hub.outputs.token }}
          catalog-repository: octolab/install
          # name: tool # when the repository name is taken or doesn't fit
```

The job needs no Go: it reads the configuration, the repository and the
release through the API. The catalog token writes the installer and reads
`PUB_INSTALL`: the Releaser App needs **Contents: read and write** and
**Variables: read** on the catalog, and the mint step asks for no
`permission-*`, so that the token inherits both. A token narrowed to
`permission-contents` can't read the gate, and the job fails. The skill
pins every action by its commit, with the tag in a comment.

To publish a tag again, rerun the job, or run the `Hubs` workflow by hand
with the tag, `gh workflow run cd.hub.yml -f tag=vX.Y.Z`; an empty tag is
the latest stable release. The record's tag reads the repository and the
release again and rewrites the record; an older tag only lists its version
in the history.

| Input | Default | |
|:------|:--------|:--|
| `command` | `publish` | `check`, `publish`, `link`, or `render` to write the installer to a file on the runner. Use `vet` to check a showcase checkout |
| `path` | `.` | `vet` only. The root of the showcase to check. The check reads local records and writes nothing |
| `token` | | token with contents write access to the catalog; it reads `PUB_INSTALL`, the gate, too |
| `name` | repository name | the installer's name, its directory `catalog/<name>/`: kebab-case, at most 64 characters |
| `config` | | the path of the configuration, when it is not one of the names GoReleaser looks for |
| `ids` | | comma-separated archive ids, when the release has two archives for one platform |
| `since` | | the oldest release the installer installs, the project's word; empty: the action keeps its own |
| `version-command` | | the command that prints the installed version, `maintainer version`; `check` runs it on a snapshot `dist`, `publish` writes it as given |
| `notice` | | one line the catalog shows by the install command, at most 200 characters |
| `tag` | | the released tag, `vX.Y.Z`, of a published release; empty: the latest stable release, read through the API |
| `links` | | `publish`: the JSON array of the link steps of the release, the output of the job `links` of `cd.hub.yml` (`jq -s '.' .hub-links/*.json`); kept as `neighbors` |
| `link-file` | | `link`: the file the link is written to, `.hub-links/<channel>.json` |
| `dist` | | `check`: a snapshot dist whose archive runs `version-command`; `render`: a dist to render from; `publish` refuses it |
| `repository` | `github.repository` | `render` only: the repository of the release |
| `catalog-repository` | | the catalog, `owner/name`: required to publish and to link |
| `github-token` | `github.token` | token that reads the release, the configuration and the repository |
| `dry-run` | `false` | decide and log the installer, write nothing |

| Output | |
|:-------|:--|
| `decision` | `check`: `pass` or `refuse`; `link`: `link` or `none`; `publish`: `publish`, `unchanged`, `history` or `skip`, see below; `render`: `render` |
| `changed` | whether this run wrote a catalog commit |
| `catalog-commit` | the catalog commit this run wrote; empty when it wrote none |
| `link` | `link` only: the `#InstallRef` as one line of JSON; empty when there is none |
| `name` | the installer's name in the catalog |
| `script-path` | `catalog/<name>/install.sh` |
| `script-file` | `render` only: the installer written on the runner |
| `version` | the release tag the installer was generated from |

## ⚙️ What the action does

1. Checks the inputs (exit 2 on a usage error). A prerelease tag `vX.Y.Z-…`
   ends here, successfully, as `skip`.
2. Reads the published release of the tag with `github-token` (an empty
   `tag`: the latest stable release); a release GitHub marks as a
   prerelease, or a draft, is a `skip` too, a missing release fails. Reads
   the configuration at the tag through the API.
3. Makes the release model from the configuration, with the defaults of
   GoReleaser v2.20.3: one archive per platform (the most compatible
   variant, the most portable of several formats), its name with
   `{{ .Tag }}` and `{{ .Version }}` as `${TAG}` and `${VERSION}`, its
   format, its binaries and the directory they are wrapped in, the
   checksums file and its algorithm. Names may not depend on the release in
   any other way. Every archive of the model must be an asset of the
   release, with the sum the release's checksums file gives.
4. Reads the repository on GitHub with `github-token`: its id, the same as
   the workflow's `GITHUB_REPOSITORY_ID`, its description, homepage, topics
   and license, and `README.md` and `docs/public/icon.svg` at the tag, and
   builds the record, with the links of the other channels as `neighbors`,
   checked with `cue` against `#InstallRecord` of `dist/schema/hugs/`.
5. Reads `hugs.json` of the catalog, with `token`: a catalog without it, of
   another type than `install`, or of a contract older than the action's
   is refused. Reads `PUB_INSTALL` among the organization variables shared
   with the catalog: that id must be one of its keys. A value that is not
   the repository's current `owner/repo` is a notice, never a refusal.
   Every other answer, an old-form gate of names included, fails the run
   before anything is written. A refusal names the fix.
6. Reads `ownership.yml` of the catalog: a name whose line is of another
   repository id is refused, and nothing is written; a name without a line
   is claimed, its line added in the same commit as the record; a line of
   this repository with an old `owner/repo` is written again (a notice). A
   missing or broken file, or records of another repository id, refuse:
   the catalog is inconsistent, a maintainer fixes it.
7. Reads its own directories `catalog/<name>/` and `history/<name>/` on
   the catalog's `main`, and nothing else of the catalog but `hugs.json`
   and `ownership.yml`. It decides from the record there:

| State of `catalog/<name>/` | Result |
|:--|:--|
| empty | `publish`: writes the installer and the record |
| a record or a file of the history of another repository id than the line | failure: the catalog is inconsistent; a maintainer fixes the record or the line |
| a record that is not readable, the line of the name this repository's | `publish`: replaces it, with a notice |
| the same bytes, and the version file | `unchanged`: success, nothing written |
| a pair of an older release, or of this one by an older action version | `publish` |
| a whole pair of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| a whole pair of a newer release | `history`: writes only `history/<name>/<tag>.json`, `chore(<name>): list <tag>` |
| a pair that is not whole, of this release or an older one | `publish`: writes it again, with a warning |
| a pair that is not whole, of a newer release | failure: rerun the release of that tag |

8. Sets `since`, the oldest release the installer installs: kept from the
   record while the layout holds and no stable release in between went
   unpublished, else this tag with a warning; the `since` input is the
   project's word, checked against its releases.
9. Writes the file of the version, `history/<name>/<tag>.json`, with the
   path of the installer that installs it, and keeps the installer of an
   earlier layout in `history/<name>/` while a version uses it.
10. Runs `install-action check` on the directories as the commit would leave
   them, then commits with GraphQL `createCommitOnBranch`, so GitHub signs it
   as the token's App: `chore(<name>): install vX.Y.Z`, with
   `catalog/<name>/index.json`, `catalog/<name>/install.sh`,
   `catalog/<name>/icon.svg` when the record names it and the history,
   `ownership.yml` when it claims the name or writes its label again,
   deleting any other file of the directories, and the platforms and the trailers
   `Source: <owner>/<repo>@<commit>` and
   `Publisher: octomation/install-action@vX.Y.Z` in its body. It retries up
   to five times when `main` moves meanwhile, reading the gate and
   `ownership.yml` again each time. Where the catalog serves the installer is the catalog's business.

## 🗂️ The record

`catalog/<name>/index.json` says what the catalog knows about one
installer, its card, `#InstallRecord` of the Hugs contract: the common core
of every channel, read from the repository, the release and the files at the
tag, then the facts of this channel. It holds no address and no command: the
catalog makes them from its own `hugs.json`. Most missing or invalid card
values give `null` and a warning. An invalid series or guide declaration
stops publication before the catalog changes.

```json
{
  "schema": 1,
  "type": "install",
  "profile": "published",
  "repository_id": 325270885,
  "repository": "octomation/maintainer",
  "tag": "v0.6.2",
  "sha": "8b73de35768ff20dada7cd4930983e92c0513ba4",
  "published_at": "2026-11-27T18:25:27Z",
  "slogan": "Room to breathe",
  "links": {
    "release": "https://github.com/octomation/maintainer/releases/tag/v0.6.2"
  },
  "written_by": "octomation/install-action@v0.5.0",
  "project": {
    "name": "maintainer",
    "title": "I'm a maintainer",
    "about": "Contribution assistant for open-source projects.",
    "description": null,
    "emoji": "\ud83d\udc68\u200d\ud83d\udd27",
    "url": "https://maintainer.octolab.org/",
    "kind": "service",
    "theme": "dev-workflow",
    "family": "octolab",
    "status": "active",
    "archived": false,
    "fork": false,
    "upstream": null,
    "license": "MIT"
  },
  "neighbors": [
    {
      "type": "brew",
      "showcase": "octolab/homebrew-tap",
      "name": "maintainer",
      "tag": "v0.6.2",
      "package": "formula",
      "service": true
    }
  ],
  "icon": "icon.svg",
  "since": "v0.6.2",
  "platforms": [
    "darwin/amd64",
    "darwin/arm64",
    "linux/amd64",
    "linux/arm64"
  ],
  "binaries": [
    "maintainer"
  ],
  "checksum": "sha256",
  "layout": "541dacb7f94410b36212a9229961e8509e9ce663a769fbb54ac1d2150bc672e6",
  "script": "install.sh",
  "version_command": null,
  "notice": null
}
```

`project.title` and `project.description` are the heading of `README.md`
and the paragraph under it, `emoji` and `about` the repository description,
`kind`, `theme`, `family` and `status` its topics `kind--…`, `theme--…`,
`family--…`, `status--…` (open vocabularies), and `icon` the copy of
`docs/public/icon.svg` next to the record when it passes. `neighbors` is the
array of the links the other channels' link steps gave, each a `#Neighbor`
of the contract (facts, no address), without the link to this catalog and
with one link per type and showcase; `[]` when there are none. `written_by`
is the action and version that wrote the card. `slogan` is the release title
`<tag> — Slogan.` less the tag and the period. The record uses
two-space JSON with everything past ASCII escaped and a final newline.

A project can add a `series--<slug>` topic alongside `family--<family>`
to group related tools. It can also put `{"guides":{"human":"docs/","agent":"docs/agents/"}}`
in `.github/hugs.json` to link guides relative to its HTTPS website.
Either path can stand alone. The card omits `project.series` and
`project.guides` when absent. Upgrade Hugs and the catalog check before
publishing either field.

[`dist/schema/hugs/`](dist/schema/hugs/), a copy of the schema package of the
Hugs contract, is the contract: the action runs `cue vet -c -d
'#InstallRecord'` on it and the record before it writes. A card or a file of
the version of an earlier action (with `publisher`, `link` or `install`) is
data of the previous contract and is refused: the project publishes again
with v0.3.4 or later once the catalog has moved to the contract.

A catalog pins the same package, `github:octomation/install-action#vX.Y.Z`
as a dev dependency, and runs its check before it deploys:

```bash
npx install-action check
```

It checks that every `catalog/<name>/` holds `index.json`, `install.sh` and
`icon.svg` when the record names it, that the record passes
`#InstallRecord` and agrees with its installer; and that every
`history/<name>/` belongs to a record, each version file passes
`#InstallVersion` and names an installer that installs it, and the file of
the record's tag agrees with the record. An installer name belongs to one
repository, the one its line of `ownership.yml` at the root gives:

```yaml
maintainer: {"325270885": "octomation/maintainer"}
```

One line per name, sorted bytewise, each name once, nothing else, LF and a
final newline; an empty file holds no names. The check fails without the
file, on a line of another form, on a name with records and no line, and
on a record or a file of the history of another `repository_id` than its
line; a line without records reserves the name. The first publication of
a name writes its line; a maintainer reserves a name by adding one, and
only removing a line frees a name: a revoke does not. The check reads no
organization variable: `PUB_INSTALL` admits publishers, only `publish`
reads it, and the gate never reads `ownership.yml`.
`examples/catalog/` in the package is a catalog that passes. A catalog reads
the record and serves the installer and the icon as opaque files.

## 🛰️ Check before the tag, link for the other hubs

- `command: check`, in the job `hub-check` of CI, on the working copy
  before the tag, prints the record the catalog would get, without the
  release fields, a line per axis (`axis kind: cli`) and its warnings, and
  refuses what would be wrong at the release; with `catalog-repository`,
  it says where the name stands in the catalog's `ownership.yml`:
  `<name>: yours`, `<name>: free, claimed by the first publication; a
  maintainer can reserve it now`, or the refusal `<name>: held by
  <owner/repo> (repository <id>)`; no file and a file it cannot read are
  warnings titled `ownership.yml`, never a silent pass; locally:
  `npx -y github:octomation/install-action#v0.5.0 preview --path .
  --catalog-repository <owner/name>`.
- `command: link`, the step `Link install` of `cd.hub.yml`, writes the
  link the other channels put into their records about the installer, one
  `#InstallRef` to `.hub-links/install.json`: the type, the catalog
  (`catalog-repository`), the name, the tag, `since` and the platforms;
  none for a private repository or a release the catalog does not install.
  The job `links` merges the files into one array, the input `links` of
  every `publish`. `install-action link --hub DIR --catalog-repository
  OWNER/NAME` gives the refs of every record of a catalog.
- The catalog does not follow the repositories: a new description or new
  topics reach it when the project publishes again, a new release or the
  same tag by hand. [The hubs](https://install-action.octolab.org/docs/hubs/#promises-and-trade-offs)
  lists what the hub promises and what it doesn't.
- [`skills/install-action/`](skills/install-action/) connects a project:
  the hub blocks of `AGENTS.md`, `cd.hub.yml`, the job `hub`, `hub-check`,
  and what is left to the owner of the catalog; its `revoke.mjs`,
  `node revoke.mjs <name>... --hub-repository <owner/name> --reason <text> [--hub <dir>] [--dry-run] [--no-push]`,
  takes names out of the catalog for its owner; it leaves `PUB_INSTALL` as it
  is and prints the command that removes the publisher's key, which stops
  every installer of that repository. It leaves `ownership.yml` too: a
  revoke does not free a name; removing its line does. Until it is on the skills hub,
  copy it:

  ```bash
  d="$(mktemp -d)" && gh api repos/octomation/install-action/tarball/v0.5.0 | tar -xz -C "$d" && cp -R "$d"/*/skills/install-action ~/.claude/skills/ && rm -rf "$d"
  ```

[The hubs](https://install-action.octolab.org/docs/hubs/) has the details and the
move from v0.3.0.

## 🚫 The catalog refused the publication

```text
octolab/install does not admit <owner>/<repo> (repository <id>). The owner of octolab admits it: id="$(gh api repos/<owner>/<repo> -q .id)" && … Then run the job again.
```

The message ends with one command for the owner of the organization: it
reads `PUB_INSTALL`, adds the pair of the repository's id and its
`owner/repo`, writes the value back with `gh api -X PATCH
orgs/octolab/actions/variables/PUB_INSTALL`, which keeps the repositories
the variable is shared with, and reads it again to show the id is there.
One owner edits the variable at a time. Then rerun the failed job, `gh run
rerun <run-id> --failed`. When the catalog sees no `PUB_INSTALL`, the
message has two commands: one shares an existing variable with the catalog
too, the other creates the variable with the first repository, shared with
the catalog alone, and fails when the variable exists.

```text
PUB_INSTALL: a key is not a repository id; the gate is {"<repository id>": "owner/repo"}
```

The variable is of the form before v0.4.0, with installer names as keys,
or broken: the owner rewrites it as repository id to `owner/repo`, one key
per repository. The message never shows the value.

```text
<name> is held by <owner/repo> (repository <id>) in ownership.yml; choose another name, or a maintainer moves the line
```

The name is another repository's in the catalog's `ownership.yml`: set the
`name` input to another name. A name moves to another repository only when
a maintainer of the catalog moves or removes its line, after taking the
record and the history out (`revoke.mjs`).

```text
ownership.yml is missing; every showcase holds its names in it
```

The catalog holds no `ownership.yml` yet: its owner seeds it from the
records, one line per name, before this version publishes there.

The catalog must belong to an organization: the gate is an organization
variable. The job runs on a Linux or macOS runner that can download from
github.com, where `cue` has pinned builds.

```text
octolab/install: the token cannot read the organization variables shared with it (403); …
```

is not a refusal of the tool but of the token: give the Releaser App the
repository permission Variables: read, accept it on the installation, and
mint the token without `permission-*` inputs.

## 🧭 What the installer does

```text
Usage: curl -sSf URL | sh -s -- [-b bindir] [-d] [-x] [tag]
  URL the address this script is served at
  -b  installation directory, ${BINDIR} or ./bin by default
  -d  debug logging
  -x  trace every command
  -h  this help
  tag a release tag from <since> on, or latest: the latest release by default
```

It is POSIX `sh` (dash, bash, busybox, macOS), runs only once fully
downloaded, and:

1. refuses a tag before `since` with where the older releases are;
2. detects the platform with `uname`: `linux/amd64`, `darwin/arm64`,
   `linux/armv7`, …, and `windows/amd64` under MSYS or Cygwin (mapped, not
   exercised by ci); an armv7 machine takes an armv6 build, a Mac a
   universal one (`darwin/all`);
3. resolves the tag on github.com, the latest release by default;
4. downloads the archive and the checksums file with curl or wget, and
   verifies the archive's sha256 (or sha512) with `sha256sum`, `shasum` or
   `openssl`: a mismatch installs nothing;
5. unpacks `tar.gz`, `tar.xz`, `tar.zst`, `tar`, `zip`, `gz` or a bare
   binary, refusing an archive with a member outside its directory or with
   a link, a device or a fifo, and
   installs every binary of the archive into the directory, mode 0755; a
   binary that is a symbolic link, or lies under one, is refused.

The script ends in `{ main "$@"; }`: cut short anywhere, it runs nothing.
It names no address of its own.

The names come from the configuration, with the tag and the version
templated: it installs every release from `since` on, as long as the
project keeps its configuration, and so its archives, platforms and
checksums file, the same. A release that changes them starts a new range
with its own installer, which its release publishes; the catalog keeps the
previous one in `history/<name>/` for the releases of its layout.
`INSTALLER_GITHUB_URL` points it at a mirror of github.com.

## 🧑‍🔧 Render an installer

```bash
npx --yes github:octomation/install-action#v0.5.0 render \
  [--dist DIR | --release TAG [--config PATH] | --config FILE --tag TAG] \
  [--repository OWNER/NAME] [--name NAME] [--ids ID,...] [--since TAG] [--output FILE]
```

prints the installer of a GoReleaser run's `dist` directory (default
`dist`, a snapshot too), of a published release, from the configuration at
the tag checked against its assets and checksums file, or a
preview of a configuration file with the defaults of GoReleaser v2.20.3,
compared with nothing. `--repository` defaults to `GITHUB_REPOSITORY`, then
to the `origin` remote; `GITHUB_TOKEN`, if set, reads the release. Exit
codes: 0 done, 1 refused, 2 usage.

<p align="right">made with ❤️ for everyone by <a href="https://www.octolab.org/">OctoLab</a></p>
