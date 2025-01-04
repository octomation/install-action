---
title: The hubs
description: How install-action takes part in the OctoLab hubs from v0.3.1 - the record's common core, the commands check, link and publish, the axes of the topics, the links between hubs and the neighbors of a record, the history of versions, what the hub promises, what a project prepares, the workflows the skill writes, revoking a name, and the move to v0.3.4 and the Hugs contract 1.
---

# The hubs

The hubs (Go modules, skills, the Homebrew tap and catalogs of install
scripts) build a project's card from the repository itself, and nothing in
them is written by hand. From v0.3.4 the card of an installer is a record of
the Hugs contract 1, `#InstallRecord` of the schema package in
`dist/schema/hugs/`: the same core as the cards of the other hubs, under the same
number, `schema: 1`, with `type: install` and `written_by`, the action that
wrote it. One project shows the same title, description, kind and slogan
everywhere. The card holds facts only: no address and no command. The
catalog, a showcase of the contract, makes its pages and its commands from
its own `hugs.json`.

The hub does not follow the repositories: a change after the publication
reaches the catalog only when the project publishes again, a new release
or the same tag once more by hand. What else the hub promises, and what it
doesn't, is under [Promises and trade-offs](#promises-and-trade-offs).

## Three commands

| | `check` | `link` | `publish` |
|:--|:--|:--|:--|
| Where | CI of the publisher (`hub-check`), before the tag, on the working copy | `cd.hub.yml`, the step `Link install`, before every hub publishes | `cd.hub.yml`, the job `install` |
| The catalog | none (pure zero-network; `PUB_INSTALL` and `ownership.yml` stay enforced by `publish` and `vet`) | `catalog-repository`, named in the ref | `catalog-repository`, its `hugs.json` read first, then `ownership.yml` |
| An invalid series or guide declaration | refused | — | refused |
| Other invalid card values | refused | — | `null` and a warning |
| A value missing or too long | a warning | — | a warning |
| A kind that contradicts the channel | refused | — | the declared kind and a warning |
| Fails on | what is checkable before a release | a usage error only | identity, admission, series and guides, the model against the release, the record and the version file |
| `decision` | `pass`, `refuse` | `link`, `none` | `publish`, `unchanged`, `history`, `skip` |

`link` and `publish` take the released tag in the input `tag`; empty, the
latest stable release of the repository (published, neither a draft nor a
prerelease), read through the API.

The fact of this channel is GoReleaser's `service` block under `brews`: a
`kind--service` topic without one, or one with another kind, is a
contradiction.

**`check`** makes zero network calls and does not invoke `cue`: it reads
repository metadata from an explicit `event-file` (such as
`${{ github.event_path }}`) or `repository-file`, parses `.goreleaser.yml`
in pure JS, and prints the record the catalog would get, less the five
release fields (`tag`, `sha`, `published_at`, `slogan`, `links.release`)
and less `schema`, `type`, `profile`, `written_by` and `neighbors`, one
line per axis, `axis <axis>: <value>` (`—` when there is none), and its
warnings. A form error of the topics also prints how many of the 20 topic
slots are taken. Locally, the same function is
`gh api repos/<owner>/<repo> | npx -y github:octomation/install-action#v0.6.0 preview --path . --repository-file -`.
To execute `version-command` locally on a snapshot build in `dist`, run
`npx -y github:octomation/install-action#v0.6.0 verify-dist --dist dist --path . --version-command "<binary> version"`.

**`link`** prints the link the other hubs put into their records about this
installer, one `#InstallRef`, writes it to `link-file` and sets the output
`link`, with the decision `link`. It needs `catalog-repository`, the
showcase the ref names. No link, no file, and the decision `none`: a private
repository, a tag that is not a stable `vX.Y.Z`, or a release that is
missing, a draft or a prerelease.

