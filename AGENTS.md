# Agent guide

This repository is the publisher of the
[octolab/install](https://github.com/octolab/install) catalog behind
`install.octolab.org`: the action that a project's release workflow calls to
write the installer of its GoReleaser release with the tool's record, and
the `render` command that prints an installer for maintainers. The catalog
holds the scripts in `dist/`, the records in `catalog/` and a tag per
published version, and deploys the scripts to Pages. Read this before
changing anything.

## Layout

```text
action.yml                node24 action: command publish or render
scripts/action.mjs        the action's entry point: inputs, outputs, step summary
bin/install-action.mjs    the render command for maintainers (npx)
scripts/cli.mjs           the render command: flags and sources
scripts/artifacts.mjs     the release model from GoReleaser's metadata.json and artifacts.json
scripts/installer.sh      the installer template: POSIX sh, placeholders __LIKE_THIS__
scripts/installer.mjs     rendering, catalog names, the header of a published installer
scripts/github.mjs        REST, GraphQL and release assets on fetch
scripts/publish.mjs       the publication through the GitHub API: the gate, the installer, the record, the tag
scripts/hub-kit.mjs       the contract of the OctoLab hubs, vendored byte for byte: gate, record, trailers, tags
tests/                    unit tests, the installer end to end, the action on a fake GitHub
tests/fixtures/project/   a Go project whose .goreleaser.yml exercises every archive feature
tests/fixtures/dist/      GoReleaser's metadata.json and artifacts.json of that project
tests/fixtures/maintainer/  the same of octomation/maintainer v0.6.1, for ci and the docs
tests/fixtures/hub-kit/   the fixtures of hub-kit, vendored with it: a card, records, an icon
tests/proof.sh            the installer of a published release, proven without touching the machine
docs/                     the site at install-action.octolab.org: Nextra, see docs/README.md
docs/content/changelog/   the release notes, also the bodies of the GitHub releases
.github/scripts/pages.mjs  the Pages guardrails of cd.docs and doctor
.github/settings.json     the Pages domain, with HTTPS enforced
```

No npm dependencies and no build: the runner runs the sources on its own
Node.js 24, so there is no `dist/` to keep in step. The site in `docs/` has
dependencies of its own, in `docs/package.json`; the action never loads
them. Node 22 or later locally.

The model reads GoReleaser's output, never its configuration: defaults,
templates and overrides are already applied in `artifacts.json`, so the
installer installs what GoReleaser built and nothing else. The header of a
published installer (`# source:`, `# version:`, `# generator:` in the first
lines) tells the catalog who owns a name and which release it
installs: a change of it must keep reading the installers already
published, and the godownloader scripts the catalog still holds. The
catalog's own site parses the installers too (octolab/install
`docs/catalog.mjs`, `parseInstallAction`): the header, `OWNER`, `REPO`,
`CHECKSUM_ALGORITHM`, the `verify "${tmpdir}/${FILE}"` line and the arms of
`platform()` are a contract with it, pinned by `tests/installer.test.mjs`,
and its reserved paths are in `RESERVED` of `scripts/installer.mjs`.

The installer is one of four OctoLab hubs, and the action follows their
common contract, `scripts/hub-kit.mjs`. Its master copy is shared by every
hub and every action that publishes into one: this copy and its fixtures
stay byte for byte the same as the master (the release plan compares their
sha256), and `tests/hub-kit.test.mjs` differs from the master's test only in
its import path. A fix goes into the master and every copy at once, never
into this copy alone. What the action takes from it:

- the gate: before anything is written, the catalog token reads the
  organization variables shared with the catalog
  (`GET repos/<catalog>/actions/organization-variables`, which needs the
  App's Variables: read; projects mint the token without `permission-*`
  inputs so that it inherits it); one must hold `<name>=<owner>/<repo>`. A
  refusal fails the run with `refusal()`, a token that may not read them
  (`forbidden`, 401/403) fails with its reason; any other API failure is a
  warning, never a refusal;
- the record: `catalog/<name>/index.json` in the canonical form, from
  `.github/card.json` of the tool at its release tag, read with
  `github-token`, with `icon.svg` and `og.png` when they pass `checkSvg` and
  `checkPng`; no card or an invalid one is a warning and no record, a file
  that fails its check is left out with a warning;
- the commit trailers `Source: <owner>/<repo>@<commit>` and
  `Publisher: octomation/install-action@vX.Y.Z` (`trailers()`), by which
  the catalog tells a publication from a commit that went around the action;
