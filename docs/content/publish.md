---
title: What the action does
description: The steps of a publication in order, what each one reads and checks, the decision the state of the catalog leads to, the commit it writes, a race on main, a dry run, the log and the step summary.
---

# What the action does

A run of `command: publish` goes through four steps. Each can end the run:
successfully when there is nothing to do, with a failure when publishing
would break a rule. Only the last one writes, and it writes one file.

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

## 4. The catalog

The action reads `dist/<name>` on the catalog’s `main` and decides:

| State of the catalog | Decision |
|:--|:--|
| no `dist/<name>` | `publish`: writes the installer |
| the same bytes | `unchanged`: success, nothing written |
| an installer of an older release, or of this one by an older action version (or an unversioned ref) | `publish` |
| an installer of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| an installer of a newer release | `backport`: success, a notice, nothing written |
| a godownloader script of the same repository | `publish`: replaces it |
| an installer or a godownloader script of another repository | failure: set `name`, or a maintainer moves it |
| any other file | failure: a maintainer has to look at it |

The action reads the owner of a file from its header: the `# source:` and
`# version:` lines of an installer it wrote, the `OWNER` and `REPO` of a
script godownloader generated. Repository names compare without regard to
case. A directory at `dist/<name>` fails like any other file.

“The same bytes” is exact: the installer depends on the release, the
repository, the name and the action version, never on the time, so a rerun of
the same release by the same action renders the same script. A new action
version changes the `# generator:` line, and with it the bytes: the next run
writes the installer again, even of the same release. The reverse doesn’t
happen: a rerun of the release with an older pin of the action leaves the
newer action’s installer in place, with the notice
`dist/<name> holds the installer of <tag> by <generator>, newer than <publisher>; nothing to do`.
Versions compare by the `@vX.Y.Z` of `# generator:` and of the running
action; when either is not a version, such as a branch or a commit pinned in
`uses:`, the run publishes.

“Older” and “newer” compare `vX.Y.Z` as numbers. A patch of an older line,
`v1.4.3` after `v2.0.0`, never takes the URL from the newest release.

## What a publication writes

Exactly one file, `dist/<name>`, and nothing else: no branch, no tag.

The commit is made with GraphQL `createCommitOnBranch` on `main`, from the
head the action read, so GitHub signs it as the token’s App:

```text
chore(maintainer): install v0.6.1

Source: octomation/maintainer v0.6.1 (acd39335fdb77d82c4f33dac6fac945d98dfd9fe)
Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
Publisher: octomation/install-action@v0.1.0
```

The commit hash in `Source:` is the one in `metadata.json`, left out when it
is not a hex hash. The catalog’s
own workflow deploys `dist/` to GitHub Pages on that push.

## When main moves

Another project may publish its installer between the read and the write.
The commit names the head it was built on, so GitHub refuses it when `main`
has moved; the action then reads the catalog again and decides again, in up
to five attempts with a growing pause. After five attempts the job fails:
run it again.

## A dry run

With `dry-run: true` the action does all of the above but the commit: it
reads the release and the catalog, decides, and logs the installer as a diff
against the file in the catalog. The decision is the one a real run would
take, `changed` is `false`, and the step summary says `(dry run)`.

## The log and the summary

The log has, in this order, one line for the release, a line when the run
replaces a godownloader script, the installer as a diff against the
catalog’s file, the commit it wrote, and the decision:

```text
octomation/maintainer v0.6.1 → https://install.octolab.org/maintainer: 4 platform(s), darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
dist/maintainer is a godownloader script; replacing it
dist/maintainer:
  #!/bin/sh
+ # https://install.octolab.org/maintainer: installs maintainer from the GitHub releases of octomation/maintainer.
…
+ # source: octomation/maintainer
+ # version: v0.6.1
+ # generator: octomation/install-action@v0.1.0
- set -e
- # Code generated by godownloader on 2023-08-02T19:56:52Z. DO NOT EDIT.
…
published https://github.com/octolab/install/commit/3b8e0c4…
decision: publish
```

A rerun of the same release logs `dist/maintainer already holds this
installer` instead of the diff.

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
