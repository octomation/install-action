---
name: install-action
description: >-
  Connect a GoReleaser project to an install hub, a showcase of the Hugs
  contract of the type install, with octomation/install-action: keep the hub blocks of AGENTS.md (the common
  block hub:presentation word for word and the block hub:install), put the
  install areas into .github/workflows/cd.hub.yml, call it from the release
  workflow, add the check to CI, run the check and show what the project's
  card still lacks; revoke a name from the hub for its owner. Use when the
  user wants a project's install script in the hub, asks to prepare a release
  for the hubs, a publish of install-action was refused, or an owner wants a
  project out of the hub.
license: MIT
compatibility: >-
  Requires Node.js 22 or later. The project releases with GoReleaser v2 on
  GitHub.
metadata:
  author: octomation
  version: "0.6.0"
  tool: install-action
  tool-version-range: ">=0.6.0 <0.7.0"
  summary: Connect a GoReleaser project to the install hub and keep its AGENTS.md blocks.
  platforms: macos linux
---

# install-action

This skill connects the repository in the working directory to an install
hub, the showcase the user names: on every release the hub gets the project's `install.sh`, made from its
GoReleaser configuration at the tag and checked against the release's assets
and checksums, a card built from the repository itself, and the file of the
version in its history. Nothing in the hub is written by hand.

## 1. Connect

Run from the root of the project's repository:

```sh
node <this skill>/scripts/connect.mjs --repo . --catalog <owner/name> --dry-run   # what would change
node <this skill>/scripts/connect.mjs --repo . --catalog <owner/name>
```