- the tag `<name>--vX.Y.Z` (`releaseTag()`), put on the publication commit
  once GitHub reports it verified, and never moved: a re-render of the same
  version leaves it on the first publication, and a rerun that finds the
  installer without its tag tags the commit that wrote it.

## Checks

```sh
npm test
actionlint
shellcheck tests/proof.sh
(cd docs && npm ci && TARGET=static SITE_URL=https://install-action.octolab.org/ npm run build)
```

The end-to-end tests need `goreleaser`, `go` and `git` on `PATH`: they build
`tests/fixtures/project` with GoReleaser once per run, render its installer
and run it in `sh`, `dash`, `bash --posix` and `busybox sh` (those present)
against a fake github.com, with a faked `uname` for every platform; without
GoReleaser they skip. A fresh run is also compared with
`tests/fixtures/dist`: a GoReleaser release that changes `artifacts.json`
shows up there first; refresh the fixture from that run then.

`tests/proof.sh OWNER/REPO TAG` proves the installer on a published release:
it clones the tag into a temporary directory, runs GoReleaser there with no
publishing and a scrubbed environment, renders the installer, installs on the
host into the temporary directory and, with docker running, in throwaway
Debian and Alpine containers, and compares each binary with the official
archive byte for byte. It writes `report.md` in its directory.

`ci` runs actionlint, the tests and the action itself (`command: render` on
`tests/fixtures/maintainer`) on every push and pull request, and monthly:
the installer it renders installs octomation/maintainer v0.6.1 on Linux
amd64 and arm64, both macOS architectures and Alpine. `cd` publishes the
release of a version tag after running all of `ci` on the tag as a reusable
workflow; see Releasing. `cd.docs` builds the site on every
change to `docs/`, and on `main` deploys it to GitHub Pages at
`install-action.octolab.org`: before the build it checks that Pages serves
the domain of `.github/settings.json` with Enforce HTTPS on, after the
deploy that the site serves its pages and assets and that `http://` and the
default `octomation.github.io/install-action/` redirect to it. `doctor`
repeats both checks daily, since a change in Settings → Pages triggers
nothing.

Maintenance runs on schedule: `cleanup.stale` marks and closes inactive
issues and pull requests daily (`status: pending` exempts one), and
`cleanup.runs` deletes completed workflow runs monthly. Every workflow
reports to Slack through `.github/actions/notify` with the organization
secret `SLACK_WEBHOOK`, except `ci` and `cd.docs` on pull requests; an empty
secret skips the message. Dependabot proposes updates of the actions and of
the site's npm packages in `docs/` weekly, on Monday. Overrides in
`docs/package.json` lift transitive dependencies past their advisories;
`.github/self-control.md` says why each is there and when to drop it.

Workflow rules: `permissions: contents: read` at the top, wider only on the
job that needs it; actions pinned to exact patch versions, Node.js, Go and
GoReleaser too; `persist-credentials: false` on every checkout; no `${{ }}`
inside `run:`, values reach the shell through `env:`.

## A hub refused the publication

A project's `install` job fails with

```text
octolab/install does not admit <name>=<owner>/<repo>. The owner of octolab admits it: create the variable PUB_<NAME> = "<name>=<owner>/<repo>" with access for selected repositories, if it does not exist (gh api -X POST orgs/octolab/actions/variables -f name=PUB_<NAME> -f value=<name>=<owner>/<repo> -f visibility=selected), then open it to the hub (gh api -X PUT orgs/octolab/actions/variables/PUB_<NAME>/repositories/$(gh api repos/octolab/install -q .id)); a 404 while another edit of the same variable runs: wait and repeat. Then run the failed job again.
```

The catalog doesn't admit the repository under that name yet. The two
commands in the message admit it: the first creates the variable, once per
publisher, and fails harmlessly when it exists; the second opens it to
octolab/install and changes nothing else. They need an owner of octolab:
the owner's own `gh`. Print them, and run them only with the owner's OK in
the conversation. Then rerun the failed job, nothing else:

```sh
gh run rerun <run-id> --failed
```

A variable edit is not a commit: nothing in the catalog changes until the
rerun publishes. A name that belongs to another repository is not a gate
problem: set the `name` input instead. A warning
`could not check that octolab/install admits …` is not a refusal: the run
published without the check.

## Versions

A release is a signed tag `vX.Y.Z`, never moved or deleted. Consumers pin the
tag and Dependabot proposes the next one, so tag every change that consumers
should get, and only those. No floating major tag: nothing pins it.

