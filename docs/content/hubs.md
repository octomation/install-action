---
title: The hubs
description: How install-action takes part in the OctoLab hubs from v0.3.1 - the record's common core, the commands check, link and publish, the axes of the topics, the links between hubs and the neighbors of a record, the history of versions, what the hub promises, what a project prepares, the workflows the skill writes, revoking a name, and the move to v0.3.3.
---

# The hubs

The OctoLab hubs (Go modules, skills, the Homebrew tap and this catalog of
install scripts) build a project's card from the repository itself, and
nothing in them is written by hand. The card of an installer carries the
same core as the cards of the other hubs, under the same number,
`schema: 1`: one project shows the same title, description, kind and
slogan everywhere. From v0.3.3 the card also carries its own link, the page and
the commands, so a page built from the cards repeats no rule of addresses.

The hub does not follow the repositories: a change after the publication
reaches the catalog only when the project publishes again, a new release
or the same tag once more by hand. What else the hub promises, and what it
doesn't, is under [Promises and trade-offs](#promises-and-trade-offs).

## Three commands

| | `check` | `link` | `publish` |
|:--|:--|:--|:--|
| Where | CI of the publisher (`hub-check`), before the tag, on the working copy | `cd.hub.yml`, the step `Link install`, before every hub publishes | `cd.hub.yml`, the job `install` |
| A value declared wrongly | refused | — | `null` and a warning |
| A value missing or too long | a warning | — | a warning |
| A kind that contradicts the channel | refused | — | the declared kind and a warning |
| Fails on | what is checkable before a release | a usage error only | identity, admission, the model against the release, the record and the version file |
| `decision` | `pass`, `refuse` | `link`, `none` | `publish`, `unchanged`, `history`, `skip` |

`link` and `publish` take the released tag in the input `tag`; empty, the
latest stable release of the repository (published, neither a draft nor a
prerelease), read through the API.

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
`npx -y github:octomation/install-action#v0.3.3 preview --path .`.

**`link`** prints the link the other hubs put into their records about this
installer, writes it to `link-file` and sets the output `link`, with the
decision `link`. No link, no file, and the decision `none`: a private
repository, a tag that is not a stable `vX.Y.Z`, or a release that is
missing, a draft or a prerelease.

**`publish`** writes `index.json`, `install.sh` and, when the icon passes,
`icon.svg`, and the file of the version in `history/<name>/`, in one
commit. Publishing the record's tag again reads the repository and the
release again and rewrites the record (`publish`), or writes nothing when
nothing changed (`unchanged`); an older tag only adds its version to the
history (`history`); a prerelease or a draft is a green `skip`.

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
  "install": [
    { "id": "curl", "command": "curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin" },
    { "id": "wget", "command": "wget -qO- https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin" }
  ],
  "since": "v0.6.1",
  "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"]
}
```

`url` and the commands follow the catalog's rule of addresses, from the
input `catalog-url`, `https://install.octolab.org` for octolab/install: the
project's page is `<catalog-url>/catalog/<name>/`, the current installer
`<catalog-url>/<name>`, the installer of an earlier layout
`<catalog-url>/history/<name>/install.<layout>.sh`. `since` is the input
only, and `platforms` the model of the configuration at the tag.

The card carries the same `url` and `install` as its own `link`, written by
`publish` from the same input `catalog-url` through the same code: the
shape every hub shares, `{ "url", "install": [{ "id", "command" }],
"life"? }`, where each command is one whole line and `life` the commands of
the roles `upgrade`, `remove`, `start` and `stop`, which an installer has
none of. The check refuses a card whose `link` is not the one the rule
gives.
`install-action link --hub DIR --catalog-url URL` prints the links of every
record of a working copy of the hub, by repository id, for a hub that
builds its first links. A repository with several names in the hub gives
the link of its main one, the rule of every hub: the name that equals the
repository's name, case aside; else the one whose record has the newest
tag, a tie by the order of the names. A notice names the others.

`publish` keeps, as the optional `neighbors` of the record, the hubs and
the fields this catalog shows:

| Hub | Fields |
|:--|:--|
| `brew` | `url`, `install`, `name`, `service` |
| `skills` | `url` |
| `vanity` | `url`, `install` |
| `changelog` | `url`, `slogan` |

Every hub action reads the links by one rule:

- empty input, input that is not JSON or not an object: a record without
  `neighbors` and one warning;
- only the neighbours the catalog declares: its own link, an undeclared hub
  and an unknown field of a link go silently;
- `url` is required, an `https://` URL of one line, at most 2048
  characters; without a good one the whole link goes, with a warning;
- `install` is an optional list of `{ id, command }`: an element without a
  string `id` goes with a warning; an `id` outside the open list `brew`, `curl`, `wget`, `go-install`, `go-get`, `claude`, `codex`,
  `skills`, `binary` is skipped silently; a known `id` whose `command` is
  not one line of at most 512 characters goes with a warning, the others
  stay; nothing left, no `install`; not a list, `install` goes with a
  warning;
- each fact is checked alone, and a bad one goes alone with a warning:
  `since` a stable `vX.Y.Z` without leading zeros, `platforms` a list of
  `os/arch`, `skills` a list of kebab-case names of at most 64 characters,
  `name` a package name of the tap, `service` a
  boolean, `service_url` one line of at most 512 characters, `slogan` one
  line of 1 to 48 characters that does not end in a single `.`;
- then the link is cut to the fields of the table above.

## The history

