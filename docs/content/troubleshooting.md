---
title: Troubleshooting
description: What each warning, notice and error of the action, the render and check commands and the installer means, and how to fix it. Credentials, inputs, the release and its configuration, the release model and its witness, the repository, the gate in PUB_INSTALL, the record and its schema, since, the action's directory in the catalog, and the installer on the user's machine.
---

# Troubleshooting

Every refusal of the action names its reason in an `::error::` annotation of
the job, and most name the fix. The messages below are quoted as the action
and the installer write them, with your values in place of `<…>`;
`<catalog>` is the `catalog-repository` input, such as `octolab/install`. A
refusal exits 1, a usage error 2.

## Green, but nothing was published

**`OCTOLAB_RELEASER_CLIENT_ID and OCTOLAB_RELEASER_KEY are not available to this repository`**

The credentials check of the job found no secrets. Make them available to
the repository as organization or repository secrets; see
[Get started](/quick-start/#2-make-the-releaser-credentials-available).

**`<tag> is a prerelease: the installer installs stable releases only, nothing to publish`**

As intended: `vX.Y.Z-…` tags are not published. The stable release will be.

**`<owner>/<repo> <tag> is a prerelease on GitHub: the installer installs stable releases only`**

The tag looks stable, but the release is marked as a prerelease, by hand or
by GoReleaser’s `release.prerelease`. Unmark it on GitHub and run the job
again, if it is meant to be stable.

**`<catalog> already installs <owner>/<repo> <newer>; <tag> is older, nothing to do`**

A `backport`: the catalog installs a newer release, and this older one
doesn’t take its place. Nothing to fix.

**`catalog/<name> already holds this installer and its record`**

`unchanged`: a rerun of a release the catalog already installs, by the same
action version, with the same description and homepage of the repository
and the same `since`. Nothing to fix. A run that logs only the record’s
diff is a `publish` of the record alone.

**`catalog/<name> holds the installer of <tag> by octomation/install-action@<newer>, newer than octomation/install-action@<older>; nothing to do`**

`unchanged`: a rerun of the release with an older pin of the action, after a
newer one published it. The newer installer and its record stay. Nothing to
fix; update the pin. With the input `since`, the message adds that the
claim is not applied: publish with the newer version to apply it.

## The inputs

**`publish needs the input(s): token, catalog-repository, source-tag`**, **`catalog-repository is required: the catalog the installer is published to, owner/name`**

`token` is the catalog token: pass `${{ steps.catalog.outputs.token }}` of
the mint step. `catalog-repository` names the catalog, such as
`octolab/install`: there is no default. `source-tag` is empty only when
`github.ref_name` is, so pass it explicitly.

**`catalog-repository <repo> is not owner/name`**

Pass the catalog as `owner/name`, such as `octolab/install`.

**`source-tag <tag>: release tags look like vX.Y.Z`**

The tag is not a stable version, or the job runs on a branch, where
`github.ref_name` is the branch name: pass `source-tag`, as the
[dispatch](/quick-start/#publish-a-tag-again) does.

**`since <since>: release tags look like vX.Y.Z`**, **`since <since> is later than <tag>: an installer installs from a release up to its own`**

The `since` input is a release tag no later than `source-tag`, or empty.

**`name "<name>": kebab-case, at most 64 characters, e.g. maintainer`**

The `name` input, or the repository name it defaults to, is not a catalog
name. Set `name` to lowercase letters and digits joined by `-`.

**`config names the configuration in the repository, for a publication without dist; with dist the action reads the config.yaml GoReleaser wrote there`**

Pass `config` or `dist`, not both.

**`dry-run must be true or false, not <value>`**

Pass a boolean: `dry-run: true`, or an expression that yields one.

**`command must be publish or render, not <command>`**

There are two commands; `publish` is the default.

**`render needs the dist or the source-tag input`**

`command: render` reads a `dist` directory or the release of `source-tag`.

**`the caller repository <repo> is not owner/name`**, **`repository "<repo>" is not owner/name`**

The action runs outside a GitHub workflow, or an input holds something else
than `owner/name`.

**`<dir>/metadata.json: not found; is <dir> the dist directory of a GoReleaser run?`**

The `dist` input points at a directory without GoReleaser’s output. It is
relative to the workspace: `dist`, after a GoReleaser step in the same job.
In a job of its own, leave `dist` out and let GoReleaser upload the files.

**`<dir>/config.yaml: not found; GoReleaser v2 writes it beside metadata.json`**

The `dist` directory has the metadata but not the configuration GoReleaser
ran with. Most often a workflow that builds in one job and publishes in
another passes only `dist/metadata.json` and `dist/artifacts.json` between
them as an artifact: add `dist/config.yaml` to the upload. Otherwise it is
a directory of an older GoReleaser, or files copied by hand: run
GoReleaser v2, or leave `dist` out and let the action read the
configuration at the tag.

## The release

**`<owner>/<repo>: no published release <tag>; run the installer job after GoReleaser has published it`**

The release doesn’t exist yet, or the token can’t see it. Give the job
`needs: [ release ]`, and keep `github-token` able to read the repository:
the workflow’s token with `contents: read` is.

**`<owner>/<repo> <tag>: the release is a draft; publish it first`**

GoReleaser’s `release.draft: true` leaves the release unpublished, and the
installer can’t download a draft’s assets. Publish the release, then run the
job again.

**`<owner>/<repo> <tag>: the release has no metadata.json; set release.include_meta: true in .goreleaser.yml, or pass the dist input`**

The same for `artifacts.json`. Set `include_meta`, for the next release; to
publish this one, run the action as a step after a GoReleaser run of the same
tag with `dist: dist`.

**`<owner>/<repo> <tag>: <file> could not be downloaded`**, **`<owner>/<repo> <tag>: <file> is not JSON: <reason>`**

The asset is gone or is not GoReleaser’s file. Look at the release’s assets;
another tool may have uploaded a file of the same name.

**`<owner>/<repo> <tag>: no GoReleaser configuration (.goreleaser.yml, .goreleaser.yaml, goreleaser.yml, goreleaser.yaml); set the input config to its path, or pass the dist input`**, **`<owner>/<repo> <tag>: no <path>; set the input config to the path of the GoReleaser configuration`**

The repository at the tag has no configuration where GoReleaser looks for
it, or at the path of `config`. Set `config` to the path GoReleaser runs
with (`goreleaser release --config <path>`).

**`<owner>/<repo> <tag>: <path> is not a file`**, **`<owner>/<repo> <tag>: <path> is too large to read through the API`**

The path is a directory, or a file over the 1 MB the contents API returns.
Name the file with `config`, or publish from `dist`.

**`metadata.json is of <tag>, not <source-tag>: the dist of another release`**

The `dist` directory, or the release’s `metadata.json`, belongs to another
tag. Run GoReleaser for `source-tag`, or pass the tag the files are of.

**`<owner>/<repo> <tag>: the release has no <file>, …; the installer would download nothing`**

The model names a file the release doesn’t have: an asset deleted after
the release, a `dist` from another run, or a release made with
`--skip=publish` and uploaded by hand. Upload the missing files to the
release, or publish the next release.

## The release model

`<configuration>` is `.goreleaser.yml`, the path of `config`, or
`dist/config.yaml`. [The release model](/model/) has the rules behind each
message.

**`<configuration> does not describe <tag>: <os/arch>: the configuration gives <X>, GoReleaser built <Y>`**

The witness: the action’s reading of the configuration differs from what
GoReleaser built for the release. On the path without `dist`, the
configuration at the tag is not the one GoReleaser ran with (another path,
a `--config` flag of the release job: set `config`), or GoReleaser applied
a default other than v2.20.3’s: publish from `dist`, whose `config.yaml`
has GoReleaser’s own defaults. Otherwise it is a reading the action gets
wrong: report it with the message.

**`<configuration>: version <n>; the action reads GoReleaser configurations of version: 2`**

Add `version: 2` and keep the configuration valid for GoReleaser v2
(`goreleaser check`).

**`<configuration>: not YAML cue reads: <reason>`**, **`<configuration>: not a mapping`**

The file doesn’t parse. `goreleaser check` names the line.

**`<configuration>: no project_name; GoReleaser guesses it from Cargo.toml, go.mod or the git remote, which the action does not read: set project_name`**

Set `project_name`. A publication with a witness takes the one of
`metadata.json`; a preview can’t.

**`<configuration>: project_name "<name>" is not a plain name`**

The installer quotes nothing but letters, digits and `._+-`. Rename the
project.

**`<configuration>: <key>: "<value>" is a template; the action reads a plain value here, so that a release decides nothing`**

A key the model reads, other than a name, is a template, such as
`skip: '{{ eq .Version "1.2.3" }}'` or a templated `checksum.disable`.
Write the value: a release must not decide what is built.

**`<configuration>: <key> "<template>": <action>: <field or function>, which the action does not read: the templates of an installer use …`**

A name uses a field or a function outside the [list](/model/#templates):
`.Env`, `.Date`, `.Commit`, `.Major`, a variable, `printf` and the rest.
Write the name with the fields of the list.

**`<configuration>: <key> "<template>": <action>: <function> takes .Version, which differs per release; a release must not decide a name, so it may only be written out`**, and the same of a condition over `.Version` or `.Tag`

The name branches on the release, or transforms its version. Write
`{{ .Version }}` or `{{ .Tag }}` as they are.

**`<configuration>: <key> "<template>": <action>: title takes "<value>"; the action title-cases a single word of ASCII letters and digits`**

`title` of a value with punctuation, `_` or spaces: GoReleaser breaks it
into words by Unicode rules the action doesn’t follow. Title-case one word
of letters and digits, or write the name as it should be.

**`<configuration>: <key> "<template>": <action>: .<Field> is not set in <key>`**

GoReleaser doesn’t set that field there, such as `.Os` in
`checksum.name_template`, or `.Binary` in `builds[].binary`.

**`<configuration>: builds[<i>].builder: <builder>; the action reads the builds of Go`**, **`<configuration>: builds[<i>].buildmode: <mode> builds a library, not a program an installer installs`**

Only Go builds of programs are installed. Leave the other builds out of the
archives the installer takes, with `ids`.

**`<configuration>: <key>: its platforms hold different numbers of binaries, which GoReleaser refuses without allow_different_binary_count`**

Make the builds of the archive cover the same platforms, or set
`allow_different_binary_count`.

**`<configuration>: checksum.disable: the installer verifies every download; keep checksum enabled`**

Remove `checksum.disable`: the installer verifies every archive.

**`<configuration>: checksum.split: split checksum files; the installer reads one combined file`**

Remove `checksum.split`: the installer reads one checksums file.

**`<configuration>: no archive or uploaded binary; GoReleaser builds nothing to install`**

The configuration archives nothing: every build skipped, or every archive
`meta: true`.

**`<configuration>: no archive with the id(s) <ids>; the ids are <known ids>`**

The `ids` input names an archive the configuration doesn’t have. Use one of
the ids the message lists: the `id` of an entry of `archives`, `default`
unless set.

**`<configuration>: <os/arch> has the archives <name> (id <id>) and <name> (id <id>); choose one with the ids input`**

Two entries of `archives` build for the same platform. Set `ids` to the one
the installer should download; see
[one build per platform](/model/#one-build-per-platform).

**`<configuration>: <os/arch> has <n> uploaded binaries (<name>, …); the installer downloads one file per platform, put the binaries in an archive`**

`formats: [ binary ]` with several builds uploads a file per build, and the
installer downloads one file per platform, whatever the builds’ CPU levels.
Put the builds in one archive, or choose one archive with `ids`.

**`<configuration>: "<name>" is not a plain file name`**

An archive name holds a space or another character the installer doesn’t
quote. Change `name_template`.

**`<configuration>: <name>: format "<format>" is not one the installer unpacks (…)`**

A format such as plain `xz` or `7z`, and the only format of that archive: a
second, supported format in `formats` would have been taken instead. Use
`tar.gz`, the default, or another of the list.

**`<configuration>: <name>: a gz holds one binary, not <n>`**

A `gz` archive of several builds. Use an archive format such as `tar.gz`.

**`<configuration>: <name>: binary "<path>" is not a plain path`**, **`<configuration>: <name>: wrap_in_directory "<path>" is not a plain path`**

A binary or the wrapping directory holds `.`, `..` or a character the
installer doesn’t quote. Change the `binary` of the build, or
`wrap_in_directory`.

**`<configuration>: <name>: the binaries <path> and <path> both install as <base name>, one over the other; give the builds different binary names`**

Two builds in one archive have binaries of the same file name in different
directories. The installer puts every binary into one directory under its
base name, so the second would overwrite the first. Give the builds
different `binary` names.

**`<configuration>: <name> is not in the checksums file; add its id to checksum.ids, or leave it out with the ids input`**

`checksum.ids` leaves this archive out of the checksums file, so the
installer could never verify it. Add the archive’s id to `checksum.ids`, or
remove `checksum.ids`; or choose other archives with `ids`.

**`<configuration>: checksum file "<name>" is not a plain file name`**

Change `checksum.name_template`.

**`<configuration>: checksum algorithm <algorithm> is not one the installer verifies (sha256, sha512)`**

Set `checksum.algorithm` to `sha256`, the default, or `sha512`; `sha3-256`,
`blake2b` and the others are not verified by the installer.

**`<configuration>: two platforms share a file name`**

`name_template` doesn’t name the platform. Put `{{ .Os }}` and `{{ .Arch }}`
in it, and `{{ .Arm }}` for arm.

**`metadata.json: version <version> is not the version of <tag>: a snapshot run, a prefixed tag or a version template, not a release whose installer computes its version from its tag`**

The metadata is of `goreleaser release --snapshot`, of a tag with a prefix,
or of a release whose `version_template` changes the version. Publish from
a `vX.Y.Z` tag whose version is the tag without its `v`; the render command
accepts a snapshot.

**`metadata.json: project_name "<name>" is not a plain name`**, and the same of `tag` and `version`; **`metadata.json: not an object`**, **`artifacts.json: not a list`**, **`<file>: not JSON: <reason>`**

The files are not GoReleaser’s, or name the project with characters the
installer doesn’t quote. Use the files GoReleaser wrote, unchanged.

**`<value>: not a plain name`**

The owner or the name of the repository holds a character the installer
doesn’t quote. Rare; ask a catalog maintainer.

## The repository

**`<owner>/<repo>: the repository is not readable with the github-token`**, **`<owner>/<repo>: GitHub reports no repository id`**

The action reads the workflow’s repository for its id, its description and
its homepage. Keep `github-token` the workflow’s token, or one that reads
the repository.

**`<owner>/<repo> has id <id>, but the workflow runs in repository <id>`**

The repository GitHub reports under that name is not the one the workflow
runs in: a `github-token` of another account, or a name that now belongs to
another repository. Run the job in the repository of the release with its
own token.

## The gate

Every message of the gate fails the run before anything is written. Its
fix is a change of `PUB_INSTALL`, the App or the mint step, then a rerun of
the failed job, `gh run rerun <run-id> --failed`.

**`<catalog> does not admit <name> from <owner>/<repo>. The owner of <org> admits it: … Then run the job again.`**

`PUB_INSTALL`, shared with the catalog, has no `<name>`. The message
carries one command for an owner of the organization, with your name and
repository in it; for octomation/maintainer in octolab/install:

```sh
id="$(gh api repos/octomation/maintainer -q .id)" \
  && v="$(gh variable get PUB_INSTALL --org octolab)" \
  && v="$(printf '%s' "$v" | jq -ce --arg p maintainer --argjson id "$id" '. + {($p): $id}')" \
  && gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL -f value="$v" \
  && gh variable get PUB_INSTALL --org octolab | jq -e --arg p maintainer --argjson id "$id" '.[$p] == $id'
```

It reads the repository’s id and the variable, adds the pair, writes the
value back with `PATCH`, which keeps the repositories the variable is
shared with, and reads it again. Each step runs only when the one before
succeeded, so a failed read never overwrites the variable. The last step
shows the pair is there; it doesn’t make two edits at the same time safe,
so one owner edits the variable at a time, while no publication of the name
runs (see [administering the registry](/reference/#administering-the-registry)).
When the name is not yours, the gate is not the problem: set another `name`.

**`<catalog> has no PUB_INSTALL shared with it, so it admits no installer. If <org> has PUB_INSTALL, its owner shares it with the catalog: …. If it has none, the owner creates it with the first installer: …. Then run the job again.`**

The catalog sees no gate: the organization has no `PUB_INSTALL`, or it is
not shared with the catalog. The message has two commands, for an owner of
the organization. When the variable exists, the first adds the catalog to
the repositories it is shared with, and changes nothing else:

```sh
gh api -X PUT orgs/octolab/actions/variables/PUB_INSTALL/repositories/$(gh api repos/octolab/install -q .id)
```

When it doesn’t, the second creates it with the first pair, shared with
the catalog alone, and reads it back:

```sh
id="$(gh api repos/octomation/maintainer -q .id)" \
  && cid="$(gh api repos/octolab/install -q .id)" \
  && v="$(jq -cn --arg p maintainer --argjson id "$id" '{($p): $id}')" \
  && gh api -X POST orgs/octolab/actions/variables -f name=PUB_INSTALL -f value="$v" -f visibility=selected -F "selected_repository_ids[]=$cid" \
  && gh variable get PUB_INSTALL --org octolab | jq -e --arg p maintainer --argjson id "$id" '.[$p] == $id'
```

GitHub refuses the `POST` when the variable exists, so it never overwrites
one. Both commands fail with 409 when `PUB_INSTALL` exists with another
visibility, shared with all or all private repositories: change its
repository access to selected repositories in the organization's settings
first, then share it. After sharing an existing variable, a name it lacks is refused with
the message above, and its command adds the name.

**`<catalog> admits <name> for another repository, not <owner>/<repo>; set the name input to another name, or the owner of <org> moves the name`**

`PUB_INSTALL` maps the name to another repository id. Choose another
`name`. If the other repository is a former home of the project, the owner
of the organization changes the id in the variable.

**`<catalog>: PUB_INSTALL is not valid JSON; the owner of <org> fixes the variable`**, **`<catalog>: PUB_INSTALL is not a JSON object of installer name to repository id; …`**, **`<catalog>: PUB_INSTALL holds a value that is not a repository id; …`**

The variable is broken for every project of the catalog. The message never
shows the value: the owner reads it with
`gh variable get PUB_INSTALL --org <org>` and fixes it, an object such as
`{"maintainer": 325270885}` whose values are positive integers.

**`<catalog>: the token cannot read the organization variables shared with it (403); grant the App the repository permission Variables: read and mint the token without permission-* inputs, or wait out a rate limit, then run the job again`**

The catalog token may not read the gate. Either the Releaser App lacks
Variables: read on the catalog (an owner of the App adds it, and an owner
of the organization accepts the new permission on the installation), or
the mint step narrows the token: remove every `permission-*` input from it.
A 403 is also a rate limit: wait, then rerun. A 401 is a token that is
empty, expired or of another App.

**`<catalog>: the organization variables are not readable (404); the catalog must belong to an organization, with the App installed on it; then run the job again`**

The catalog belongs to a personal account, which has no organization
variables, or the App is not installed on the catalog repository, or the
token was minted for another one. Keep the catalog in an organization,
install the App, mint the token with the catalog’s `owner` and
`repositories`, and rerun.

**`<catalog>: the organization variables could not be read (<status>); run the job again`**

The API failed otherwise: a server error or the network. Nothing was
written; rerun the job.

## The record

**`<owner>/<repo>: the emoji <emoji> of the description is not one the schema takes; the record goes without one`**

A warning: the description starts with a pictograph longer than 8 code
points, or one with an ASCII character, a letter or a digit in it. The record has
`"emoji": null`, and the installer is published. Start the description
with a single emoji to show one.

**`<owner>/<repo>: the homepage "<url>" is not an https URL with a host and plain characters; the record goes without one`**

A warning: the repository’s homepage is not https, has no host, or holds a
space or another character the schema doesn’t take. The record has `"url": null`,
and the installer is published. Set an https homepage in **About** on the
repository’s page.

**`<owner>/<repo> <tag>: the release has no publication time`**

GitHub reports no `published_at` for the release. Publish the release, then
rerun the job.

**`the record of <name> does not pass schema/install.cue: …`**

The record the action built fails its own schema, and nothing was written;
the lines after the message are `cue vet`’s. It is a bug of the action, or a
value it should have refused earlier: report it with the lines.

**`cue v0.18.0 has no pinned build for <os>/<arch>; run the job on Linux or macOS`**, **`downloading cue_v0.18.0_<os>_<arch>.tar.gz: <status>`**, **`cue_v0.18.0_<os>_<arch>.tar.gz: sha256 <sum> is not the pinned <sum>`**

The action checks the record with `cue` v0.18.0: the runner’s own when it
is that version, else the release archive from GitHub. Run the job on
Linux or macOS, amd64 or arm64; rerun after a failed download; a sha256
that differs is an archive that is not the pinned one, and nothing was
written.

## Since

**`<tag> installs from <tag>, no longer from <since>: <why>; set the input since to …`**

A warning, and the run publishes: the range of the installer starts again
at this release, because a stable release in between was never published
through the action, the layout changed, or the pair in the catalog was not
whole. If the releases in between keep the layout of this one, publish it
again with the input `since` set to the oldest of them; the action checks
their files.

**`<catalog>: the installer of <tag> says it installs from <since>, and <this tag> is of another layout: set the input since to <tag>, or to a release after <this tag> that you vouch for, and publish <tag> again`**

A late publication of an older release shows that the catalog’s installer
claims a range it is wrong about. Nothing is written. Dispatch the
publication of `<tag>` with `since` set as the message says, from a
workflow that has the input (see the
[dispatch](/quick-start/#publish-a-tag-again)); a rerun of the old run
keeps the old input.

**`since <since>: <owner>/<repo> has no published stable release <since>`**

The claim names no release. Pass the tag of a published stable release.

**`since <since>: <owner>/<repo> <release> has no <files>, which the installer of <tag> would ask for; set since to a release after <release>`**

A release in the claimed range has another layout. Claim a later release.

**`since <since>: the installer of <older> in catalog/<name> is of another layout than <tag>, and <older> is not older than <since>; set since to a release after <older>`**

The record the run replaces shows a release of another layout inside the
claimed range. Claim a release after it.

**`<owner>/<repo>: the releases are not readable with the github-token`**

The action reads the project’s releases to keep or check `since`. Keep
`github-token` the workflow’s token, or one that reads the repository.

## The catalog

**`catalog/<name> holds the installer of <other> (repository <id>); <catalog> admits <name> for <owner>/<repo> now, so this run replaces it`**, **`catalog/<name> holds no readable record; this run replaces what is there`**

Notices: the gate gave the name to this repository, and the run replaces
what another repository, or a hand, left there.

**`catalog/<name> is not a whole pair: <problems>. This run writes it again`**

A warning: the directory has a stray file, misses the installer, or holds
an installer that disagrees with the record. The run writes the pair again
and deletes the rest.

**`catalog/<name> holds the record of <newer>, newer than <tag>, and the pair is not whole: <problems>. This run cannot make the installer of <newer>: rerun the release of <newer>`**

Nothing is written: the installer of the newer release is the one to
repair. Rerun the `install` job of that release, or dispatch it.

**`catalog/<name> would not pass install-action check after this commit: <problems>`**

The directory the commit would leave fails the catalog’s check. Nothing was
written; it is a bug of the action: report it with the lines.

**`<catalog>: catalog/<name> is not a directory; a maintainer has to look at it`**, **`<catalog>: catalog/<name>/<path> is nested too deep; a maintainer has to look at it`**

A file stands where the directory goes, or the directory holds a deep
tree. A catalog maintainer removes it.

**`<catalog>: no main branch, or the token can't read it`**

The token can’t read the catalog. Mint it with the catalog’s `owner` and
`repositories`, such as `owner: octolab` and `repositories: install`, and
check that the Releaser App is installed on the catalog.

**`graphql: 403 …`**, **`graphql: 200 [{"type":"FORBIDDEN", …}]`**, **`GET /repos/<catalog>/…: 401 …`**

The API refused the token. The App needs **Contents: read and write** and
**Variables: read** on the catalog, and the mint step no `permission-*`
inputs; a 401 is a token that is empty, expired or of another App.

**`main of <catalog> kept moving; 5 attempts failed, run it again`**

Other projects published at the same time, five times in a row. Rerun the
job.

**`<owner>/<repo>: the commit of <tag> not found`**

`metadata.json` has no full commit hash, and GitHub has no commit for the
tag. Check that the tag exists on GitHub.

## The render and check commands

**`--repository: unknown is not owner/name`**

The command found no repository: no `--repository`, no `GITHUB_REPOSITORY`,
no `origin` remote on GitHub. Pass `--repository OWNER/NAME`.

**`--dist and --release exclude each other`**, **`--config FILE makes a preview; --dist reads the config.yaml GoReleaser wrote there`**

Pass one source.

**`--config FILE needs --tag TAG: the release the preview names its files after`**, **`--tag goes with --config FILE; --dist and --release take the tag of the release`**

A preview names its files after a tag you give; the other sources have
their own.

**`<file>: not found`**

The `--config` file doesn’t exist.

**`--since <since> is later than <tag>`**

`--since` is no later than the tag of the release.

**`unknown command <command>`**, **`Unknown option '<flag>'`**, **`--gate takes required, not <value>`**

The usage follows the message. The commands are `render` and `check`.

**`preview: the installer of <tag> made from <file> with the defaults of GoReleaser v2.20.3; nothing GoReleaser built is compared with it`**

Not an error: `--config FILE --tag TAG` previews a configuration.

**`note: <version> is a snapshot of <tag>; the installer names files by the version of the release it installs`**

Not an error: the dist directory is of a snapshot, and the installer is
printed anyway.

**`PUB_INSTALL is not set: --gate required checks every record against it`**

`check --gate required` runs without the variable, or with an empty one:
pass it in the environment, from `vars` in a workflow.

**`<n> record(s): each a whole pair; their admission is not checked: PUB_INSTALL is not set, and --gate required makes that a failure`**

Not an error: the check passed without the gate, as on a pull request from
a fork, and says what it left out. A deploy runs with `--gate required`.

**`catalog/<name>/<file>: a file the contract does not name; the directory holds index.json and install.sh only`**, **`catalog/<name>: no install.sh`**, **`catalog/<name>: no index.json`**

A stray or missing file. The next publication of the name writes the pair
and deletes the rest; a catalog maintainer can do the same by hand.

**`catalog/<name>/index.json does not pass schema/install.cue: …`**, **`catalog/<name>/index.json: the record of <other> in the directory of <name>`**, **`catalog/<name>/index.json: since <since> is later than tag <tag>`**, **`catalog/<name>/index.json: project.url "<url>" is not an https URL with a host`**

A record the contract refuses: written by hand, or by a writer of another
schema. Fix it, or publish the name again.

**`catalog/<name>/install.sh does not agree with index.json: <key> is <value> in index.json, <value> in install.sh; …`**, **`install.sh is not an installer of install-action`**

The pair was edited apart. Publish the name again.

**`catalog/<name>: PUB_INSTALL does not admit <name>`**, **`catalog/<name>: PUB_INSTALL admits <name> for another repository; the record is of <owner>/<repo> (repository <id>)`**

A record the gate doesn’t admit: a name removed from the variable before
its record was taken over, or given to another repository. Follow the
[administration](/reference/#administering-the-registry) of the registry.

## The installer

The installer prints its messages to stderr, prefixed with the project’s
name: `maintainer: error: …`. `-d` logs each download and the checksum, `-x`
traces every command.

**`this installer installs <name> from <since>; older releases are at https://github.com/<owner>/<repo>/releases`**

The tag is older than the oldest release this installer installs: an older
release may name its archives another way. Download it from the release
page, or ask the project to vouch for it with `since`.

**`neither curl nor wget is installed`**

Install one of them, or download the script by other means and run it with
`sh`: it needs one of them for the release, too.

**`no sha256sum, shasum or openssl to verify sha256`**

The machine has no tool to hash the archive. Install coreutils, perl’s
`shasum` or openssl.

**`<tag>: not a release tag`**, **`GitHub answered <tag>: not a release tag`**

A tag holds letters, digits and `._+-` only. Check the tag given after the
flags; the second means a mirror answered with something else than a
release.

**`no release <tag> at https://github.com/<owner>/<repo>/releases`**, **`no release latest at …`**

There is no release of that tag, or the project has no stable release yet,
or github.com is out of reach. With `INSTALLER_GITHUB_URL`, check the
mirror.

**`<os>/<arch> is not supported by <owner>/<repo> <tag>; supported: <platforms>`**

The release has no build for this machine, nor one it also runs
([platforms](/installer/#platforms)). Install from source, or ask the project
for the platform.

**`cannot download <url>`**

The archive or the checksums file is missing from the release, or the
network failed. A release that named its files another way than the
release the script was generated from, inside the range it claims, fails
here: install that tag from its archive by hand, and tell the project, whose
range is wrong about it.

**`<checksums> has no sha256 for <file>`**, **`<file>: sha256 is <got>, <checksums> expects <want>`**

The download doesn’t match the release’s checksums: a broken download, a
proxy that rewrote it, or an asset replaced after the release. Nothing was
installed. Run it again; if it persists, tell the project.

**`<file> is zstd-compressed: install zstd`**, **`<file> is a zip archive: install unzip`**

Install the tool, then run the script again.

**`<file>: tar cannot list it`**, **`<file>: tar cannot extract it`**, **`<file>: zstd cannot decompress it`**, **`<file>: unzip cannot list it`**, **`<file>: unzip cannot extract it`**, **`<file>: gunzip cannot decompress it`**, **`cannot copy <file>`**

The archive passed its checksum, so it is the release’s; the machine’s tool
can’t read it, or the temporary directory is full. `-x` shows the command.

**`<file> has a member outside its directory: <member>`**

The archive holds an absolute path or a `..` part. Nothing was unpacked; tell
the project. busybox `tar` strips a leading `../` itself, so under busybox
such a member lands inside the temporary directory instead of failing.

**`<file> has a link or a special file: <listing line>`**

The archive holds a symbolic or hard link, a device or a fifo; the line is
the one `tar -tv` or `unzip -Z` printed. Nothing was unpacked: a link could
write, or install, a file outside the archive. Tell the project.

**`<file>: <path> has another name, a hard link`**

The binary has a second name after extraction. The installer installs only a
file with exactly one name; tell the project.

**`<file>: <path> is a symbolic link`**, **`<file> has no <path>`**

The archive doesn’t hold the binary where the configuration said it would.
The release’s archives changed after the script was generated: tell the
project, whose next release publishes a matching installer.

**`install: cannot create regular file '<bindir>/<binary>': Permission denied`**

The directory is not writable. Run the script with `sudo` for a system
directory, or choose one of your own:

```bash
curl -sSf https://install.octolab.org/maintainer | sudo sh -s -- -b /usr/local/bin
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin
```