The version describes the contract for the workflows that call the action:
its inputs, outputs, the installer it writes and what it accepts. The series
starts at `v0.1.0`: the contract is not stable until it has been proven in
practice, and 1.0.0 is a separate decision.

| Change | Before 1.0 | After 1.0 | Examples |
|:-------|:-----------|:----------|:---------|
| a fix inside; callers change nothing | patch | patch | retry logic, an error message, a fix of the installer |
| something new; existing calls work as before | patch | minor | a new optional input or output, a new archive format |
| callers must change their workflow, or a release that passed before is now refused | minor | major | an input renamed, removed or made required, a new token permission, a stricter rule |

Before 1.0 this is the OctoLab rule: every `0.Y.*` release is compatible, a
breaking change is the next minor. A new action version rewrites the
installer of the next release, and of a rerun: its `# generator:` line
changes.

`version` in `package.json` is the action's version: the
`Publisher: octomation/install-action@vX.Y.Z` of its commits and records
and its `# generator:` line, whatever ref a workflow pins. A test keeps it
at the newest release note or ahead of it, and `cd` refuses a tag that
differs from it.

## Releasing

Immutable releases are on for the repository: while a published release
exists its tag can't be moved or deleted, and it gets a release attestation
from GitHub. Deleting the release unlocks the tag, but its name can never be
used again; our own rule is stricter: releases and tags stay.

1. `ci` is green on `main`.
2. Write `docs/content/changelog/vX.Y.Z.md`: a heading `# vX.Y.Z — Slogan.`
   and what changes for the workflows that call the action, with no front
   matter: `cd` reads its first line. It becomes the release body, and
   Dependabot quotes it in its pull requests. Bring the site along: the note's
   label in `docs/content/changelog/_meta.js`, a card on top of
   `docs/content/changelog/index.mdx` (the previous one becomes `STABLE`), the
   label of `docs/public/og.png` (see `docs/README.md`), `version` in
   `package.json` unless a commit before set it, and every pin of the
   previous version; only old notes and changelog cards may keep it:

   ```sh
   grep -rn 'vX\.Y\.W' README.md docs/README.md docs/content docs/components docs/scripts
   ```

   Pages that describe a changed input, output, decision or message change
   with it. Commit it, run the Checks above on this commit, the docs build
   included, and keep the commit local until step 4: on `main`,
   `cd.docs` deploys the site, which would advertise a tag that doesn't exist.
3. Write the tag annotation to a file outside the repository, following the
   previous tag (`git tag -l --format='%(contents)' vX.Y.W`): the heading,
   one or two sentences, lowercase imperative bullets, and
   `Release notes: docs/content/changelog/vX.Y.Z.md`.
4. Tag, and push the note's commit together with the tag; `cd` checks the
   tag (signed and verified by GitHub, on `main`, with its note and the same
   `version` in `package.json`), runs every
   job of `ci` on it and publishes the release, with the note's heading as the title and
   the rest as the body:

   ```sh
   git tag -s vX.Y.Z -F "$annotation"
   git tag -v vX.Y.Z
   git push --atomic origin main vX.Y.Z
   ```

   For a tag pushed before `cd` existed, or after it failed:
   `gh workflow run cd.yml -f tag=vX.Y.Z`.
5. `cd` is green: its last step checks that the release is immutable and
   `gh release verify vX.Y.Z` passes.
6. Update the pin in the projects' workflows, or let Dependabot do it.
7. Add a row for "Latest contributions" in the
   [kamilsk/kamilsk](https://github.com/kamilsk/kamilsk) profile README, in
   the checkout `~/Development/public/kamilsk/kamilsk`, as octopot/indexit's
   AGENTS.md shows: newest first, one row per release day, the reference
   label `oia` + version digits (`oia010` for v0.1.0), and a short phrase on what
   the projects get. Another project released the same day keeps its row
   under the date's first one, with `↳` in place of the date. Stage it and
   hand over its `git contrib` with a message that tells the release:

   ```text
   chore: add install-action vX.Y.Z to contribution log

   Announce vX.Y.Z, "Slogan.": what the user gets from the release, in one
   or two sentences of the note's scope, wrapped at 72 columns.

   Other changes of the table, if any, such as a row grouped under its date.

   Release notes: https://github.com/octomation/install-action/releases/tag/vX.Y.Z
   ```

Until `cd` publishes the release, the tag is not locked: if `cd` fails, fix
the cause and dispatch it again, or delete the tag before anyone pins it.
