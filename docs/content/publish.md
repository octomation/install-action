---
title: What the action does
description: The steps of a publication in order, what each one reads and checks, the configuration at the tag checked against the assets and checksums of the published release, the card from the repository, README.md and the icon, version-command, notice and the links of the other hubs, the showcase's hugs.json and the gate of the catalog in PUB_INSTALL, the holder of a name in ownership.yml, the action's own directories in the catalog, the decision its record leads to, since and the layout, the history of versions, the check before the commit, a race on main, a dry run, the log and the step summary.
---

# What the action does

A run of `command: publish` goes through the steps below. Each can end the
run: successfully when there is nothing to do, with a failure when
publishing would break a rule. Only the last one writes: one commit in the
action’s own directories of the catalog, `catalog/<name>/` and
`history/<name>/`, with the line of the name in `ownership.yml` when the
publication claims it. In a publisher's workflow it is the job `install` of
`.github/workflows/cd.hub.yml`, which [the skill](/hubs/#the-skill) writes.

## 1. The inputs

The action checks its inputs: `token` and `catalog-repository` are
required; the tag is the input `tag`, and an empty one is the latest stable
release of the repository (published, neither a draft nor a prerelease),
read through the API; `name` must be a valid catalog name, `since` a release tag no later than the tag, `dry-run` is
`true` or `false`. `dist` is refused: since v0.3.1 the model is the one of
`.goreleaser.yml` at the tag, checked against the release. A usage error
exits with code 2.

A prerelease tag, `vX.Y.Z-…`, ends here, successfully, as `skip`, with a
notice: the installer installs stable releases only. Any other tag that is
not `vX.Y.Z` is a usage error.

## 2. The release

With `github-token`, the workflow’s own token by default, the action reads
the GitHub release of the tag in the workflow’s repository:

- a release GitHub marks as a prerelease is a `skip` too, with a notice;
- a draft is a `skip` with a notice: publish it, then run the job again;
- a missing release fails: the job ran before GoReleaser published it.
  GitHub shows a draft only to a token that may push to the repository; to
  any other token a draft is a missing release.

Then it reads the project’s GoReleaser configuration at the tag through
the API: the first of `.goreleaser.yml`, `.goreleaser.yaml`,
`goreleaser.yml` and `goreleaser.yaml`, or the path of the `config` input.
It needs no checkout, no `dist` and no `release.include_meta`.

## 3. The release model

From the configuration the action makes the release model, with
GoReleaser’s defaults where the configuration says nothing: one archive per
platform (the most compatible build, `v1` of amd64, and the most portable
of several formats), its name with `${TAG}` and `${VERSION}` where the
configuration has `{{ .Tag }}` and `{{ .Version }}`, its format, its
binaries and the directory they are wrapped in, the checksums file and its
algorithm. [The release model](/model/) has every rule and every refusal.

Then it checks the model against what the release published:

- every archive of the model, and the checksums file, is an asset of the
  release;
- the sum of every archive is the one the release’s checksums file gives.
  For sha256 the action takes the asset’s `digest`, which GitHub computes
  on upload; otherwise, or without a digest, it downloads the asset and
  hashes it.

A difference refuses: the installer would download a file the release
doesn’t have, or one whose sum it would refuse. The assets are downloaded
through the API; the token never reaches the storage the API redirects to.

With the input `since`, the action checks the project’s word too: `since`
must be a published stable release, and every stable release from it to
the tag must have every file the installer would ask for. See
[since](#since-how-far-back-an-installer-goes).

## 4. The repository and the record

With `github-token`, the action reads the workflow’s repository on GitHub,
`GET repos/<owner>/<repo>`: its id, which must be the workflow’s
`GITHUB_REPOSITORY_ID`, its description, homepage, topics, license, and
whether it is archived or a fork. It reads the commit the tag points to,
the record’s `sha`. At the tag it reads two files of
the project, `README.md` and `docs/public/icon.svg`; of the release, its
name and its publication time.

From them it builds the record of the installer, `catalog/<name>/index.json`,
`#InstallRecord` of the Hugs contract 1: the common core of the hubs, then
the fields of this channel, and no address or command.
[The record](/reference/#the-record) lists every field:

- `sha` is the commit of the tag, `published_at` and `links.release` the
  release’s, and `slogan` its title `<tag> — Slogan.` less the tag and the
  period;
- `project.emoji` and `project.about` come from the description,
  `<emoji> <text>`, `project.url` from the homepage when it is an https
  URL, `kind`, `theme`, `family` and `status` from the topics `kind--…`,
  `theme--…`, `family--…` and `status--…`, `license` from the license GitHub
  detects;
- the optional [series and guides](/hubs/#series-and-guides) come from
  the `series--<slug>` topic within the family and `.github/hugs.json`
  at the tagged commit;
- `project.title` and `project.description` are the heading `# Name` of
  `README.md` and the paragraph under it;
- `icon` is `icon.svg` when `docs/public/icon.svg` is one a hub takes: the
  file goes beside the record, in the same commit;
- `version_command` and `notice` are the inputs, below;
- `written_by` is this action and its version;
- `neighbors` is the input `links`, the refs of the other channels of the
  release, checked one by one with `#Neighbor`, less the ref to this
  catalog; links that are not a JSON array, a ref that does not pass, or
  two refs of one type into one showcase refuse the run; empty input is
  `[]`. See [Links and neighbors](/hubs/#links-and-neighbors).

A value the project declares wrongly, such as two `kind--` topics, an
invalid value of an axis or an icon with a script, is `null` with a
warning; a value only missing or too long, such as no `kind--` topic or a
README paragraph over 400 characters, is a warning too. A `kind` that
contradicts the channel, `kind--service` without a `service` block under
`brews` of the configuration or such a block with another kind, keeps the
declared kind, with a warning. An invalid series or guide declaration
stops publication before anything is written. `command: check` catches
these errors in the working copy before the tag. [The hubs](/hubs/) lists
what a project prepares.

**`version-command`**, when set, must be one of the binaries with plain
arguments, `maintainer version`; otherwise the record gets `null`, with a
warning. Since v0.3.1 `publish` runs no binary of the release: the step
holds the catalog token, and the command is written as given. It is run
only by the check on a snapshot build in `dist` (`preview --path . --dist
dist` before the tag), which refuses a command that prints no version.

**`notice`** is one line of at most 200 characters, no white space at its
edges and no two spaces in a row; another value writes `null`, with a
warning.

Before anything is written, the record is checked with `cue vet -c -d
'#InstallRecord'` against the schema package the action ships in
`dist/schema/hugs/`. The action runs `cue` v0.18.0: the runner’s own when it
is that version, else the release archive from GitHub, checked against its
pinned sha256. A record the schema refuses fails the run: it is a bug of
the action, or a value it should have refused earlier.

## 5. The showcase and the gate

The catalog is a showcase of the Hugs contract: the action reads its
`hugs.json` at the head of `main` first, and refuses a catalog without it,
one of a type other than `install`, or one that accepts a lower contract
than the one this action writes; nothing is written, and the catalog's
owner fixes it ([The showcase](/reference/#the-showcase)).

The catalog takes installers only from the repositories its owner admits.
With `token`, the action reads the organization variables shared with the
catalog (`GET repos/<catalog>/actions/organization-variables`, which needs
the App’s Variables: read) and takes `PUB_INSTALL`, a JSON object of
repository id to `owner/repo`:

```json
{"325270885": "octomation/maintainer"}
```

The repository that runs the release is admitted when its id is a key. That
is the whole check: one key admits every installer of the repository, and
the gate holds no names. The value names the repository for the reader and
decides nothing: the id survives a rename or a transfer, and a value that is
not the caller’s current `owner/repo` is a warning with the command that
updates it. Every other answer refuses, before anything is written, and the
job can be rerun once the cause is fixed:

- the variable has no such id: the error ends with the one command that
  adds the pair (see [Troubleshooting](/troubleshooting/#the-gate));
- the catalog has no `PUB_INSTALL` shared with it: the error has two
  commands, one that shares the organization's `PUB_INSTALL` with the
  catalog, and one that creates it with the first pair when there is none;
- the value is not JSON, not an object, has a key that is not a repository
  id (the form before v0.4.0, installer names, included) or a value that is
  not an `owner/repo` string: a fixed message with the form, that never
  shows the value;
- the token may not read the variables, a 401 or a 403: the error names the
  permission and the mint step to fix;
- a 404: the catalog must belong to an organization, with the App
  installed on it;
- any other failure of the API: run the job again.

The log names the decision only, never the variable’s value. The variable
is shared with the catalog repository alone, `visibility: selected`; its
form follows `PUB_CHANGELOG` of
[octomation/changelog-action](https://github.com/octomation/changelog-action).
The gate states the owner’s intent and stops mistakes; it is not a
boundary: anyone who can mint a token for the catalog writes past it.

The gate is read at the head of `main` the commit will be made on, and
again on every attempt of the commit.

An installer name belongs to one repository, the one its line of
[`ownership.yml`](#ownershipyml) gives: next the action reads that file at
the same head, and a name of another repository is refused.

## ownership.yml

The catalog holds its installer names in `ownership.yml` at its root, in
git history like `CODEOWNERS`: one line per name, the repository it
belongs to by id, and its `owner/repo` for the people who read it.

```yaml
indexit: {"1230552290": "octopot/indexit"}
maintainer: {"325270885": "octomation/maintainer"}
```

The form is strict: one line per name, sorted bytewise by name, each name
once; nothing else, no comments, blank lines or indentation; LF line ends
and a final newline. The name is written bare, by the rule of the `name`
input; the id is a positive integer in quotes; the label is `owner/repo`.
An empty file holds no names. It is valid YAML, but every action of the
line reads it by this line grammar. The id decides; the label decides
nothing. One repository may hold several names.

Who writes it:

- the first publication of a name claims it: the action adds its line,
  sorted, in the same commit as the record, with a notice;
- a maintainer reserves a name by adding its line by hand, before any
  record; a line without records is a reservation, and the check passes
  it;
- only removing the line frees a name, a maintainer’s commit. A revoke
  deletes the record and the history and leaves the line: the name stays
  the repository’s.

On each attempt, at the head of `main` the commit is built on, after the
gate:

| `ownership.yml` | Decision |
|:--|:--|
| missing, or a line that does not parse | failure, with the message of the check; nothing is written |
| a line of the name with another repository id | failure: the name is held by that repository; choose another `name`, or a maintainer moves the line |
| a line of the name with this repository id | the publication goes on; a label that is not the repository’s current `owner/repo` is written again in the same commit, with a notice |
| no line of the name, no records of it | the publication claims the name: its line goes into the same commit |
| no line of the name, a record or a file of the history of another repository id | failure: the catalog is inconsistent, a maintainer adds the line or removes the records |
| no line of the name, files of which none gives a repository id | failure: the catalog fails closed, a maintainer adds the line or removes the files |

A record or a file of the history of another repository id than the line
refuses too: the action never replaces another repository’s record or
history. The gate `PUB_INSTALL` admits publishers by their id and never
reads `ownership.yml`; the file holds names and never admits anyone.
[`install-action check`](/reference/#the-check) holds the catalog to it:
the file is there and parses, every name with records has a line, and
every record and file of the history is of the id of its line.

The check of a publisher sees the same before the release:
`command: check` with `catalog-repository` (the area the skill writes into
the CI), or `install-action preview --catalog-repository`, reads the
catalog’s file, public without a token, else through the API with the
token it has, and says one of:

- `<name>: yours`;
- `<name>: free, claimed by the first publication; a maintainer can reserve it now`;
- `<name>: held by <owner/repo> (repository <id>)`, a refusal;
- `<catalog>: ownership.yml is missing; every showcase holds its names in
  it` and `not checked: ownership.yml of <catalog> is not readable`: each a
  warning titled `ownership.yml`, in `Needs attention`, never passed
  silently; a file that does not parse is a refusal.

## 6. The action’s directories

Besides `hugs.json` and `ownership.yml`, the action reads the catalog’s
`main` in two places only, its own directories `catalog/<name>/` and
`history/<name>/`, and decides from the
record it finds in the first. The pair is
whole when the directory holds `index.json` and `install.sh`, and
`icon.svg` exactly when the record names it, the record passes the schema,
and the installer agrees with it, as
[`install-action check`](/reference/#the-check) says.

| State of `catalog/<name>/` | Decision |
|:--|:--|
| empty | `publish`: writes the installer and the record |
| a record, or a file of the history, of another repository id than the line of the name | failure: the catalog is inconsistent; a maintainer fixes the record or the line ([ownership.yml](#ownershipyml)) |
| a record that is not readable, the line of the name this repository’s | `publish`: replaces what is there, with a notice |
| a whole pair of a newer release | `history`: writes the file of this version into `history/<name>/`, or nothing when it is there; the record stays |
| a whole pair of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| the bytes this run would write, and the version file | `unchanged`: success, nothing written |
| a pair of this release or an older one, by this or an older version | `publish`: writes what differs, the version file too |
| a pair that is not whole, of this release or an older one | `publish`: writes it again, with a warning |
| a pair that is not whole, of a newer release | failure: rerun the release of that tag |

A publication deletes every other file of the two directories in the same
commit: they hold the files the contract names and nothing else. Besides
them, the action writes `ownership.yml` alone, and never reads or writes
another path of the catalog.

A publication of the record’s own tag, by hand from the `Hubs` workflow,
reads the repository and the release again and rewrites the record with
what they say now: the description, the topics, the website, the release
title. The installer stays the same bytes, and so do `listed_at` and `sha`
of the version file. Nothing else updates a record: the catalog does not
follow the repositories.

“The same bytes” is exact, for the installer and for the record: the
installer depends on the release, the repository, the name, `since` and the
action version, the record also on what the repository says (its
description, homepage, topics, license), on `README.md` and the icon at
the tag, the release’s title and the inputs `version-command` and
`notice`, and neither on the time of the run, so a rerun of the same
release by the same action renders the same files. A new action version
changes the `# generator:` line and the record’s `written_by`, and with them
the bytes: the next run writes the pair again, even of the same release.
The reverse doesn’t happen: a rerun of the release with an older pin of the
action leaves the newer action’s pair in place, with the notice
`catalog/<name> holds the installer of <tag> by <written_by>, newer than <written_by>; nothing to do`.
Versions compare by the `@vX.Y.Z` of the record’s `written_by` and of the
running action, which is the `version` of its `package.json` whatever ref
`uses:` pins, a tag, a commit or a branch.

“Older” and “newer” compare `vX.Y.Z` as numbers. A patch of an older line,
`v1.4.3` after `v2.0.0`, never takes the name from the newest release.

## Since: how far back an installer goes

One installer installs every release of one layout: the same archive name
per platform, format, binaries, wrapping directory, checksums file and
algorithm, up to the version in the names. The record holds `layout`, the
sha256 of the model with the version taken out, and `since`, the oldest
release the installer is said to install, never later than `tag`. The
installer holds `since` too, and answers an older tag with
`this installer installs <name> from <since>; older releases are at <releases URL>`.

What the action has seen is a publication: the release it checked. The range is built forward, never guessed backward:

- **Without the input `since`**, a publication keeps the `since` of the
  record it replaces when that record is whole, of this repository and of
  the same layout, and no stable release of the project lies between the
  two tags; a rerun of the same tag keeps it too. Otherwise `since` is this
  tag, with a warning when that is later than before: a release in between
  was never seen, or the layout changed.
- **The input `since`** is the project’s word, and, when set, is the value.
  The action refuses it when it is later than the tag, when it is not a
  published stable release, when a stable release from it to the tag lacks
  a file the installer would ask for, and when the record it replaces is of
  another layout and not older than the claim.
- **A late publication** of an older release, under a record of a newer
  tag, is a `history`, which lists it in the history; but when its layout
  differs from the record’s and it is not older than the record’s
  `since`, the range is wrong about it:
  the run writes nothing and fails with
  `the installer of <tag> says it installs from <since>, and <this tag> is of another layout: set the input since to <tag>, or to a release after <this tag> that you vouch for, and publish <tag> again`.
  Only an explicit claim repairs the range: set `since` in the areas of
  `cd.hub.yml` (`connect.mjs --since <tag>`) and publish the newer tag
  again from the `Hubs` workflow.

`since` is the project’s side of the contract: it keeps its GoReleaser
configuration uniform, and the action records its word and notices a
break. [The release model](/model/#the-projects-side) says why.

## The history

Each publication writes the file of its version,
`history/<name>/<tag>.json`, in the same commit: the release, its commit,
its platforms and layout, when it came into the catalog, and the installer
that installs it, `catalog/<name>/install.sh` while the version has the
layout of the record and is not older than its `since`, else
`history/<name>/install.<layout>.sh`. When a release changes the layout,
the previous installer is kept there for the versions the new one doesn’t
install, and an installer no version uses is deleted. A file of another
repository id is never replaced: the run is refused before
([ownership.yml](#ownershipyml)).

An older tag, published after a newer one, writes only its version file,
and the installer of its layout when no saved one installs it, in a
commit `chore(<name>): list <tag>`; the decision is `history`. A version
file of the same tag with another `sha` is a refusal: a tag is never
moved. [The hubs](/hubs/#the-history) has the rest.

## 7. The check and the commit

Before the commit, the action runs `install-action check` on its two
directories as the commit would leave them: the same functions a catalog runs before its deploy, the version
files by `#InstallVersion` too. A directory that would fail the catalog’s check
fails the run instead, and nothing is written.

The commit is made with GraphQL `createCommitOnBranch` on `main`, from the
head the action read, so GitHub signs it as the token’s App:

```text
chore(maintainer): install v0.6.1

Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
Source: octomation/maintainer@acd39335fdb77d82c4f33dac6fac945d98dfd9fe
Publisher: octomation/install-action@v0.4.1
```

It adds `catalog/<name>/index.json`, `catalog/<name>/install.sh` and, when
the record names it, `catalog/<name>/icon.svg`, and
`history/<name>/<tag>.json`, those of them that change, and
`ownership.yml` when the publication claims the name or writes its label
again, and deletes any other file of the two directories; no branch, no
tag. There is one current
installer and one record per name, and each publication of a newer
release rewrites them; the history keeps a small file per version and an
installer per earlier layout. An older tag gives the headline
`chore(<name>): list <tag>`.

The commit in `Source:` is the commit the tag points to on GitHub, the
record’s `sha`. By the `Source:` and
`Publisher:` trailers the catalog tells a publication from a commit that
went around the action. Where the catalog serves the installer, and how it
deploys, is the catalog’s own business.

## When main moves

Another project may publish its installer between the read and the write.
The commit names the head it was built on, so GitHub refuses it when `main`
has moved; the action then reads the gate, `ownership.yml` and its
directory again and decides again, in up to five attempts with a growing pause. After five
attempts the job fails: run it again.

## A dry run

With `dry-run: true` the action does all of the above but the commit: it
reads the release, the configuration, the repository, the gate and its
directories, builds and checks the record, runs the check, decides, and
logs the installer, the record and the version file as diffs against the
files in the catalog. The
decision is the one a real run would take, a refusal of the gate included;
`changed` is `false`, `catalog-commit` is empty for a `publish` and a
`history`, and the
step summary says `(dry run)`.

## The log and the summary

The log has one line for the release, the gate’s decision, the notices and
warnings of the directory and of `since`, the installer and the record as
diffs against the catalog’s files, the files it deletes, the commit it
wrote, and the decision:

```text
octomation/maintainer v0.6.1 → octolab/install catalog/maintainer: 4 platform(s), darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
octolab/install admits octomation/maintainer (repository 325270885)
catalog/maintainer/index.json:
+ {
+   "schema": 1,
+   "profile": "published",
…
catalog/maintainer/install.sh:
+ #!/bin/sh
+ # Installs maintainer from the GitHub releases of octomation/maintainer.
…
history/maintainer/v0.6.1.json:
+ {
+   "schema": 1,
…
published https://github.com/octolab/install/commit/3b8e0c4…
decision: publish
```

A rerun of the same release logs
`catalog/maintainer already holds this installer and its record, and history/maintainer its version`
instead of the diffs. A warning, such as a description without an emoji or
two `kind--` topics, is a `::warning title=install-action::` annotation of
the job, `title=PUB_INSTALL` for the gate; see
[where warnings show](/troubleshooting/#where-warnings-show).

The step summary starts with the block `Needs attention`, one bullet per
warning, when the run has any; then one table under the catalog
repository’s name: the installer’s path, the release, the decision and the
platforms. [Inputs and outputs](/reference/#outputs) lists
the step outputs.

## Prereleases and the latest release

The catalog installs stable releases only, and the installer installs the
latest release by default: GitHub’s latest, which is never a prerelease or a
draft. A prerelease or a draft is a `skip`, by its tag or by GitHub’s
mark: a notice, a green job, and nothing written; `link` gives no link for
it either (`decision: none`). The
installer still installs a
prerelease when its tag is given, `sh -s -- v1.3.0-rc.1`, if it is not
before `since` and the release has the same file names.
