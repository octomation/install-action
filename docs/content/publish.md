---
title: What the action does
description: The steps of a publication in order, what each one reads and checks, the configuration and its witness, the gate of the catalog in PUB_INSTALL, the action's own directory in the catalog, the decision its record leads to, since and the layout, the check before the commit, a race on main, a dry run, the log and the step summary.
---

# What the action does

A run of `command: publish` goes through the steps below. Each can end the
run: successfully when there is nothing to do, with a failure when
publishing would break a rule. Only the last one writes: one commit in the
action’s own directory of the catalog, `catalog/<name>/`.

## 1. The inputs

The action checks its inputs: `token`, `catalog-repository` and
`source-tag` are required, `name` must be a valid catalog name, `since` a
release tag no later than `source-tag`, `dry-run` is `true` or `false`, and
`config` goes without `dist`. A usage error exits with code 2.

A prerelease tag, `vX.Y.Z-…`, ends here, successfully, as `skip`, with a
notice: the installer installs stable releases only. Any other tag that is
not `vX.Y.Z` is a usage error.

## 2. The release

With `github-token`, the workflow’s own token by default, the action reads
the GitHub release of `source-tag` in the workflow’s repository:

- a release GitHub marks as a prerelease is a `skip` too, with a notice;
- a draft fails: publish it first;
- a missing release fails: the job ran before GoReleaser published it.

Then it reads the project’s GoReleaser configuration and the witness of
what GoReleaser built:

- with the `dist` input, `config.yaml`, `metadata.json` and
  `artifacts.json` from that directory;
- without it, the configuration of the repository at the tag, `.goreleaser.yml`
  or the path of the `config` input, and `metadata.json` and
  `artifacts.json` among the release’s assets, which
  `release.include_meta: true` uploads.

The release assets are downloaded through the API; the token never reaches
the storage the API redirects to.

## 3. The release model

From the configuration the action makes the release model, with
GoReleaser’s defaults where the configuration says nothing: one archive per
platform (the most compatible build, `v1` of amd64, and the most portable
of several formats), its name with `${TAG}` and `${VERSION}` where the
configuration has `{{ .Tag }}` and `{{ .Version }}`, its format, its
binaries and the directory they are wrapped in, the checksums file and its
algorithm. It compares the model with what GoReleaser built, whole and
both ways, and refuses at the first difference.
[The release model](/model/) has every rule and every refusal.

Two more checks tie the model to the release:

- `metadata.json` must be of `source-tag`, not of another release;
- every file the installer of this release would download, the archives and
  the checksums file, must be an asset of the release.

