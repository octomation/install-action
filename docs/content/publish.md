---
title: What the action does
description: The steps of a publication in order, what each one reads and checks, the gate of the catalog, the tool's record, the decision the state of the catalog leads to, the commit and the tag it writes, a race on main, a dry run, the log and the step summary.
---

# What the action does

A run of `command: publish` goes through six steps. Each can end the run:
successfully when there is nothing to do, with a failure when publishing
would break a rule. Only the last one writes: one commit with the installer
and the tool’s record, and the tag of the version.

## 1. The inputs

The action checks its inputs: `token` and `source-tag` are required, `name`
must be a valid catalog name, `dry-run` is `true` or `false`. A usage error
exits with code 2.

A prerelease tag, `vX.Y.Z-…`, ends here, successfully, as `skip`, with a
notice: the installer installs stable releases only. Any other tag that is
not `vX.Y.Z` is a usage error.

## 2. The release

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

The installer is rendered here, from the model, the repository, the name and
the action version.

## 4. The gate

The catalog publishes only what its owner admits. With `token`, the action
reads the organization variables shared with the catalog
(`GET repos/octolab/install/actions/organization-variables`, which needs
the App’s Variables: read) and looks for the value `<name>=<owner>/<repo>`,
without regard to case:

- a variable holds it: the run goes on, and the log names the variable;
- none does: the run fails before anything is written, naming the variable
  `PUB_<NAME>` and the two commands that admit the repository (see
  [Troubleshooting](/troubleshooting/#the-gate));
- the token may not read them, a 401 or a 403: the run fails, naming the
  permission and the mint step to fix;
- the API doesn’t answer otherwise, with a 404, a rate limit or a network
  error: a warning, and the run goes on. An outage of the API is never a
  refusal.

The variable’s name is only a key; its value decides. One variable admits
one name of one repository, and is shared with every OctoLab hub that
publishes the tool: the tap, the skills catalog, the installers.

## 5. The record

With `github-token`, the action reads the tool’s card,
`.github/card.json`, at `source-tag`, and builds its record in the catalog,
`catalog/<name>/`:

- `index.json`: the card’s common fields (`title`, `emoji`, `tagline`,
  `summary`, `site`, `changelog`, `kind`, `status`), its `hubs.install`
  section as `hub` (`check`, `notice`, `upstream`), the repository and
  `publisher: octomation/install-action@vX.Y.Z`, written in the canonical
  form every hub reads;
- `icon.svg`: the card’s `icon`, if it passes its check: an SVG at most
  64 KiB, with no script, foreign object, event handler or link out of the
  file;
- `og.png`: the card’s `og`, if it passes its check: a PNG of at least
  600×315, at most 2 MiB.

A file that fails its check is left out with a warning, and the record says
it has none. No card, a card that is not JSON or one that breaks the
schema: a warning, and the installer goes without a record; a record
already in the catalog stays as it is. Versions and dates are not in the
record: the catalog reads them from the installer and the tags.

## 6. The catalog

The action reads `dist/<name>` on the catalog’s `main` and decides:

| State of the catalog | Decision |
|:--|:--|
| no `dist/<name>` | `publish`: writes the installer |
| the same bytes | `unchanged`: success, nothing written |
| an installer of an older release, or of this one by an older action version (or one whose `# generator:` has no version) | `publish` |
| an installer of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| the same bytes, and another record or none yet | `publish`: writes the record |
| an installer of a newer release | `backport`: success, a notice, nothing written |
| a godownloader script of the same repository | `publish`: replaces it |
| an installer or a godownloader script of another repository | failure: set `name`, or a maintainer moves it |
| any other file | failure: a maintainer has to look at it |

The action reads the owner of a file from its header: the `# source:` and
`# version:` lines of an installer it wrote, the `OWNER` and `REPO` of a
script godownloader generated. Repository names compare without regard to
case. A directory at `dist/<name>` fails like any other file.

“The same bytes” is exact, for the installer and for every file of the
record: the installer depends on the release, the repository, the name and
the action version, never on the time, so a rerun of the same release by the
same action renders the same script. A new action
version changes the `# generator:` line, and with it the bytes: the next run
writes the installer again, even of the same release. The reverse doesn’t
happen: a rerun of the release with an older pin of the action leaves the
newer action’s installer in place, with the notice
`dist/<name> holds the installer of <tag> by <generator>, newer than <publisher>; nothing to do`.
Versions compare by the `@vX.Y.Z` of `# generator:` and of the running
action, which is the `version` of its `package.json` whatever ref `uses:`
pins, a tag, a commit or a branch; when the installer’s line has no
version, the run publishes.

“Older” and “newer” compare `vX.Y.Z` as numbers. A patch of an older line,
`v1.4.3` after `v2.0.0`, never takes the URL from the newest release.

## What a publication writes

One commit with `dist/<name>` and the files of `catalog/<name>/` that
change, and one tag; no branch.

The commit is made with GraphQL `createCommitOnBranch` on `main`, from the
head the action read, so GitHub signs it as the token’s App:

```text
chore(maintainer): install v0.6.1

Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
Source: octomation/maintainer@acd39335fdb77d82c4f33dac6fac945d98dfd9fe
Publisher: octomation/install-action@v0.2.0
```

The commit in `Source:` is the one in `metadata.json`, or the commit of the
tag on GitHub when `metadata.json` has no full hash. `Source:` and
`Publisher:` are the trailers every OctoLab hub reads: the catalog tells a
publication from a commit that went around the action by them. The
catalog’s own workflow deploys `dist/` to GitHub Pages on that push.

### The tag

Once GitHub reports the commit as verified, the action tags it
`<name>--vX.Y.Z`, `maintainer--v0.6.1`: the catalog reads the versions of a
tool and their dates from these tags. The tag marks the first publication
of the version and is never moved: a later run of the same version, by a
newer action or with another record, leaves it where it is, and a tag
another run created meanwhile stays too. A commit GitHub doesn’t report as
verified within half a minute is not tagged, and the run fails; a rerun
finds the installer on `main` without its tag and tags the commit that
wrote it. A backport writes no tag.

## When main moves

Another project may publish its installer between the read and the write.
The commit names the head it was built on, so GitHub refuses it when `main`
has moved; the action then reads the catalog again and decides again, in up
to five attempts with a growing pause. After five attempts the job fails:
run it again.

## A dry run

With `dry-run: true` the action does all of the above but the commit and
the tag: it reads the release, the gate, the card and the catalog, decides,
and logs the installer and the record as a diff against the files in the
catalog. The decision is the one a real run would take, a refusal of the
gate included; `changed` is `false`, `catalog-tag` is empty, and the step
summary says `(dry run)`.

## The log and the summary

The log has, in this order, the variable that admits the repository, one
line for the release, a line when the run replaces a godownloader script,
the installer and the record as diffs against the catalog’s files, the
commit it wrote, its tag, and the decision:

```text
octolab/install admits maintainer=octomation/maintainer by PUB_MAINTAINER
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
catalog/maintainer/icon.svg: 1874 bytes
published https://github.com/octolab/install/commit/3b8e0c4…
tagged 3b8e0c4… as maintainer--v0.6.1
decision: publish
```

A rerun of the same release logs
`dist/maintainer already holds this installer, and catalog/maintainer/ its record`
instead of the diffs. Warnings, about the gate, the card or a file of the
record, are `::warning::` annotations of the job.

The step summary is one table: the installer’s URL, the release, the
decision and the platforms. [Inputs and outputs](/reference/#outputs) lists
the step outputs.

## Prereleases and the latest release

The catalog installs stable releases only, and the installer installs the
latest release by default: GitHub’s latest, which is never a prerelease or a
draft. A prerelease is skipped twice over: by the job’s `if`, and by the
action, by its tag or by GitHub’s mark. The installer still installs a
prerelease when its tag is given: `sh -s -- v1.3.0-rc.1`, if the release has
the same file names.
