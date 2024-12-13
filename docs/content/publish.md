---
title: What the action does
description: The steps of a publication in order, what each one reads and checks, the gate of the catalog in PUB_INSTALL, the record and its schema, the decision the state of the catalog leads to, the commit it writes, a race on main, a dry run, the log and the step summary.
---

# What the action does

A run of `command: publish` goes through six steps. Each can end the run:
successfully when there is nothing to do, with a failure when publishing
would break a rule. Only the last one writes: one commit with the installer
and its record.

## 1. The inputs

The action checks its inputs: `token`, `catalog-repository` and
`source-tag` are required, `name` must be a valid catalog name,
`dry-run` is `true` or `false`. A usage error exits with code 2.

A prerelease tag, `vX.Y.Z-…`, ends here, successfully, as `skip`, with a
notice: the installer installs stable releases only. Any other tag that is
not `vX.Y.Z` is a usage error.

## 2. The release

With `token`, the action first reads the catalog repository on GitHub,
`GET repos/<catalog>`: its website (Settings → About → Website) is the site
that serves `dist/`, and the installer’s URL is `<website><name>`. A
website that is empty gives a notice, one that is not a plain https URL
(letters, digits and `._~:/%+-` only) a warning, and in both cases the URL
is the raw file on GitHub, `https://raw.githubusercontent.com/<catalog>/main/dist/<name>`.
The catalog owns its address; the workflow never names it.

With `github-token`, the workflow’s own token by default, the action reads
the GitHub release of `source-tag` in the workflow’s repository:

- a release GitHub marks as a prerelease is a `skip` too, with a notice;
- a draft fails: publish it first;
- a missing release fails: the job ran before GoReleaser published it.

Then it reads GoReleaser’s `metadata.json` and `artifacts.json`: from the
release, where `release.include_meta: true` uploads them, or from the
directory of the `dist` input. The release assets are downloaded through the
API; the token never reaches the storage the API redirects to.

## 3. The release model

From the two files the action builds the release model: one archive per
platform (the most compatible build, `v1` of amd64, and the most portable of
several formats), its name with the tag and the version replaced by `${TAG}` and
`${VERSION}`, its format, its binaries and the directory they are wrapped in,
the checksums file and its algorithm. [The release model](/model/) has every
rule and every refusal.

Two checks tie the model to the release:

- `metadata.json` must be of `source-tag`, not of another release;
- every file the installer of this release would download, the archives and
  the checksums file, must be an asset of the release.

The installer is rendered from the model, the repository, the name, its URL
and the action version. The URL is the one read from the catalog’s
website in step 2; the installer prints it in its usage.

## 4. The gate

The catalog publishes only what its owner admits. With `github-token`, the
action reads the workflow’s repository on GitHub, `GET repos/<owner>/<repo>`:
its id, which must be the workflow’s `GITHUB_REPOSITORY_ID`, its
description and its homepage. With `token`, it reads the organization
variables shared with the catalog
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

## 5. The record