`--catalog` is required: the repository of the hub, which `link` and
`publish` both take as `catalog-repository`. The skill knows no hub of its
own: ask the user which one. The card and the link carry facts only; the hub
makes its page and its commands from its own `hugs.json`. `--channel <name>`
names the channel when the project publishes to two install hubs: each
channel has its own areas, its link file `.hub-links/<channel>.json` and its
job; the default is `install`. Inputs, only when needed, the same for `check`, `link` and `publish`:
`--since vX.Y.Z` (the oldest release the script installs), `--version-command
"<binary> version"`, `--notice "<one line>"`, `--name <name>` (when the
repository name is taken or doesn't fit). A second run without them keeps the
values the areas hold.

The areas call the action pinned by the commit of its tag, with the version
in a comment (`@<sha> # vX.Y.Z`), and the npx command of the block
`hub:install` takes the same commit (`#<sha> … # vX.Y.Z`): the script resolves the
tag of this skill's version with `git ls-remote` at every run. Without the
network or the tag it writes the tag, marked on the same line
(`octomation/install-action@vX.Y.Z # pin: sha after release`), and says so;
the next run with the network pins the commit. In the repository of install-action itself (`action.yml` at the root, `origin` fetching and
pushing to github.com/octomation/install-action) they call it by path,
`uses: ./`: the code of the release commit, which no SHA of that commit can
name.

It prints each change and writes nothing when one file cannot take its part
(the reason and the line are told):

- `AGENTS.md`: the blocks `hub:presentation` (the same text in every hub
  skill: never edit it) and `hub:install`, in the section about a release,
  before the tag step; with no such section, `## Before a release` at the end.
  A block of any other version than the skill's, `v2` of the earlier
  skills included, or one edited by hand, is replaced whole and the change
  is told. The picture: `og.png` becomes `thumb.png` in every line outside the blocks, code
  included, shown as a diff; a size or check in those steps that disagrees
  with `docs/public/thumb.png` is named, never changed: settle it with the
  user. Otherwise text outside the markers is the user's;
- `.github/workflows/cd.hub.yml`: made from the skeleton when missing; the
  step `Link install` (area `# hub:link:install v1`) between
  `# hub:links begin`/`end` and the job `install` (area
  `# hub:publish:install v1`) between `# hub:publish begin`/`end`. Each link
  step writes one object to `.hub-links/<channel>.json`; the job `links`
  merges them into one array, `jq -s '.' .hub-links/*.json`, the input `links`
  of every `publish`. The step `Merge the links` of an earlier skeleton,
  which made an object by channel, is replaced with the one of the skeleton,
  shown as a diff; no such step, or two, is a refusal with the line. Other
  hubs' skills put their areas in the same file; the order is by channel,
  any order of runs gives one file;
- the release workflow (a push of tags): the job `hub` after the job that
  makes the release (GoReleaser, or a release created), calling
  `cd.hub.yml` with the tag. When no single such job is found it says so and
  changes nothing: add `templates/hub.job.yml` by hand. No release workflow
  (no workflow on a push of tags) is a refusal: the hub installs from the
  archives and checksums GoReleaser publishes, so the user adds a workflow
  with a GoReleaser job first, then runs connect again;
- the CI (a workflow on `pull_request`): the job `hub-check` with the step
  `Check install` (area `# hub:check:install v1`), running zero-network
  `command: check` with `event-file: ${{ github.event_path }}` and no
  `catalog-repository`; no CI: `.github/workflows/ci.hub.yml`;
- `.goreleaser.yml`: `release.include_meta` and its comment go, shown as a
  diff: the action reads no metadata of the release;
- names what is left: an old install-action step outside the areas (the
  `install.yml` of the previous skill: `describe` is gone, `publish` takes no
  `dist`): show it to the user and remove it after the first release through
  `cd.hub.yml`; and the owner of the hub's organization admitting the
  repository in `PUB_INSTALL`, `{"<repository id>": "owner/repo"}`: one key
  for every installer of the repository, none when it is admitted already.

Show the user the diff of every file it changed.

## 2. Check the card

```sh
gh api repos/<owner>/<repo> | npx -y github:octomation/install-action#v0.6.0 preview --path . --repository-file -
```

Pass `--repository-file FILE|-` (a bare GitHub repository JSON object, or `-`
for stdin) or `--event-file FILE|-` (a GitHub Actions event JSON payload with
`.repository`), with the same inputs as the areas (`--version-command`,
`--name`, `--since`, `--notice`). `preview` makes zero network calls, parses
`.goreleaser.yml` directly in pure JS without `cue`, and never reads the hub's
`ownership.yml` or `PUB_INSTALL` (both stay enforced by `publish` and `vet`).
To verify a local snapshot `dist` directory and execute `version-command`
against the unpacked binary for this machine after
`goreleaser release --snapshot --clean`, run:

```sh
npx -y github:octomation/install-action#v0.6.0 verify-dist --dist dist --path . --version-command "<binary> version"
```

`preview` prints the record the hub would get, without the release fields,
the axes (`axis kind: …`, a note for a value no project uses yet) and the
warnings. A refusal is something to fix before the tag: a form error of the
topics, a repository identity mismatch, a `version-command` that does not
match the binaries of `.goreleaser.yml`, or a GoReleaser configuration the
action does not read. Warnings are what the card lacks; go through them with
the user:

| Warning | What to do |
| --- | --- |
| `project.kind`, `project.theme` missing | add the topics `kind--<kind>`, `theme--<theme>` |
| `project.emoji`, `project.about` | the repository description: `<emoji> <what it is>.` |
| `project.title`, `project.description` | README: `# Name` and a paragraph before the first subheading |
| `icon` | `docs/public/icon.svg`, a square mark up to 64 KiB, no scripts or external references |
| `slogan` | the release title `<tag> — Slogan.` |

The vocabularies and rules are in the common block itself.

## 3. If publish is refused

`publish` fails on identity and the artifact: the admission, the repository
id, an archive of the model the release lacks or whose sum differs from the
checksums file, the record itself. When the hub does not admit the
repository, the message carries the command for an owner of the hub's
organization: it adds the repository's id with its `owner/repo` to
`PUB_INSTALL`. Print it; run it only with the owner's OK. Then rerun the
failed job: `gh run rerun <run-id> --failed`. A gate of the form before
v0.4.0 (installer names as keys) is refused with the form it must have; the
owner rewrites it. When the installer name is held by another repository
in the hub's `ownership.yml`, set the input `name` to another name, or ask
a maintainer of the hub to move the line. A
prerelease or a draft is skipped (`decision: skip`, a green step), not
refused.

`has no hugs.json`, `the showcase is of the type …` or `the showcase accepts
contract N`: the hub is not ready for this version of the action, or
`catalog-repository` names another kind of hub. Tell the user; the owner of
the hub fixes it, the project changes nothing.

The warning `Unexpected input(s) 'catalog-url'`, or `catalog-repository is
required` in `link`: the areas were written by a skill older than v0.3.4, a Dependabot
bump of the pin as well. Run connect again with `--catalog`, on that branch:
it rewrites the areas of the channel.

`links: not a link of the contract` or `links: not a JSON array`: a link step
of another hub is of an older action, or the job `links` is of an older
skeleton. Run the skill of that hub again, or replace the step `Merge the
links` with the one of `templates/cd.hub.yml`.

To publish a released tag again (the card after a change of the repository,
or an older tag into the history): run the `Hubs` workflow by hand with the
tag; empty means the latest stable release. The decision says what happened:
`publish` (a new version, or the record changed), `unchanged` (nothing new,
no commit), `history` (an older tag: only its file in `history/<name>/`),
`skip`.

## 4. Promises and trade-offs

What the hub promises, and what it doesn't; tell the user when it matters:

1. The hub does not follow the repository: a change of the description,
   topics, website, archived flag, name or release text reaches the card
   only when the project publishes again (the `Hubs` workflow by hand, empty
   tag = latest stable release).
2. What the record says about the neighbours is what the publisher passed at
   the time of publishing, facts without addresses (a link to the hub of the
   run itself is dropped); it may differ from the neighbour catalog (a
   publish failed there, the neighbour was revoked). Publishing again fixes
   it.
3. No data about a neighbour, no neighbour block: a missing link is not an
   error for the record, the build or the publish.
4. A revoked name disappears from the catalog: its record, its installer and
   its history, and the hub serves nothing at `/<name>` after the deploy. An
   installer already downloaded is revoked by the means of its ecosystem,
   and a shell script has none: it stays the user's.
5. The App token of the publish step is minted without `permission-*` and
   gets all the permissions of the App installation: it needs them to read
   the admission variable `PUB_INSTALL`. The risk is accepted: every
   publisher is in the owner's own organizations.

## 5. Move a hub to a new card

For an owner of the hub, when a version of the action changes the form of
the card: the hub's check names the fix. From v0.3.4 the card and the file of
a version are of the Hugs contract 1 (`type`, `written_by`, `neighbors` as an
array, no link and no commands), and the cards of earlier versions are
refused as data of the previous contract. There is no rewrite: once the hub
has moved to the contract (its `hugs.json`), each project publishes again
with v0.3.4 or later; run connect in each.

## 6. Revoke

Only when an owner of the hub's organization asks, with their own git:

```sh
node <this skill>/scripts/revoke.mjs <name>... --hub-repository <owner/name> --reason <text> [--hub <dir>] [--dry-run] [--no-push]
```

`--hub` is a local clone of the hub; without it the script clones the hub
into a temporary folder. `--dry-run` prints the plan (the directories
removed, the commit message) and writes nothing; without it the script
acts. `--no-push` commits in the clone and
does not push; a run without it pushes that commit. `--hub-repository` is
required: the hub the names leave, as the owner names it.

It deletes `catalog/<name>/` and `history/<name>/` in one commit after the
hub's own check, the reason in the message, and pushes it. A rerun finishes
an interrupted run. Show the dry run to the owner first; run it only with
their OK.

It does not touch `PUB_INSTALL`: the gate admits publishers, not names.
Whether the publisher of a revoked name stays admitted is the owner's
separate decision: the script prints the command that removes the
repository's key, with `admin:org` on the owner's `gh`, and does not run it.
That command stops every installer of the repository, not only the revoked
names; run it only when the owner asks for exactly that. Tell the owner the
name can come back: while its publisher stays admitted, its next release
publishes the name again unless it drops its install step or its key is
removed. Its line in the hub's `ownership.yml` stays: a revoke does not
free a name, no other repository may claim it; removing the line does, a
maintainer's commit. When
the names left the hub before, the script reads the publisher from the
commit before the one that removed them, and says so when it can read none.

## Getting this skill

From a skills hub as a plugin, once install-action publishes it there on a
release; until then, copied from the action's
repository at a tag into the agent's skills directory:

```sh
d="$(mktemp -d)" && gh api repos/octomation/install-action/tarball/v0.6.0 | tar -xz -C "$d" && cp -R "$d"/*/skills/install-action ~/.claude/skills/ && rm -rf "$d"
```
