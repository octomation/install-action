---
title: The hubs
description: How install-action takes part in the OctoLab hubs from v0.3.1 - the record's common core, the commands check, link and publish, the axes of the topics, the links between hubs and the neighbors of a record, the history of versions, what a project prepares, the workflows the skill writes, revoking a name, and the move from v0.3.0.
---

# The hubs

The OctoLab hubs (Go modules, skills, the Homebrew tap and this catalog of
install scripts) build a project's card from the repository itself, and
nothing in them is written by hand. From v0.3.1 the record of an installer
carries the same core as the records of the other hubs: one project shows the
same title, description, kind and slogan everywhere.

The hub does not follow the repositories. A change of the description, the
topics, the website, an archived flag, a rename or a release title after the
publication reaches the catalog only when the project publishes again: a new
release, or the same tag once more by hand.

## Three commands

| | `check` | `link` | `publish` |
|:--|:--|:--|:--|
| Where | CI of the publisher (`hub-check`), before the tag, on the working copy | `cd.hub.yml`, the step `Link install`, before every hub publishes | `cd.hub.yml`, the job `install` |
| A value declared wrongly | refused | — | `null` and a warning |
| A value missing or too long | a warning | — | a warning |
| A kind that contradicts the channel | refused | — | the declared kind and a warning |
| Fails on | what is checkable before a release | a usage error only | identity, admission, the model against the release, the record and the version file |

The fact of this channel is GoReleaser's `service` block under `brews`: a
`kind--service` topic without one, or one with another kind, is a
contradiction.

**`check`** prints the record the catalog would get, less the five release
fields (`tag`, `sha`, `published_at`, `slogan`, `links.release`) and less
`profile` and `publisher`, one line per axis, `axis <axis>: <value>` (`—`
when there is none), and its warnings. A form error of the topics also
prints how many of the 20 topic slots are taken. With a snapshot build in
`dist`, it runs `version-command` and refuses one that does not print the
snapshot's version. Locally, the same function is
`npx -y github:octomation/install-action#v0.3.1 preview --path .`.

**`link`** prints the link the other hubs put into their records about this
installer, writes it to `link-file` and sets the output `link`. No link, no
file: a private repository, a tag that is not a stable `vX.Y.Z`, or a
release that is missing, a draft or a prerelease.

**`publish`** writes `index.json`, `install.sh` and, when the icon passes,
`icon.svg`, and the file of the version in `history/<name>/`, in one
commit. Publishing the record's tag again reads the repository and the
release again and rewrites the record; an older tag only adds its version
to the history; a prerelease is a green `skip`.

## The axes

A topic of an axis is `<axis>--<value>`, with a double dash: `kind--cli`,
`theme--dev-workflow`, `family--octolab`, `status--experimental`. The
vocabularies are open: a value is lowercase letters and digits joined by
single dashes, and a new one is accepted. `check` prints a note for a value
no project uses yet, `a new value is fine, a typo is not`. A form error
(two values of one axis, an empty or invalid value, `status--archived`,
which is the Archived flag, `kind--template` without the Template flag, or
another kind with it) is a refusal of `check` and `null` with a warning in
`publish`. Without a `status--…` topic the status is `active`.

## Links and neighbors

A release publishes to every hub the project uses in one run of
`cd.hub.yml`. The job `links` runs the `link` step of each hub first and
merges what they print into one JSON object of hub to link; every
publication gets it as the input `links`. The link of this catalog is thin:

```json
{
  "url": "https://install.octolab.org/catalog/maintainer/",
  "install": [{ "id": "curl", "command": "curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin" }],
  "since": "v0.6.1",
  "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"]
}
```

`url` and the command follow the catalog's rule of addresses, from the
input `catalog-url`, `https://install.octolab.org` for octolab/install: the
project's page is `<catalog-url>/catalog/<name>/`, the current installer
`<catalog-url>/<name>`, the installer of an earlier layout
`<catalog-url>/history/<name>/install.<layout>.sh`. `since` is the input
only, and `platforms` the model of the configuration at the tag.
`install-action link --hub DIR --catalog-url URL` prints the links of every
record of a working copy of the hub, by repository id, for a hub that
builds its first links.

`publish` keeps, as the optional `neighbors` of the record, the hubs and
the fields this catalog shows:

| Hub | Fields |
|:--|:--|
| `brew` | `url`, `install`, `name`, `service` |
| `skills` | `url` |
| `vanity` | `url`, `install` |
| `changelog` | `url`, `slogan` |

Its own link and unknown hubs or fields go silently; a link without an
https `url` and a fact the record doesn't take go with a warning; input
that is not JSON gives a record without `neighbors` and a warning. The
neighbors are what the publisher passed at the time of the publication: a
publication that failed in another hub, or a neighbor revoked since, can
leave them behind, and the next publication corrects them. No neighbor is
no block, never an error.

## The history

Every publication also writes `history/<name>/<tag>.json`, the file of the
version (`#Version` of `schema/install.cue`): the repository id, the tag
and its commit, the release's time, slogan and link, when the version came
into the hub (`listed_at`), the changelog note when the `changelog` link
had one, the platforms, the layout and the installer that installs it.
That installer is `catalog/<name>/install.sh` while the version has the
layout of the record and is not older than its `since`; otherwise it is the
saved installer of its layout, `history/<name>/install.<layout>.sh`. When a
release changes the layout, the previous `install.sh` moves there for the
versions the new one doesn't install; an installer no version uses is
deleted, and two of the same bytes are kept once.