Every publication also writes `history/<name>/<tag>.json`, the file of the
version (`#Version` of `schema/install.cue`): the repository id, the tag
and its commit, the release's time, slogan and link, when the version came
into the hub (`listed_at`), the changelog note when the `changelog` link
had one, the platforms, the layout, the installer that installs it, and
`install`, the commands that run that installer at its address with the
tag, `curl` and `wget`.
That installer is `catalog/<name>/install.sh` while the version has the
layout of the record and is not older than its `since`; otherwise it is the
saved installer of its layout, `history/<name>/install.<layout>.sh`. When a
release changes the layout, the previous `install.sh` moves there for the
versions the new one doesn't install, and their `install` follows it; an
installer no version uses is deleted, and two of the same bytes are kept
once.

Publishing an older tag writes only its version file, and the installer of
its layout when no saved one installs it: the commit is
`chore(<name>): list <tag>`, the decision `history`, and the record and
`install.sh` stay. Publishing the same tag again keeps `listed_at` and
`sha`; a tag that points at another commit is a refusal: tags are never
moved. The catalog's check takes the history too: the file of the record's
tag equals the record on every common field (`repository_id`, `tag`,
`sha`, `published_at`, `slogan`, `links.release`, `notes` against the
`changelog` neighbour, `profile`, `publisher`) and on the fields of the
channel (`platforms`, `layout`); see [The check](/reference/#the-check).

## Promises and trade-offs

What the hub promises, and what it doesn't:

1. The hub does not follow the repository: a change of the description,
   topics, website, archived flag, name or release text reaches the card
   only when the project publishes again (the `Hubs` workflow by hand,
   empty tag = latest stable release).
2. What the record says about the neighbours is what the publisher passed
   at the time of publishing; it may differ from the neighbour catalog (a
   publish failed there, the neighbour was revoked). Publishing again fixes
   it.
3. No data about a neighbour, no neighbour block: a missing link is not an
   error for the record, the build or the publish.
4. A revoked name disappears from the catalog: its record, its installer
   and its history, and the hub serves nothing at `/<name>` after the
   deploy. An installer already downloaded is revoked by the means of its
   ecosystem, and a shell script has none: it stays the user's.
5. The App token of the publish step is minted without `permission-*` and
   gets all the permissions of the App installation: it needs them to read
   the admission variable `PUB_INSTALL`. The risk is accepted: every
   publisher is in the owner's own organizations.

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
d="$(mktemp -d)" && gh api repos/octomation/install-action/tarball/v0.3.3 | tar -xz -C "$d" && cp -R "$d"/*/skills/install-action "$skills"/ && rm -rf "$d"
node "$skills"/install-action/scripts/connect.mjs --repo . --dry-run
```

## Revoking a name

Only an owner of the hub's organization revokes, with their own `gh`, whose
token may write the organization's variables. The command line is the one
of every hub action's skill:

```sh
node <skill>/scripts/revoke.mjs <name>... --reason <text> [--hub <dir>] [--dry-run] [--no-push]
```

`revoke.mjs` of the skill takes the names out of `PUB_INSTALL` and reads the
variable back, then deletes `catalog/<name>/` and `history/<name>/` in one
commit, `chore(<names>): revoke` with the reason and the trailers
`Revoked: <name>`, after the hub's own check passes with the new value, and
pushes it to `main`. `--hub` is a local clone of the hub, else the script
clones it into a temporary folder; `--dry-run` prints the plan (the change
of the variable, the directories removed, the commit message) and writes
nothing; `--no-push` commits locally and does not push. The extra of this
channel is `--hub-repository <owner/name>`, `octolab/install` by default. A
rerun finishes an interrupted run. An installer a user already downloaded
stays theirs.

## Moving to v0.3.3

The card of every hub is `schema: 1` now, and it carries its link. v0.3.1
to v0.3.2 wrote the same card as `schema: 2`; v0.3.3 refuses it. The
catalog moves first, in one commit, and its projects after it, before their
next publication:

For a catalog:

- pin `github:octomation/install-action#v0.3.3` and rewrite the cards and
  the files of the history in the same commit, without the network:

  ```sh
  npx -y github:octomation/install-action#v0.3.3 rewrite --root . --catalog-url https://install.octolab.org
  npx -y github:octomation/install-action#v0.3.3 check --root . --catalog-url https://install.octolab.org
  ```

  `rewrite` sets `schema: 1` and adds `link` to each card, and `install` to
  each file of the history; the installers and the icons keep their bytes;
- teach the pages to read `schema: 1`, `link` of the card and `install` of
  a version, in the same commit;
- `check` refuses a card of `schema: 2`, a card without its link or with
  another one, and a file of the history without `install`, each with the
  command that fixes it.

For a publisher:

- run the skill again: it pins v0.3.3 and adds the input `catalog-url` to
  the job `install` and to the step `Check install`, which `publish` and
  `check` require now, the same address as the step `Link install` has; a
  Dependabot bump alone fails `hub-check` on its pull request, before any
  tag;
- the link the step `Link install` prints has two ways now, `curl` and
  `wget`; a neighbour hub keeps both once it knows the id `wget`.

The check asks GitHub, `GET /repos/{OWNER}/{REPO}`, only when an
installer's `OWNER/REPO` differs from the card's `repository`, and the
difference is a warning only when GitHub answers with the card's
`repository_id`, a rename; a 404, another id, an error of the API or no
network is a refusal. So the catalog's check needs the GitHub API: give it
a token, `GITHUB_TOKEN` or `GH_TOKEN`, since without one it asks
anonymously, at 60 requests an hour.