**`publish`** reads `hugs.json` of the catalog first and refuses a catalog
that has none, one of another type than `install`, or one that accepts a
contract lower than the action's; see
[The showcase](#the-showcase). Then it writes `index.json`, `install.sh` and, when the icon passes,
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

## Series and guides

Use one `series--<slug>` topic alongside `family--<family>` to group tools
within a family. Two families can use the same series name independently.
A refresh of the current card picks up changes to the topics and website.

A project can link a guide for people, a guide for agents or both. Commit
a regular UTF-8 file named `.github/hugs.json` of at most 4096 bytes:

```json
{"guides":{"human":"docs/","agent":"docs/agents/"}}
```

The paths start at the project's HTTPS website. If that website is
`https://example.org/tools/editor`, the agent guide opens at
`https://example.org/tools/editor/docs/agents/`. Use simple relative paths
without a leading slash, parent segments, query or fragment.

`check` previews the working copy. Publication reads the file from the
release commit, so changing a path takes a new release. An invalid
declaration, a series without a family or an incomplete Git tree stops
publication before the catalog changes.

Upgrade Hugs and the catalog check before using either field. Older readers
of contract 1 refuse the extra keys. Both fields are optional and belong to
the card only. The installer and version files keep their existing format.

## The showcase

A catalog is a showcase of the Hugs contract: its root holds `hugs.json`,
`#Showcase` of the schema package, which names the contract it accepts, its
type and its site:

```json
{
  "schema": 1,
  "type": "install",
  "site": "https://install.example.org"
}
```

`publish` reads it at the head of the catalog before it writes anything:
no `hugs.json`, one that is not a JSON object, a `type` other than
`install`, or a `schema` that is not a contract number or is lower than the
contract the action writes, and the publication is refused with what the
catalog's owner does. The site is the catalog's own: the action never writes
an address. The check of a catalog's working copy, `check --root`, does not
read `hugs.json`; the catalog's own build does.

Beside it, `ownership.yml` holds the installer names, one line per name,
`<name>: {"<repository id>": "owner/repo"}`, sorted: the first publication
of a name adds its line, a maintainer reserves a name by adding one, and
only removing a line frees a name. `check --root` fails a catalog without
it, and a record or a file of the history without a line or of another
id; [ownership.yml](/publish/#ownershipyml) has every rule.

## Links and neighbors

A release publishes to every hub the project uses in one run of
`cd.hub.yml`. The job `links` runs the `link` step of each hub first; each
step writes one object to `.hub-links/<channel>.json`, and the job merges
them into one JSON array, `jq -s '.' .hub-links/*.json` (`[]` when no step
wrote one); every publication gets it as the input `links`. The link of this
channel is a `#InstallRef`, facts only:

```json
{
  "type": "install",
  "showcase": "example/install",
  "name": "rocket",
  "tag": "v1.4.0",
  "since": "v1.2.0",
  "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"]
}
```

`showcase` is the input `catalog-repository`, `name` the installer's name in
it, `since` the input only (else `null`), and `platforms` the model of the
configuration at the tag. The showcase makes the page and the commands of
the project from these facts and its own `hugs.json`.

`install-action link --hub DIR --catalog-repository OWNER/NAME` prints the
refs of every record of a working copy of the hub, by repository id, for a
hub that builds its first links. A repository with several names in the hub
gives the ref of its main one, the rule of every hub: the name that equals
the repository's name, case aside; else the one whose record has the newest
tag, a tie by the order of the names. A notice names the others.

`publish` keeps the links as the `neighbors` of the record, an array in the
order given. Every hub action reads the links by one rule:

- empty input: `neighbors: []`;
- input that is not JSON, or not a JSON array: the publication is refused;
- each element must pass `#Neighbor` of the schema package, a ref of one of
  the types `brew`, `install`, `skills`, `vanity`, `changelog`; one that
  does not refuses the publication, with the index and what `cue` said;
- the link to the showcase of this run is dropped, with a note;
- a second link of one `type` into one `showcase` refuses the publication:
  one channel of a type per showcase.

## The history

Every publication also writes `history/<name>/<tag>.json`, the file of the
version (`#InstallVersion` of the schema package): the type, the profile,
the repository id, the tag and its commit, the release's time, slogan and
link, when the version came into the hub (`listed_at`), `notes`, the
changelog note (`{ url, slogan }` of the first `changelog` neighbour that
has notes, else `null`), `written_by`, the platforms, the layout, and the
installer that installs it, a path from the root of the catalog. No command:
the showcase makes those.
That installer is `catalog/<name>/install.sh` while the version has the
layout of the record and is not older than its `since`; otherwise it is the
saved installer of its layout, `history/<name>/install.<layout>.sh`. When a
release changes the layout, the previous `install.sh` moves there for the
versions the new one doesn't install, and their `installer` follows it; an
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
`changelog` neighbour, `profile`, `written_by`) and on the fields of the
channel (`platforms`, `layout`); see [The check](/reference/#the-check).

## Promises and trade-offs

What the hub promises, and what it doesn't:

1. The hub does not follow the repository: a change of the description,
   topics, website, archived flag, name or release text reaches the card
   only when the project publishes again (the `Hubs` workflow by hand,
   empty tag = latest stable release).
2. What the record says about the neighbours is what the publisher passed
   at the time of publishing, facts without addresses; it may differ from the neighbour catalog (a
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
- optionally, [a series within that family and project guides](#series-and-guides);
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

`skills/install-action/` in this repository connects a project to the
catalog `--catalog OWNER/NAME` names; the skill knows no catalog of its own.
Its `connect.mjs` keeps the two blocks of `AGENTS.md` (the common
`hub:presentation v1` and `hub:install v1`): a block of any other version,
`v2` of the earlier skills included, or one edited by hand, is replaced
whole, and the change is told. Then it writes the workflows:

- `.github/workflows/cd.hub.yml`, the workflow `Hubs` the hubs share
  (`# hub:cd.hub v1`): the step `Link install` (`# hub:link:install v1`)
  between `# hub:links begin` and `end`, which writes
  `.hub-links/install.json`, the job `install` (`# hub:publish:install v1`)
  between `# hub:publish begin` and `end`; other hubs' skills put their
  areas in the same file, and `workflow_dispatch` with a tag (empty: the
  latest stable) publishes again. `--channel <name>` names another channel
  of this type, for a project in two install catalogs: its own areas, link
  file and job;
- the job `hub` in the release workflow, after the job that makes the
  release, calling `cd.hub.yml` with the tag; without a release workflow
  that runs GoReleaser the skill refuses and writes nothing;
- the job `hub-check` with the step `Check install` in CI, or
  `ci.hub.yml` when there is none.

It removes `release.include_meta` from `.goreleaser.yml`, names an old
install-action step outside its areas, and what is left to the owner of the
catalog: admitting the repository in `PUB_INSTALL`, one key for every
installer it publishes. A second run changes nothing.
It comes from the skills hub as a plugin once install-action publishes it
there; until then, copy it from the repository at a tag:

```sh
skills=~/.claude/skills # the agent's skills directory
d="$(mktemp -d)" && gh api repos/octomation/install-action/tarball/v0.5.1 | tar -xz -C "$d" && cp -R "$d"/*/skills/install-action "$skills"/ && rm -rf "$d"
node "$skills"/install-action/scripts/connect.mjs --repo . --catalog example/install --dry-run
```

## Revoking a name

Only an owner of the hub's organization revokes, with their own git. The
command line is the one of every hub action's skill:

```sh
node <skill>/scripts/revoke.mjs <name>... --hub-repository <owner/name> --reason <text> [--hub <dir>] [--dry-run] [--no-push]
```

`revoke.mjs` of the skill deletes `catalog/<name>/` and `history/<name>/`
in one commit, `chore(<names>): revoke` with the reason and the trailers
`Revoked: <name>`, after the hub's own check passes, and pushes it to
`main`. `--hub` is a local clone of the hub, else the script clones it into
a temporary folder; `--dry-run` prints the plan (the directories removed,
the commit message) and writes nothing; `--no-push` commits locally and
does not push. `--hub-repository` is required: the hub the names leave. A
rerun finishes an interrupted run. An installer a user already downloaded
stays theirs.

The gate stays as it is: `PUB_INSTALL` admits publishers by their
repository id, not names. Whether the publisher of a revoked name stays
admitted is the owner's separate decision: the script prints the command
that removes the repository's key, read back, and does not run it. That
command stops every installer of the repository, not only the revoked
names. A revoke does not free a name either: its line in `ownership.yml`
stays, and no other repository may publish under it until a maintainer of
the catalog removes or moves the line.

## Moving to v0.3.4

v0.3.4 writes the Hugs contract 1: the card and the file of a version carry
`type` and `written_by` for `publisher`, the card has no `link` and its
`neighbors` are an array of refs, the file of a version has no `install`
commands. The data of earlier versions is refused, and nothing rewrites it:

For a catalog:

- it becomes a showcase of the contract: `hugs.json` at its root, with the
  type `install` and the contract it accepts; until then, `publish` of
  v0.3.4 refuses it;
- `check --root .` refuses every card and every file of
  the history of the previous contract, `data of the previous contract:
  publish it again with an action of the new contract (install-action
  v0.3.4 or later), once the showcase has moved to it`; each project
  publishes again, and the history of an older tag is published again with
  that tag.

For a publisher:

- run the skill again with `--catalog`: it pins v0.3.4, writes the step
  `Link install` with `catalog-repository` and no `catalog-url`, the job
  `install` and the step `Check install` without `catalog-url`, the markers
  of `AGENTS.md` as `v1`, and the step `Merge the links` that merges an
  array;
- the links of the other hubs must be refs of the contract too: a link step
  of an older hub action refuses the publication through `links`.

The check asks GitHub, `GET /repos/{OWNER}/{REPO}`, only when an
installer's `OWNER/REPO` differs from the card's `repository`, and the
difference is a warning only when GitHub answers with the card's
`repository_id`, a rename; a 404, another id, an error of the API or no
network is a refusal. So the catalog's check needs the GitHub API: give it
a token, `GITHUB_TOKEN` or `GH_TOKEN`, since without one it asks
anonymously, at 60 requests an hour.
