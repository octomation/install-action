# Agent guide

This repository is the publisher of catalogs of installers, such as
[octolab/install](https://github.com/octolab/install) behind
`install.octolab.org`: the action that a project's release workflow calls to
write the installer of its GoReleaser project with its record into the
catalog the workflow names, `check` before the tag, `link` that gives the
other channels the facts of the installer, the `render` command that prints
an installer for maintainers, and the `check` command a catalog runs. The
catalog is a showcase of the Hugs contract 1 of the type `install`: the
records are facts by the schema package of the contract, and the catalog
makes every address and command from its own `hugs.json`. The action owns
two directories of a catalog per name: `catalog/<name>/`, with
`index.json`, `install.sh`, and `icon.svg` when the record names it, and
`history/<name>/`, with the file of each version it published and the
installers of earlier layouts; the catalog pins this repository's npm
package, runs its check before it deploys, and serves the installers where
it decides. Read this before changing anything.

## Layout

```text
action.yml                node24 action: command check, publish, link or render
scripts/action.mjs        the action's entry point: inputs, outputs, step summary
scripts/attention.mjs     warnings and notices: annotations, and the block Needs attention of the summary
bin/install-action.mjs    the render, check, preview and link commands (npx)
scripts/cli.mjs           the commands: flags and sources
scripts/config.mjs        the release model from the GoReleaser configuration, its defaults and the witness
scripts/template.mjs      the closed subset of Go templates the names may use
scripts/artifacts.mjs     metadata.json and artifacts.json of a dist: the witness of render --dist and preview, the layout of a model
scripts/installer.sh      the installer template: POSIX sh, placeholders __LIKE_THIS__
scripts/installer.mjs     rendering, catalog names, reading an installer back
scripts/github.mjs        REST, GraphQL and release assets on fetch
scripts/publish.mjs       the publication through the GitHub API: hugs.json of the catalog, the gate, the holder of the name in ownership.yml, the directory, since, the history, the commit
scripts/ownership.mjs     ownership.yml of a catalog: the line grammar, the serializer, what publish does with the file, the early check of the preview
scripts/published.mjs     the model against the published release: every archive an asset, its sum the checksums file's
scripts/history.mjs       history/<name>/: the file of a version, the installers of earlier layouts; the neighbors of input links
scripts/link.mjs          link: the #InstallRef of an installer for the other channels, and link --hub of every record
scripts/preview.mjs       command: check and install-action preview: the preview of a working copy
scripts/card.mjs          the snapshot from the API, the service block of brews, version-command and notice
scripts/version.mjs       the run of version-command: install with the installer, a clean environment
scripts/offline.mjs       the mode without the network: the API from directories, the commit to one (INSTALL_ACTION_OFFLINE)
scripts/core.mjs          the core of a record, with scripts/svg.mjs and scripts/snapshot.mjs
scripts/core-out.mjs      the block of the core of every snapshot, to compare with other implementations
skills/install-action/    the skill: SKILL.md, the AGENTS.md blocks, templates of cd.hub.yml, the channel areas, the hub job and hub-check, connect.mjs, revoke.mjs
scripts/gate.mjs          the gate: PUB_INSTALL, a JSON object of repository id to owner/repo; it admits publishers
scripts/record.mjs        the card catalog/<name>/index.json (#InstallRecord), its canonical bytes, the directory
scripts/check.mjs         install-action check: what a catalog runs and publish runs before its commit
scripts/schema.mjs        the definitions of dist/schema/hugs/ the action vets with, and the vet
dist/schema/hugs/              the schema package of the Hugs contract, copied unchanged: #InstallRecord, #InstallVersion, #InstallRef, #Neighbor, #Showcase
examples/catalog/         a catalog that passes the check, refreshed by npm run fixtures:update
tests/                    unit tests, the installer end to end, the action on a fake GitHub
tests/fixtures/project/   a Go project whose .goreleaser.yml exercises every archive feature
tests/fixtures/dist/      GoReleaser's config.yaml, metadata.json and artifacts.json of that project
tests/fixtures/matrix/    real GoReleaser runs of the defaults, universal binaries and the formats
tests/fixtures/matrix/rust/  a real run of a Rust build, with its Cargo project
tests/fixtures/rust/      the targets GoReleaser builds for Rust, and what lifeosm/harness v0.2.3 published
tests/fixtures/installers/  the installers of the fixtures, kept byte for byte
tests/fixtures/maintainer/  the same of octomation/maintainer v0.6.1, for ci and the docs
tests/fixtures/core/      the reference data of the core (rules, snapshots), see its REVISION
tests/fixtures/publish/   what the releases of the hub's four installers published: config.yaml, assets.json, the checksums file
tests/fixtures/hub/       the cards the four installers make (target) and the target overlay
tests/hub.mjs             the hub end to end without the network, and the catalog of the previous contract; node tests/hub.mjs OUT writes the dry run
tests/proof.sh            the installer of a published release, proven without touching the machine
docs/                     the site at install-action.octolab.org: Nextra, see docs/README.md
docs/content/changelog/   the release notes, also the bodies of the GitHub releases
.github/scripts/pages.mjs  the Pages guardrails of cd.docs and doctor
.github/settings.json     the Pages domain, with HTTPS enforced; actions pinned by SHA required
```

The runner executes committed `dist/` on Node.js 24 without installing dependencies.
Run `npm ci` for development. After changing sources, version or the pinned
Hugs package, run `npm run build` and commit the entire output. CI checks
the bundle, installer template and schema with `npm run check:dist`. The one tool it runs is
`cue`, of the version and sha256 in `@octolab/hugs/cue`, downloaded when the
runner has no such `cue` on `PATH`; `CUE_BIN` names another binary. The site in `docs/` has dependencies of
its own, in `docs/package.json`; the action never loads them. Node 22 or
later locally.

The model is made from the project's GoReleaser configuration, as
godownloader did: `.goreleaser.yml` of the repository at the tag, read
through the API with `cue export`, with GoReleaser's defaults where it says
nothing (`DEFAULTS` of `scripts/config.mjs`, those of the GoReleaser
version `ci` pins, named in `GORELEASER`). A build is of Go or of Rust
(`builder: rust`): the targets of a Rust build are triples, read as
GoReleaser reads them, and their platforms are named as those of Go; what
the installer could not tell apart in an archive of Rust builds is
refused (docs/content/docs/model.md, "The builds of Rust"). Every publication, and
`render --release`, checks the model against the published release
(`verifyPublished()` of `scripts/published.mjs`): every archive of the
model is an asset of the release, and its sum is the one of the release's
checksums file (the asset's `digest` on GitHub for sha256, else the
downloaded bytes). A difference is a refusal, never a wrong installer.
`publish` takes no `dist` and the release needs no `include_meta`; a
`dist/config.yaml` with its `metadata.json` and `artifacts.json` is read
only by `render --dist` and by `check`/`preview`, compared whole and both
ways (`witness()`). The names may use the template subset of `scripts/template.mjs`,
where the tag and the version are only written out, as `${TAG}` and
`${VERSION}`; no other key the model reads may be a template. So the model
of one release is the model of every release with the same configuration:
that is the project's side of the contract, a uniform inventory across
releases, and `since` in the record and the installer is how far back the
installer is said to reach. A change of the defaults table follows a
GoReleaser bump of `ci` and the matrix fixtures of a fresh run.

The installer names no address, and a catalog never parses it: it reads
the record by the schema and serves `install.sh` as an opaque file. The
action reads its own installer back (`readInstaller()`) only to check that
the pair agrees.

The catalog's contract follows octomation/changelog-action and its
changelog, kept in this repository on its own (no shared module):

- the gate: before anything is written, the catalog token reads the
  organization variables shared with the catalog
  (`GET repos/<catalog>/actions/organization-variables`, which needs the
  App's Variables: read; projects mint the token without `permission-*`
  inputs so that it inherits it). One of them, `PUB_INSTALL`, is a JSON
  object of repository id to `owner/repo`, shared with the catalog alone;
  the id of the repository that runs the release, read from GitHub and
  checked against `GITHUB_REPOSITORY_ID`, must be one of its keys. That is
  the whole check: the gate admits publishers, one key per repository
  whatever installers it publishes, and holds no installer names. The value
  is for the reader and decides nothing: a value that is not the caller's
  `owner/repo` is a notice. A renamed or moved repository keeps its id and
  stays admitted, and takes its installer along: its record holds the id.
  Every failure refuses, a failure to read the variable too, and so does a
  key that is not a repository id or a value that is not an `owner/repo`
  (the form before v0.4.0, name to id, is refused with the form it must
  have): nothing unchecked is written, and the job is rerunnable. Messages
  never show the value of the variable;
- the owner of a name: an installer name belongs to one repository, the
  one its line of `ownership.yml` at the root of the catalog gives,
  `<name>: {"<repository id>": "owner/repo"}`: one line per name, sorted
  bytewise, each name once, nothing else (no comments, blank lines or
  indentation), LF and a final newline; an empty file holds no names. The
  grammar is the same in every action of the line, read without a YAML
  dependency (`scripts/ownership.mjs`); the id decides, the label decides
  nothing. Publish reads it at the head the commit is built on, on every
  attempt, after the gate: missing or broken refuses; a line of another id
  refuses (`<name> is held by …`); a line of this id goes on, and a label
  that is not the current `owner/repo` is written again in the same commit
  (a notice); no line claims the name in the same commit as the record,
  unless records of another id are there, or files with no readable id
  (fail closed). A record or a file of the history of another id than the
  line refuses too: publish never replaces another repository's record or
  history. The first publication writes a line; a maintainer reserves a
  name by hand; only removing the line frees it, a revoke does not. The
  gate never reads the file. `command: check` with `catalog-repository`
  and `preview --catalog-repository` read the public file without a token,
  else through the API, and say yours, free or held (a refusal), or that
  it is not readable;
- the showcase: before the gate, publish reads `hugs.json` of the catalog
  at the head of `main`. A catalog without it, of another `type` than
  `install`, or whose `schema` is lower than the contract the action
  writes (`CONTRACT` of `scripts/schema.mjs`) is refused with the fix for
  its owner; nothing else of `hugs.json` is read: the site is the catalog's;
- the directories: `catalog/<name>/` holds `index.json`, `install.sh`, and
  `icon.svg` exactly when the record names it; `history/<name>/` holds
  `<tag>.json`, the file of each version (`#InstallVersion`), and
  `install.<layout>.sh`, the installer of an earlier layout while a version
  uses it. A publication writes them and deletes anything else there in
  one commit, and reads nothing else of the catalog but the ref of `main`.
  A publication of the record's tag rewrites the record, the installer and
  the file of the version from the repository and the release as they are
  now (`listed_at` and `sha` stay; another `sha` is a refusal), `publish`,
  or writes nothing, `unchanged`; one of an older tag writes only its
  version file, `history`; a prerelease or a draft is `skip`. An empty
  input `tag` is the latest stable release, read through the API. Nothing
  rewrites a record between publications: the hub does not follow the
  repositories;
- the record: `catalog/<name>/index.json`, the card, `#InstallRecord` of
  the contract (`schema: 1`, `type: install`), built at run time
  with the core of the hub (`scripts/core.mjs`): the
  description on GitHub gives the emoji and what the project is, the https
  homepage the URL, the topics the axes, `README.md` at the tag the title
  and the description, `docs/public/icon.svg` at the tag the icon; then
  `written_by`, the action and its version, the facts of the channel, and
  `neighbors`: the JSON array of the input `links`, the link steps of the
  release merged by `jq -s '.' .hub-links/*.json`, each checked against
  `#Neighbor`. A link to the catalog of the run is dropped with a note; a
  link that is not of the contract, a second link of one type into one
  showcase, or links that are not an array refuse the publication; no
  links: `[]`. The record and the file of a version hold no address and no
  command. A value that does not fit is `null` with a
  warning: publish fails only on the identity, the showcase, the
  admission, the model against the published release, the artifact, the
  links, and the record and the version file by the schema. It is written in
  the canonical bytes of `canonical()` and checked with `cue vet -d
  '#InstallRecord'` against `dist/schema/hugs/` before the commit. It is
  rewritten with the installer by every publication of the current tag:
  one record per name, its versions in `history/<name>/`, no tags in the
  catalog. A card or a file of a version of an earlier action (`publisher`,
  `link`, `install`, or `schema: 2`) is data of the previous contract and is
  refused: the project publishes again once the catalog has moved to the
  contract; there is no rewrite in place;
- the schema and the check: `dist/schema/hugs/` is the schema package of the
  Hugs contract, copied without a change; `#InstallRecord` is the card,
  `#InstallVersion` the file of a version, `#InstallRef` the link, and
  `install-action check [--root DIR]` its check. The npm
  package ships both (`files` in `package.json`) with `examples/catalog/`,
  and a catalog pins the package `github:octomation/install-action` to the
  commit of a release tag, with the version in a comment, and runs the check before it
  deploys: the files of each directory, the schema, a fit icon (`scripts/svg.mjs`), the
  directory is the name, `since` no later than `tag`, the installer agrees
  with its record (the `OWNER/REPO` it downloads from is the record's
  repository, or an earlier name GitHub confirms by the id:
  `GET /repos/OWNER/REPO`, with `GITHUB_TOKEN` or `GH_TOKEN` when set; no
  confirmation, the network down included, is a refusal); in
  `history/<name>/` every file passes `#InstallVersion`, is of the
  repository of the line of the name in `ownership.yml`, names
  an installer that exists and installs it, the file of the record's tag
  agrees with the record, and a history without a record is a refusal;
  `ownership.yml` is there and parses, every name with records has a line,
  and every record and version file carries the id of its line. The
  check reads no organization variable: `PUB_INSTALL` is for publish. `publish` runs the same functions on its directory
  before the commit, so what a catalog refuses, the action refused first. A
  change of the schema is a change of the contract every catalog follows:
  see Versions;
- the commit trailers `Source: <owner>/<repo>@<commit>` and
  `Publisher: octomation/install-action@vX.Y.Z`, after `Platforms:`; the
  headline `chore(<name>): install <tag>`, or `chore(<name>): list <tag>`
  for an older tag;
- the publisher's side, which the skill writes: `.github/workflows/cd.hub.yml`
  (the area `# hub:link:<channel> v1` in `# hub:links`, whose step writes
  one `#InstallRef` to `.hub-links/<channel>.json`, the area
  `# hub:publish:<channel> v1` with the job in `# hub:publish`; the channel
  is `install` unless the publisher names another), the job `hub` of the
  release workflow that calls it, and the job `hub-check` of CI;
  `revoke.mjs` of the skill deletes `catalog/<name>/` and
  `history/<name>/` of the hub `--hub-repository` names in one commit; it
  leaves `PUB_INSTALL` as it is and prints, for the owner, the command that
  removes the publisher's key, which stops every installer of that
  repository. The skill knows no hub of its own.

The catalog is the caller's: `catalog-repository` is required to publish
and to link, and it is all a publisher says. Nothing in the action names a catalog,
reads a property of it but the type and the contract of its `hugs.json`, or reserves a name: which names a catalog serves is
its owner's rule. The catalog must belong
to an organization, since the gate is an organization variable, and
publish runs on Linux or macOS, the platforms `cue` is pinned for, with
access to github.com.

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
`tests/fixtures/dist` and `tests/fixtures/matrix`, and the model of each bare
configuration with the one of GoReleaser's `config.yaml`: a GoReleaser
release that changes its output or a default shows up there first; refresh
the fixtures from that run and `DEFAULTS` with it. The fresh run of the
Rust case is opt-in, `INSTALL_ACTION_RUST=1` with `cargo` and `rustup` on
`PATH`, since GoReleaser adds the targets to the toolchain: run it with a
toolchain of its own (`RUSTUP_HOME`, `CARGO_HOME` in a temporary
directory). The records
of the tests go through the real `cue` against `dist/schema/hugs/`: the
`cue` of `CUE_BIN`, else the one on `PATH` when it is the pinned version,
else the pinned release, downloaded once and checked by its sha256: tests
run cue only through `ensureCue`, never by name.

`tests/proof.sh OWNER/REPO TAG` proves the installer on a published release:
it clones the tag into a temporary directory, runs GoReleaser there with no
publishing and a scrubbed environment, renders the installer, installs on the
host into the temporary directory and, with docker running, in throwaway
Debian and Alpine containers, and compares each binary with the official
archive byte for byte. It writes `report.md` in its directory.

`ci` runs actionlint, the tests and the action itself (`command: render` on
`tests/fixtures/maintainer`) on every push and pull request, and monthly:
the installer it renders installs octomation/maintainer v0.6.1 on Linux
amd64 and arm64 and Alpine; on both macOS architectures only when `ci` is
dispatched by hand with `macos`: macOS is hygiene, a hosted macOS runner may
wait long in the queue, and no push, release or publication waits for it. `cd` publishes the
release of a version tag after running all of `ci` on the tag as a reusable
workflow; see Releasing. Its job `hub`
calls `cd.hub.yml`, the layout every OctoLab hub shares, which publishes the
skill `install-action` to the skills hub (octolab/skills) through
skills-action and announces the release on the changelog, with the links of
the other channels; `ci` checks it in its job `hub-check`. skills-action's skill
wrote those areas; the install channel is not connected here: this
repository is no GoReleaser project and has no installer. `cd.docs` builds the site on every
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
job that needs it. Every `uses:` in the workflows and templates is pinned
to a full commit SHA with the version in a comment (`@<sha> # vX.Y.Z`);
`npx github:owner/repo#<sha>` likewise. Dependabot moves the `uses:` pins;
the connection skill writes the publisher's pins on the action itself.
`.github/settings.json` requires it of the repository
(`actions.sha_pinning_required`). The actionlint image is pinned by its
digest, Node.js, Go and GoReleaser to exact patch versions; the templates
hold only `__PIN__`, and the block `hub:install` the skill's version:
`connect.mjs` resolves the tag of the skill's version to its commit at
every run (`git ls-remote`, an annotated tag peeled) and writes
`@<sha> # vX.Y.Z` and `npx …#<sha> … # vX.Y.Z`, or the tag with a note
without the network or the tag, which the next run replaces; in this
repository itself the areas call `./`; `persist-credentials: false` on every checkout; no `${{ }}`
inside `run:`, values reach the shell through `env:`.

## A catalog refused the publication

A project's `install` job fails with

```text
octolab/install does not admit <owner>/<repo> (repository <id>). The owner of octolab admits it: id="$(gh api repos/<owner>/<repo> -q .id)" && v="$(gh variable get PUB_INSTALL --org octolab)" && v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r <owner>/<repo> 'if type=="object" and all(keys[]; test("^[1-9][0-9]*$")) and all(.[]; type=="string") then . + {($id): $r} else error("PUB_INSTALL is not in the form {\"<repository id>\": \"owner/repo\"}") end')" && gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL -f value="$v" && gh variable get PUB_INSTALL --org octolab | jq -e --arg id "$id" '.[$id] != null'. Then run the job again.
```

The catalog doesn't admit that repository yet. The command in the message
admits it: it reads `PUB_INSTALL`, adds the pair of the repository's id and
its `owner/repo`, writes the value back with `PATCH`, which leaves the
repositories the variable is shared with as they are, and reads it again to
show the id is there; every step must succeed before the next, so an empty
read never overwrites the gate, and its `jq` fails unless the value is
already of the form (every key an id, every value a string), so it never
makes a gate of both forms. The read-back does not make two concurrent
edits safe: one owner edits the gate at a time (the procedure is in
docs/content/docs/reference.md, "Administering the gate"). When the catalog has no `PUB_INSTALL` shared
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
rerun publishes. `PUB_INSTALL: a key is not a repository id` is a gate of
the form before v0.4.0, names to ids: the owner rewrites it as ids to
`owner/repo`. `the installer name <name> belongs to another repository` is
not a gate problem: the catalog's records hold the name for another
repository; set the `name` input to another name. A message that
the variables are not readable or could not be read is about the App or
GitHub, not the project: it says what to fix, and the rerun is the same.

## Versions

A release is a signed tag `vX.Y.Z`, never moved or deleted. Consumers pin
the commit of the tag (`@<sha> # vX.Y.Z`, written by the skill) and
Dependabot proposes the next one, so tag every change that consumers should
get, and only those. No floating major tag: nothing pins it.

The version describes the contract for the workflows that call the action
and for the catalogs that pin its schema and run its check: its inputs,
outputs, the installer and the record it writes, the directory, the check,
and what it accepts. The series
starts at `v0.1.0`: the contract is not stable until it has been proven in
practice, and 1.0.0 is a separate decision.

| Change | Before 1.0 | After 1.0 | Examples |
|:-------|:----------|:----------|:---------|
| a fix inside; callers change nothing | patch | patch | retry logic, an error message, a fix of the installer |
| something new; existing calls work as before | patch | minor | a new optional input or output, a new archive format |
| callers must change their workflow, or a release that passed before is now refused | minor, named as breaking | major | an input renamed, removed or made required, a new token permission, a stricter rule, a schema a catalog must follow |

Before 1.0, a release that breaks the contract opens the next minor: v0.3
broke it in patches while it settled, and the gate of repository ids opens
v0.4. A fix or something new is a patch of the current minor. The release
note and tag message name each breaking part plainly, `breaking:` first.
1.0.0 is a separate decision, taken when the contract holds.

A new action version rewrites the
installer of the next release, and of a rerun: its `# generator:` line
changes.

`version` in `package.json` is the action's version: the
`Publisher: octomation/install-action@vX.Y.Z` of its commits, the
`written_by` of its records
and its `# generator:` line, whatever ref a workflow pins. A test keeps it
at the newest release note or ahead of it, and `cd` refuses a tag that
differs from it.

### The markers of the skill

The hub skills keep their text in a project between markers: a block of
`AGENTS.md`, `<!-- hub:<name> v1 -->` to `<!-- /hub:<name> -->`, and a
region of a workflow, `# hub:<name> v1` to `# /hub:<name>`. The number in a
marker is v1 and stays v1. This is a hard rule:

- Never raise the number because the text, the form or a pin between the
  markers changed. A skill tells an outdated block or region by what it
  holds and rewrites it, and a project connected earlier follows by running
  the skill again; the release note says so.
- The number moves only when nothing else can keep an earlier release of a
  skill from touching what a later one wrote. That is the maintainer's
  decision: ask before the change and wait for the answer in words. It is
  never the choice of whoever writes the code, and never a way to make a
  migration easier.
- The commit that raises a number says why nothing else would do. A review
  refuses a marker above v1 that comes without that decision, and a release
  does not go out with one.

## Releasing

<!-- hub:presentation v1 -->
### How the hubs present this project

The OctoLab hubs (Go modules, skills, the Homebrew tap, install scripts) build this project's card from what this repository publishes. Nothing is written by hand in the hubs, so keep these in order.

Once:

- **Repository description** — one line, `<emoji> <what it is>.` Every hub shows it.
- **Website** — the https address of the project's site, if it has one.
- **Topics** — declare the axes with topics of the form `<axis>--<value>`: one `kind--<kind>` (a template repository needs none: the Template flag says it), one `theme--<theme>`, at most one `family--<family>`, optionally one `series--<slug>` within that family, and `status--<status>` when the project is not active. An archived project is declared by the Archived flag. The prefixes `kind--`, `theme--`, `family--`, `series--`, `status--` are reserved. Values are open; the ones in use today are:
  - kinds: `cli`, `app`, `action`, `service`, `library`, `research`, `catalog`, `template`, `site`
  - themes: `agents`, `dev-workflow`, `knowledge`, `productivity`, `go-toolkit`, `platform`
  - families: `octolab`, `tact`, `sparkle`, `hugs`, `lifeos`
  - statuses: `experimental`, `legacy`
- **Project guides** — `.github/hugs.json` may hold `{"guides":{"human":"docs/","agent":"docs/agents/"}}`. Supply either path or both, relative to the HTTPS website. Remove or adapt this file when creating a project from a template. Activate guides or series only once every target showcase accepts them.
- **README** — open it with `# Name` and a paragraph about the project before the first subheading. The hubs take the title from that heading and the description from that paragraph. For them to get both: the heading is a `#` line, not `<h1>` and not an underlined title, and not a generic word (`Tool`, `Service`, `Module`, `Library`, `Template`, `Project`); the paragraph stands outside a quote, is not set wholly in bold or italics, and is at most 400 characters. A quote, badges and a bold line in the header are fine, but none of them becomes the description.
- **`docs/public/thumb.png`** — PNG, 2400×1260 or 1200×630, at most 2 MiB. Use the same file as the site's `og:image`.
- **`docs/public/icon.svg`** — a square mark, at most 64 KiB, no scripts and no external references.

For every release:

- If the project publishes a GitHub release, title it `<tag> — Slogan.` with a slogan of at most 48 characters, the same as the heading of the release note. The hubs show the slogan as "what is new". A project released by a tag alone needs nothing here.
- Before creating the tag, run `command: check` of every hub action this repository uses and fix what it refuses; read its warnings.
- The release publishes to every hub this repository uses in one run: `cd.yml` calls `.github/workflows/cd.hub.yml` after the release is built. The `check` steps run in CI on every pull request and push to `main`.

Between releases the hubs do not follow this repository: a change of the description, website or topics reaches them only when the project publishes again. To update the cards without a new release, run the `Hubs` workflow (`.github/workflows/cd.hub.yml`) by hand; an empty tag means the latest stable release.
<!-- /hub:presentation -->

<!-- hub:skills v1 -->
### Agent skills

This project's agent skills are published to the skills hub with `octomation/skills-action`: the `skills` job of `.github/workflows/cd.hub.yml` publishes the released tag, the step `Link skills` there tells the other channels of the release what this one publishes, and the `Check skills` step of the CI job `hub-check` checks every pull request. The hub shows a card per tool. Install its native Antigravity plugin directly with `agy plugin install https://github.com/<owner>/<showcase>/tree/main/plugins/<tool>`. Reinstall to update. Codex, Claude Code and `npx skills` use the same skills.

- Keep each skill in `skills/<name>/SKILL.md`. Its `name` matches the folder and `metadata.tool` names the plugin. List all names in `skills`, primary first, or omit it for one same-name skill. The field `metadata.version` equals the release tag without `v`, and `metadata.tool-version-range` names the tool versions the skill works with.
- Keep the body of every `SKILL.md` within 24,000 UTF-8 bytes after frontmatter and trimming outer whitespace. Move details into linked references. Both `check` and `publish` enforce the limit.
- Give every skill `metadata.summary`: one line of at most 160 characters for people, next to the description for agents; and `metadata.platforms` (`macos linux windows`, separated by spaces): the tool's platforms for the main skill, the same or fewer for an extra skill.
- Keep `skills`, `platforms`, `embedded`, `binary`, `binary-agents`, `mcp` and `guide` in sync in `Check skills` and the `skills` job. Keep `skills` in sync in `Link skills` too. `catalog-repository` names the hub in `Link skills` and the `skills` job; `Check skills` takes `event-file: ${{ github.event_path }}` and makes zero network calls; `publish` writes only to a hub whose `hugs.json` is of the type `skills`.
- Only with `embedded: true`, list the agents the binary actually supports in `binary-agents` (space-separated `antigravity`, `codex`, `claude-code`). Omit it when unknown or until the publisher and showcase both read `surface.agents`.
- A release that was published keeps its skills: to change them, release a new version. Running `Hubs` by hand with the tag of the version the hub holds writes its card again from the repository and the release and keeps the published skills; with an older tag the hub published, it writes that version's file in the history of the hub and leaves the card and the skills, and an older version the hub never published is refused. Either run may also write this repository's line for the plugin name in the hub's `ownership.yml`.
- When `publish` is refused because the hub does not admit this repository, its message carries the command for an owner of the hub's organization (`PUB_SKILLS`, one key per repository, whatever tools and skills it publishes). Once it has run, rerun the failed job. When it is refused because the plugin name, the tool, is held by another repository in the hub's `ownership.yml`, name the tool otherwise, or ask the hub's maintainer to move the line; the first publication claims a free name. An extra skill may share its name with a skill of another plugin.
<!-- /hub:skills -->

Immutable releases are on for the repository: while a published release
exists its tag can't be moved or deleted, and it gets a release attestation
from GitHub. Deleting the release unlocks the tag, but its name can never be
used again; our own rule is stricter: releases and tags stay. Even before
the release, nobody but the repository admin can move or delete a `v*` tag:
the ruleset `release tags` refuses it from the moment the tag is pushed. On
`main`, the ruleset `main` requires signed commits and linear history and
refuses deletion and force pushes. The repository admin bypasses both
rulesets, so the maintainer can reword a pushed commit or fix anything by
hand.

1. `ci` is green on `main`.
2. Write `docs/content/changelog/vX.Y.Z.md`: a heading `# vX.Y.Z — Slogan.`
   with a slogan of at most 48 characters, and what changes for the
   workflows that call the action and the catalogs that pin its schema. A
   front matter may hold a one-line `description` of at most 400 characters,
   the text of the announcement. `cd` checks the note with
   octomation/changelog-action's own command, `command: check`: the heading
   is the release title, the rest the release body, which Dependabot quotes
   in its pull requests. Bring the site along: the
   label of `docs/public/thumb.png` (see `docs/README.md`), `version` in
   `package.json` unless a commit before set it, and every pin of the
   previous version; only old notes may keep it:

   ```sh
   grep -rn 'vX\.Y\.W' README.md docs/README.md docs/site.config.mjs docs/content/docs docs/landing docs/scripts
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
   `package.json`), checks its note and `docs/public/thumb.png` in the `note`
   job, which may only read, by octomation/changelog-action with
   `command: check` and the same inputs as the announcement, which adds
   the links of the hub as its neighbours (an
   announcement that would be refused never gets a release; a tag already
   released skips it), runs every job of `ci` on it, publishes the release
   with the title and the body the check gave, and its job `hub` then
   publishes the skill and announces the release:

   ```sh
   git tag -s vX.Y.Z -F "$annotation"
   git tag -v vX.Y.Z
   git push --atomic origin main vX.Y.Z
   ```

   For a tag pushed before `cd` existed, or after it failed:
   `gh workflow run cd.yml -f tag=vX.Y.Z`.
5. `cd` is green: `release` checks that the release is immutable and
   `gh release verify vX.Y.Z` passes; then the job `changelog` of
   `cd.hub.yml`, `hub / Changelog (<owner>/<repo>)` in the run, writes the
   record of the release, with the picture and the links of its other
   channels, into each changelog of its list through
   octomation/changelog-action, with a token of the OctoLab Releaser App
   (`OCTOLAB_RELEASER_CLIENT_ID`, `OCTOLAB_RELEASER_KEY`; without them the
   job fails). The changelog admits `install-action` by
   its repository id in `PUB_CHANGELOG`. A failed announcement is rerun
   alone (`gh run rerun <run-id> --job <id>`), or by a run of the workflow
   `Hubs` from `main` for the tag
   (`gh workflow run cd.hub.yml --ref main -f tag=vX.Y.Z`); a second run of
   the same release writes nothing. Dependabot bumps
   `octomation/changelog-action` in the job `note` of `cd.yml` and the job
   `changelog` of `cd.hub.yml` together; `tests/cd.test.mjs` keeps the two
   at one version and fails on any checkout or import of changelog-action
   under `.github`.
6. Update the pin in the projects' workflows: run the skill again, which
   pins the commit of the new tag, or let Dependabot do it. No patch release
   is made for the skill's own pin: it reads the commit of its tag itself.
   A release that adds a required input requires it in `command: check`
   too, the step `Check install` of `hub-check`, so a Dependabot bump fails
   on its pull request, before a tag of the project. v0.3.4 drops
   `catalog-url` and requires `catalog-repository` in link, and its link
   step writes a ref of the contract: a bump alone does not change the
   areas, so run the skill again. v0.4.0 changes the form of the gate,
   `PUB_INSTALL` of repository id to `owner/repo`, and no value is valid
   for both versions: the switch is one step, the rewrite of the variable
   (the one-liner is in the release note of v0.4.0) together with every
   publisher's pin and the catalog's check pin, which drops `--gate`. After
   the rewrite v0.3.4 refuses with `PUB_INSTALL holds a value that is not a
   repository id`; before it v0.4.0 refuses with `PUB_INSTALL: a key is not
   a repository id; …`.

Until `cd` publishes the release, the tag is not locked: if `cd` fails, fix
the cause and dispatch it again, or delete the tag before anyone pins it.

## Updating Hugs

The [shared update procedure](https://github.com/octolab/hugs/blob/main/hub/README.md#updating-a-publisher) uses the one Hugs pin in `.github/actions/hugs/action.yml`. Check uncommitted bundles with `npm run check:dist -- --working-tree`. CI also compares the committed tree.