Publishing an older tag writes only its version file, and the installer of
its layout when no saved one installs it: the commit is
`chore(<name>): list <tag>`, the decision `backport`, and the record and
`install.sh` stay. Publishing the same tag again keeps `listed_at` and
`sha`; a tag that points at another commit is a refusal: tags are never
moved. The catalog's check takes the history too: see
[The check](/reference/#the-check).

## What a project prepares

The skill below puts the list into the project's `AGENTS.md`, word for word
the same for every hub:

- the repository description, `<emoji> <what it is>.`, and the website;
- topics of the axes: one `kind--…` (none for a template repository), one
  `theme--…`, at most one `family--…`, and `status--…` when the project is
  not active;
- `README.md` that opens with `# Name` and a paragraph about the project before
  the first subheading;
- `docs/public/icon.svg`: a square mark, at most 64 KiB, no scripts or external
  references;
- for every release: the title `<tag> — Slogan.`, and `command: check` before
  the tag.

For this channel only: a GoReleaser configuration of `version: 2` with one
archive layout from release to release, the checksums file among the
release's assets, and the inputs `since`, `version-command` and `notice`
when needed. Nothing else: no `dist` to hand over, no `release.include_meta`.

## The skill

`skills/install-action/` in this repository connects a project. Its
`connect.mjs` keeps the two blocks of `AGENTS.md` (the common
`hub:presentation` and `hub:install`), and writes the workflows:

- `.github/workflows/cd.hub.yml`, the workflow `Hubs` the hubs share: the
  step `Link install` between `# hub:links begin` and `end`, the job
  `install` between `# hub:publish begin` and `end`; other hubs' skills put
  their areas in the same file, and `workflow_dispatch` with a tag (empty:
  the latest stable) publishes again;
- the job `hub` in the release workflow, after the job that makes the
  release, calling `cd.hub.yml` with the tag; without a release workflow
  that runs GoReleaser the skill refuses and writes nothing;
- the job `hub-check` with the step `Check install` in CI, or
  `ci.hub.yml` when there is none.

It removes `release.include_meta` from `.goreleaser.yml`, names an old
install-action step outside its areas, and what is left to the owner of the
catalog: admitting the name in `PUB_INSTALL`. A second run changes nothing.
It comes from the skills hub as a plugin once install-action publishes it
there; until then, copy it from the repository at a tag:

```sh
skills=~/.claude/skills # the agent's skills directory
d="$(mktemp -d)" && gh api repos/octomation/install-action/tarball/v0.3.1 | tar -xz -C "$d" && cp -R "$d"/*/skills/install-action "$skills"/ && rm -rf "$d"
node "$skills"/install-action/scripts/connect.mjs --repo . --dry-run
```

## Revoking a name

Only an owner of the hub's organization revokes, with their own `gh`, whose
token may write the organization's variables:

```sh
node revoke.mjs --name <name>[,<name>…] --reason "<why>" [--catalog octolab/install] [--hub <clone of the hub>] [--dry-run]
```

`revoke.mjs` of the skill takes the names out of `PUB_INSTALL` and reads the
variable back, then deletes `catalog/<name>/` and `history/<name>/` in one
commit, `chore(<names>): revoke` with the reason and the trailers
`Revoked: <name>`, after the hub's own check passes with the new value, and
pushes it to `main`. A rerun finishes an interrupted run; `--dry-run` writes
nothing. An installer a user already downloaded stays theirs.

## Moving from v0.3.0

For a publisher:

- run the skill: it writes `cd.hub.yml`, the job `hub` and `hub-check`,
  and removes `release.include_meta`; remove the old install job, and the
  upload and download of `dist`, after the first release through
  `cd.hub.yml`;
- `publish` refuses `dist` now; `source-tag` still works, `tag` is its new
  name;
- topics of the axes take a double dash: `kind--cli`, not `kind-cli`.

For a catalog:

- pin `github:octomation/install-action#v0.3.1`: its `check` reads both
  `schema: 1` and `schema: 2`, a directory may hold `icon.svg`, and
  `history/` is checked with `catalog/`;
- the schema is two files now: `cue vet -c -d '#Record' schema/core.cue
  schema/install.cue index.json`, and `-d '#Version'` for a version file;
  `schema/install.cue` alone no longer vets.

A record of `schema: 1` keeps working until its project publishes again,
and needs no history: its installer is checked against `repository` as in
v0.3.0. A record of `schema: 2` without the file of its tag is a warning: a
publisher on an older pin. In `schema: 2` the installer is matched by
`repository_id`: when its `OWNER/REPO` differs from the record's
`repository`, the check asks GitHub, `GET /repos/{OWNER}/{REPO}`, and the
difference is a warning only when GitHub answers with the record's
`repository_id`, a rename; a 404, another id, an error of the API or no
network is a refusal. So the catalog's check needs the GitHub API: give it
a token, `GITHUB_TOKEN` or `GH_TOKEN`, since without one it asks
anonymously, at 60 requests an hour.
