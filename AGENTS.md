# Agent guide

This repository is the publisher of catalogs of installers, such as
[octolab/install](https://github.com/octolab/install) behind
`install.octolab.org`: the action that a project's release workflow calls to
write the installer of its GoReleaser release with its record into the
catalog the workflow names, and the `render` command that prints an
installer for maintainers. A catalog holds the scripts in `dist/` and the
records in `catalog/`, pins the schema of the records from this repository's
npm package, and serves the scripts. Read this before changing anything.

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
scripts/publish.mjs       the publication through the GitHub API: the gate, the installer, the record
scripts/gate.mjs          the gate: PUB_INSTALL, a JSON object of name to repository id
scripts/record.mjs        the record catalog/<name>/index.json and its canonical bytes
scripts/cue.mjs           cue at a pinned version, sha256-checked, and the vet of a record
schema/install.cue        the schema of a record: the contract a catalog pins
tests/                    unit tests, the installer end to end, the action on a fake GitHub
tests/fixtures/project/   a Go project whose .goreleaser.yml exercises every archive feature
tests/fixtures/dist/      GoReleaser's metadata.json and artifacts.json of that project
tests/fixtures/maintainer/  the same of octomation/maintainer v0.6.1, for ci and the docs
tests/proof.sh            the installer of a published release, proven without touching the machine
docs/                     the site at install-action.octolab.org: Nextra, see docs/README.md
docs/content/changelog/   the release notes, also the bodies of the GitHub releases
.github/scripts/pages.mjs  the Pages guardrails of cd.docs and doctor
.github/scripts/release-note.mjs  cd's check of a note and the picture with changelog-action's code
.github/settings.json     the Pages domain, with HTTPS enforced
```

No npm dependencies and no build: the runner runs the sources on its own
Node.js 24, so there is no `dist/` to keep in step. The one tool it runs is
`cue`, of the version and sha256 in `scripts/cue.mjs`, downloaded when the
runner has no such `cue` on `PATH`. The site in `docs/` has dependencies of
its own, in `docs/package.json`; the action never loads them. Node 22 or
later locally.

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

The catalog's contract follows octomation/changelog-action and its
changelog, kept in this repository on its own (no shared module):

- the gate: before anything is written, the catalog token reads the
  organization variables shared with the catalog
  (`GET repos/<catalog>/actions/organization-variables`, which needs the
  App's Variables: read; projects mint the token without `permission-*`
  inputs so that it inherits it). One of them, `PUB_INSTALL`, is a JSON
  object of installer name to repository id, shared with the catalog alone;
  the name must map to the id of the repository that runs the release, read
  from GitHub and checked against `GITHUB_REPOSITORY_ID`. A renamed or moved
  repository keeps its id and stays admitted, and takes its installer along:
  its record holds the id, or GitHub serves the installer's old
  `# source:` as the same repository. Every failure refuses, a
  failure to read the variable too: nothing unchecked is written, and the
  job is rerunnable. Messages never show the value of the variable;
- the record: `catalog/<name>/index.json`, built at run time from the
  release and the repository (its description on GitHub is the card: an
  emoji and what the project is; its https homepage the URL), in the
  canonical bytes of `canonical()`, and checked with `cue vet` against
  `schema/install.cue` before the commit. It is rewritten with the installer
  by every publication: one record per name, no history, no tags in the
  catalog;
- the schema: `schema/install.cue` is the contract. The npm package ships
  it (`files` in `package.json`), and a catalog pins
  `github:octomation/install-action#vX.Y.Z` and vets its records with it,
  with the checks CUE cannot do: the directory is the name, `dist/<name>`
  exists, one repository id per name, and `PUB_INSTALL` admits every record
  not written by hand (`publisher: manual`). A change of the schema is a
  change of the contract every catalog follows: see Versions;
- the commit trailers `Source: <owner>/<repo>@<commit>` and
  `Publisher: octomation/install-action@vX.Y.Z`, after `Platforms:`.

The catalog is the caller's: `catalog-repository` is required to publish,
and it is all a publisher says. The catalog owns its address: the website of
its repository on GitHub is the site that serves its `dist/`, read at every
publication (`catalogSite()` of `scripts/publish.mjs`), so a catalog that
moves takes the next publications along. Without a website, or with one that
is not a plain https URL, an installer names its raw file on GitHub, with a
notice or a warning. Nothing in the action names a catalog. An installer's URL is a plain https URL
(`SCRIPT_URL` of `scripts/installer.mjs`): it lands in the comments and an
unquoted heredoc of the installer and in the line a user pastes. The
catalog must belong to an organization, since the gate is an organization
variable, and publish runs on Linux or macOS, the platforms `cue` is pinned
for, with access to github.com.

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
shows up there first; refresh the fixture from that run then. The records
of the tests go through the real `cue` against `schema/install.cue`: the
`cue` on `PATH` when it is the pinned version, else the pinned release,
downloaded once and checked by its sha256.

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
workflow, and announces it on the changelog; see Releasing. `cd.docs` builds the site on every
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

## A catalog refused the publication

A project's `install` job fails with

```text
octolab/install does not admit <name> from <owner>/<repo>. The owner of octolab admits it: id="$(gh api repos/<owner>/<repo> -q .id)" && v="$(gh variable get PUB_INSTALL --org octolab)" && v="$(printf '%s' "$v" | jq -ce --arg p <name> --argjson id "$id" '. + {($p): $id}')" && gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL -f value="$v" && gh variable get PUB_INSTALL --org octolab | jq -e --arg p <name> --argjson id "$id" '.[$p] == $id'. Then run the job again.
```

The catalog doesn't admit the name for that repository yet. The command in
the message admits it: it reads `PUB_INSTALL`, adds the pair, writes the
value back with `PATCH`, which leaves the repositories the variable is
shared with as they are, and reads it again to see the pair survived a
concurrent edit; every step must succeed before the next, so an empty read
never overwrites the registry. When the catalog has no `PUB_INSTALL` shared
with it, the message offers two commands: share the organization's
`PUB_INSTALL` with the catalog too, or, when there is none, create it with
the first pair, shared with the catalog alone (`POST`, which GitHub refuses
for a variable that exists, so it never overwrites one). They need an owner
of the organization: the owner's own `gh`. Print it, and run it only with the
owner's OK in the conversation. Then rerun the failed job, nothing else:

```sh
gh run rerun <run-id> --failed
```

A variable edit is not a commit: nothing in the catalog changes until the
rerun publishes. `admits <name> for another repository` is not a gate
problem: set the `name` input, or the owner moves the name. A message that
the variables are not readable or could not be read is about the App or
GitHub, not the project: it says what to fix, and the rerun is the same.

## Versions

A release is a signed tag `vX.Y.Z`, never moved or deleted. Consumers pin the
tag and Dependabot proposes the next one, so tag every change that consumers
should get, and only those. No floating major tag: nothing pins it.

The version describes the contract for the workflows that call the action
and for the catalogs that pin its schema: its inputs, outputs, the installer
and the record it writes, and what it accepts. The series
starts at `v0.1.0`: the contract is not stable until it has been proven in
practice, and 1.0.0 is a separate decision.

| Change | Before 1.0 | After 1.0 | Examples |
|:-------|:-----------|:----------|:---------|
| a fix inside; callers change nothing | patch | patch | retry logic, an error message, a fix of the installer |
| something new; existing calls work as before | patch | minor | a new optional input or output, a new archive format |
| callers must change their workflow, or a release that passed before is now refused | minor | major | an input renamed, removed or made required, a new token permission, a stricter rule, a schema a catalog must follow |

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
   with a slogan of at most 48 characters, and what changes for the
   workflows that call the action and the catalogs that pin its schema. A
   front matter may hold a one-line `description` of at most 400 characters,
   the text of the announcement. `cd` reads the note with
   octomation/changelog-action's own parser: the heading is the release
   title, the rest the release body, which Dependabot quotes in its pull
   requests. Bring the site along: the note's
   label in `docs/content/changelog/_meta.js`, a card on top of
   `docs/content/changelog/index.mdx` (the previous one becomes `STABLE`), the
   label of `docs/public/thumb.png` (see `docs/README.md`), `version` in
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
   tag (signed and verified by GitHub, on `main`, with the same `version` in
   `package.json`), checks its note and `docs/public/thumb.png` with the code
   of changelog-action at the version its `changelog` job pins, in the `note`
   job, which may only read (`.github/scripts/release-note.mjs`: an
   announcement that would be refused never gets a release), runs every job
   of `ci` on it, publishes the release and announces it:

   ```sh
   git tag -s vX.Y.Z -F "$annotation"
   git tag -v vX.Y.Z
   git push --atomic origin main vX.Y.Z
   ```

   For a tag pushed before `cd` existed, or after it failed:
   `gh workflow run cd.yml -f tag=vX.Y.Z`.
5. `cd` is green: `release` checks that the release is immutable and
   `gh release verify vX.Y.Z` passes; then `changelog` writes the record of
   the release, `changelog/<date>-install-action-vX.Y.Z/index.json` with the
   picture, into octopot/kamil.samigullin.info through
   octomation/changelog-action, with a token of the OctoLab Releaser App
   (`OCTOLAB_RELEASER_CLIENT_ID`, `OCTOLAB_RELEASER_KEY`; without them it
   warns and announces nothing). The changelog admits `install-action` by
   its repository id in `PUB_CHANGELOG`. A failed announcement is rerun
   alone (`gh run rerun <run-id> --job <id>`), or by a dispatch of `cd`
   with the tag; a second run of the same release writes nothing. Dependabot
   bumps `octomation/changelog-action` in the `changelog` job; the checkout
   of the same repository in `release` follows it by hand.
6. Update the pin in the projects' workflows, or let Dependabot do it.

Until `cd` publishes the release, the tag is not locked: if `cd` fails, fix
the cause and dispatch it again, or delete the tag before anyone pins it.