The action builds the record of the installer, `catalog/<name>/index.json`,
from the release and the repository: the name, the project’s card, the
repository and its id, the tag, the released commit, the release’s
publication time, the platforms, the commands it installs, the script’s
path, the release’s link and the publisher,
`octomation/install-action@vX.Y.Z`. [The record](/reference/#the-record)
lists every field.

The card is the repository’s description on GitHub, `<emoji> <text>`, and
its homepage when it is a plain https URL. A description without an emoji
gives the text alone; an emoji or a homepage the schema doesn’t take is
left out with a warning; no description or homepage is `null`. Nothing is read from the project’s
files.

Before anything is written, the record is checked with `cue vet -c -d
'#Record'` against `schema/install.cue`, the schema the action ships. The
action runs `cue` v0.18.0: the runner’s own when it is that version, else
the release archive from GitHub, checked against its pinned sha256. A
record the schema refuses fails the run: it is a bug of the action, or a
value it should have refused earlier.

## 6. The catalog

The action reads `dist/<name>` and `catalog/<name>/index.json` on the
catalog’s `main` and decides:

| State of the catalog | Decision |
|:--|:--|
| no `dist/<name>` | `publish`: writes the installer and the record |
| the same bytes, and the same record | `unchanged`: success, nothing written |
| an installer of an older release, or of this one by an older action version (or one whose `# generator:` has no version) | `publish` |
| an installer of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| the same bytes, and another record, a record of another shape or none | `publish`: writes the record |
| an installer of a newer release | `backport`: success, a notice, nothing written |
| a godownloader script of the same repository | `publish`: replaces it |
| an installer or a godownloader script of another repository | failure: set `name`, or a maintainer moves it |
| any other file | failure: a maintainer has to look at it |

The action reads the owner of a file from its header: the `# source:` and
`# version:` lines of an installer it wrote, the `OWNER` and `REPO` of a
script godownloader generated. Repository names compare without regard to
case. A renamed or moved repository keeps the name: the record’s
`repository_id` is its id, or GitHub serves the installer’s old
`# source:` as the same repository, since it follows renames and
transfers. So an installer without a record, written by an earlier action,
moves with its repository too. A directory at `dist/<name>` or at the
record fails like any other file.

“The same bytes” is exact, for the installer and for the record: the
installer depends on the release, the repository, the name, the URL and the
action version, the record also on the repository’s description and
homepage, and neither on the time of the run, so a rerun of the same
release by the same action renders the same files. A new action
version changes the `# generator:` line, and with it the bytes: the next run
writes the installer again, even of the same release. The reverse doesn’t
happen: a rerun of the release with an older pin of the action leaves the
newer action’s installer in place, with the notice
`dist/<name> holds the installer of <tag> by <generator>, newer than <publisher>; nothing to do`,
and with it the newer action’s record.
Versions compare by the `@vX.Y.Z` of `# generator:` and of the running
action, which is the `version` of its `package.json` whatever ref `uses:`
pins, a tag, a commit or a branch; when the installer’s line has no
version, the run publishes.

“Older” and “newer” compare `vX.Y.Z` as numbers. A patch of an older line,
`v1.4.3` after `v2.0.0`, never takes the URL from the newest release.

## What a publication writes

One commit with `dist/<name>` and `catalog/<name>/index.json`, those of the
two that change; no branch, no tag. There is one installer and one record
per name, and each publication rewrites them: the catalog keeps no copy
per release.

The commit is made with GraphQL `createCommitOnBranch` on `main`, from the
head the action read, so GitHub signs it as the token’s App:

```text
chore(maintainer): install v0.6.1

Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
Source: octomation/maintainer@acd39335fdb77d82c4f33dac6fac945d98dfd9fe
Publisher: octomation/install-action@v0.2.0
```

The commit in `Source:` is the one in `metadata.json`, or the commit of the
tag on GitHub when `metadata.json` has no full hash. By the `Source:` and
`Publisher:` trailers the catalog tells a publication from a commit that
went around the action. The catalog’s own workflow deploys `dist/` to its
site on that push.

## When main moves

Another project may publish its installer between the read and the write.
The commit names the head it was built on, so GitHub refuses it when `main`
has moved; the action then reads the catalog again and decides again, in up
to five attempts with a growing pause. After five attempts the job fails:
run it again.

## A dry run

With `dry-run: true` the action does all of the above but the commit: it
reads the release, the repository, the gate and the catalog, builds and
checks the record, decides, and logs the installer and the record as diffs
against the files in the catalog. The decision is the one a real run would
take, a refusal of the gate included; `changed` is `false`,
`catalog-commit` is empty for a `publish`, and the step summary says
`(dry run)`.

## The log and the summary

The log has, in this order, the notice or the warning of a catalog without
a plain https website, the gate’s decision, one line for the release,
a line when the run replaces a godownloader script, the installer and the
record as diffs against the catalog’s files, the commit it wrote, and the
decision:

```text
octolab/install admits maintainer from octomation/maintainer (repository 325270885)
octomation/maintainer v0.6.1 → https://install.octolab.org/maintainer: 4 platform(s), darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
dist/maintainer is a godownloader script; replacing it
dist/maintainer:
  #!/bin/sh
+ # https://install.octolab.org/maintainer: installs maintainer from the GitHub releases of octomation/maintainer.
…
+ # source: octomation/maintainer
+ # version: v0.6.1
+ # generator: octomation/install-action@v0.2.0
- set -e
- # Code generated by godownloader on 2023-08-02T19:56:52Z. DO NOT EDIT.
…
catalog/maintainer/index.json:
+ {
+   "schema": 1,
+   "name": "maintainer",
…
published https://github.com/octolab/install/commit/3b8e0c4…
decision: publish
```

A rerun of the same release logs
`dist/maintainer already holds this installer, and catalog/maintainer/index.json its record`
instead of the diffs. A warning, such as an emoji of the description the
schema doesn’t take, is a `::warning::` annotation of the job.

The step summary is one table under the catalog repository’s name: the
installer’s URL, the release, the decision and the platforms. [Inputs and outputs](/reference/#outputs) lists
the step outputs.

## Prereleases and the latest release

The catalog installs stable releases only, and the installer installs the
latest release by default: GitHub’s latest, which is never a prerelease or a
draft. A prerelease is skipped twice over: by the job’s `if`, and by the
action, by its tag or by GitHub’s mark. The installer still installs a
prerelease when its tag is given: `sh -s -- v1.3.0-rc.1`, if the release has
the same file names.