With the input `since`, the action checks the project’s word too: `since`
must be a published stable release, and every stable release from it to
`source-tag` must have every file the installer would ask for. See
[since](#since-how-far-back-an-installer-goes).

## 4. The repository and the record

With `github-token`, the action reads the workflow’s repository on GitHub,
`GET repos/<owner>/<repo>`: its id, which must be the workflow’s
`GITHUB_REPOSITORY_ID`, its description and its homepage.

From the release and the repository it builds the record of the installer,
`catalog/<name>/index.json`: the name, the project’s card, the repository
and its id, the tag, `since`, the released commit, the release’s
publication time, the platforms, the commands it installs, the checksum
algorithm, the layout, the installer’s file, the release’s link and the
publisher, `octomation/install-action@vX.Y.Z`.
[The record](/reference/#the-record) lists every field.

The card is the repository’s description on GitHub, `<emoji> <text>`, and
its homepage when it is an https URL with a host. A description without an
emoji gives the text alone; an emoji or a homepage the schema doesn’t take
is left out with a warning; no description or homepage is `null`. Nothing
is read from the project’s files but its GoReleaser configuration.
`project.title`, the project’s name for people where it differs from the
installer’s name, is `null` until an input fills it, so the next
publication writes `null` over a title written by hand into a record of the
action.

Before anything is written, the record is checked with `cue vet -c -d
'#Record'` against `schema/install.cue`, the schema the action ships. The
action runs `cue` v0.18.0: the runner’s own when it is that version, else
the release archive from GitHub, checked against its pinned sha256. A
record the schema refuses fails the run: it is a bug of the action, or a
value it should have refused earlier.

## 5. The gate

The catalog publishes only what its owner admits. With `token`, the action
reads the organization variables shared with the catalog
(`GET repos/<catalog>/actions/organization-variables`, which needs the
App’s Variables: read) and takes `PUB_INSTALL`, a JSON object of installer
name to repository id:

```json
{"maintainer": 325270885}
```

The name is admitted when it maps to the id of the repository that runs
the release. The id survives a rename or a transfer: a moved repository
stays admitted under its name. Every other answer refuses, before anything
is written, and the job can be rerun once the cause is fixed:

- the variable has no such name: the error ends with the one command that
  adds the pair (see [Troubleshooting](/troubleshooting/#the-gate));
- the name maps to another id: the name belongs to another repository; set
  the `name` input to another name, or the owner moves the name;
- the catalog has no `PUB_INSTALL` shared with it: the error has two
  commands, one that shares the organization's `PUB_INSTALL` with the
  catalog, and one that creates it with the first pair when there is none;
- the value is not JSON, not an object, or holds something that is not a
  repository id: a fixed message that never shows the value;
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

## 6. The action’s directory

The action reads the catalog’s `main` in one place only, its own directory
`catalog/<name>/`, and decides from the record it finds there. The pair is
whole when the directory holds exactly `index.json` and `install.sh`, the
record passes the schema, and the installer agrees with it, as
[`install-action check`](/reference/#the-check) says.

| State of `catalog/<name>/` | Decision |
|:--|:--|
| empty | `publish`: writes the installer and the record |
| a record of another repository id, or none readable | `publish`: replaces what is there, with a notice: the gate gave the name to this repository |
| a whole pair of a newer release | `backport`: success, a notice, nothing written |
| a whole pair of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| the bytes this run would write | `unchanged`: success, nothing written |
| a pair of this release or an older one, by this or an older version | `publish`: writes what differs |
| a pair that is not whole, of this release or an older one | `publish`: writes it again, with a warning |
| a pair that is not whole, of a newer release | failure: rerun the release of that tag |

A publication deletes every other file of the directory in the same
commit: the directory holds the two files the contract names and nothing
else. The action never reads or writes another path of the catalog.

“The same bytes” is exact, for the installer and for the record: the
installer depends on the release, the repository, the name, `since` and the
action version, the record also on the repository’s description and
homepage, and neither on the time of the run, so a rerun of the same
release by the same action renders the same files. A new action version
changes the `# generator:` line and the record’s `publisher`, and with them
the bytes: the next run writes the pair again, even of the same release.
The reverse doesn’t happen: a rerun of the release with an older pin of the
action leaves the newer action’s pair in place, with the notice
`catalog/<name> holds the installer of <tag> by <publisher>, newer than <publisher>; nothing to do`.
Versions compare by the `@vX.Y.Z` of the record’s `publisher` and of the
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

What the action has seen is a publication: the witness of that one
release. The range is built forward, never guessed backward:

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
  tag, is a `backport`; but when its layout differs from the record’s and
  it is not older than the record’s `since`, the range is wrong about it:
  the run writes nothing and fails with
  `the installer of <tag> says it installs from <since>, and <this tag> is of another layout: set the input since to <tag>, or to a release after <this tag> that you vouch for, and publish <tag> again`.
  Only an explicit claim repairs the range: a dispatch of the newer tag
  with `since`, from a workflow that has the input.

`since` is the project’s side of the contract: it keeps its GoReleaser
configuration uniform, and the action records its word and notices a
break. [The release model](/model/#the-projects-side) says why.

## 7. The check and the commit

Before the commit, the action runs `install-action check` on its directory
as the commit would leave it, with the `PUB_INSTALL` it read: the same
functions a catalog runs before its deploy. A directory that would fail
the catalog’s check fails the run instead, and nothing is written.

The commit is made with GraphQL `createCommitOnBranch` on `main`, from the
head the action read, so GitHub signs it as the token’s App:

```text
chore(maintainer): install v0.6.1

Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
Source: octomation/maintainer@acd39335fdb77d82c4f33dac6fac945d98dfd9fe
Publisher: octomation/install-action@v0.3.0
```

It adds `catalog/<name>/index.json` and `catalog/<name>/install.sh`, those
of the two that change, and deletes any other file of the directory; no
branch, no tag. There is one installer and one record per name, and each
publication rewrites them: the catalog keeps no copy per release.

The commit in `Source:` is the one in `metadata.json`, or the commit of the
tag on GitHub when `metadata.json` has no full hash. By the `Source:` and
`Publisher:` trailers the catalog tells a publication from a commit that
went around the action. Where the catalog serves the installer, and how it
deploys, is the catalog’s own business.

## When main moves

Another project may publish its installer between the read and the write.
The commit names the head it was built on, so GitHub refuses it when `main`
has moved; the action then reads the gate and its directory again and
decides again, in up to five attempts with a growing pause. After five
attempts the job fails: run it again.

## A dry run

With `dry-run: true` the action does all of the above but the commit: it
reads the release, the configuration, the repository, the gate and its
directory, builds and checks the record, runs the check, decides, and logs
the installer and the record as diffs against the files in the catalog. The
decision is the one a real run would take, a refusal of the gate included;
`changed` is `false`, `catalog-commit` is empty for a `publish`, and the
step summary says `(dry run)`.

## The log and the summary

The log has one line for the release, the gate’s decision, the notices and
warnings of the directory and of `since`, the installer and the record as
diffs against the catalog’s files, the files it deletes, the commit it
wrote, and the decision:

```text
octomation/maintainer v0.6.1 → octolab/install catalog/maintainer: 4 platform(s), darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
octolab/install admits maintainer from octomation/maintainer (repository 325270885)
catalog/maintainer/index.json:
+ {
+   "schema": 1,
+   "name": "maintainer",
…
catalog/maintainer/install.sh:
+ #!/bin/sh
+ # Installs maintainer from the GitHub releases of octomation/maintainer.
…
published https://github.com/octolab/install/commit/3b8e0c4…
decision: publish
```

A rerun of the same release logs
`catalog/maintainer already holds this installer and its record` instead
of the diffs. A warning, such as an emoji of the description the schema
doesn’t take, is a `::warning::` annotation of the job.

The step summary is one table under the catalog repository’s name: the
installer’s path, the release, the decision and the platforms. [Inputs and outputs](/reference/#outputs) lists
the step outputs.

## Prereleases and the latest release

The catalog installs stable releases only, and the installer installs the
latest release by default: GitHub’s latest, which is never a prerelease or a
draft. A prerelease is skipped twice over: by the job’s `if`, and by the
action, by its tag or by GitHub’s mark. The installer still installs a
prerelease when its tag is given, `sh -s -- v1.3.0-rc.1`, if it is not
before `since` and the release has the same file names.
