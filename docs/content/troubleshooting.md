---
title: Troubleshooting
description: What each warning, notice and error of the action, the render, check, preview and link commands and the installer means, and how to fix it. Credentials, inputs, the release and its configuration, the release model and its check against the published release, the repository, the gate in PUB_INSTALL, the card, the record and the links of the other hubs, since, the action's directories in the catalog and the history, command check before the tag, command link, the check of a catalog, and the installer on the user's machine.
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

**`<catalog> installs <owner>/<repo> <newer>; <tag> is older: this run writes its version into history/<name>/, the record stays`**, **`history/<name> already holds <tag>`**

The decision `history`: the catalog installs a newer release, and this older one
doesn’t take its place; it is listed in the history, in a commit
`chore(<name>): list <tag>`, or was already. Nothing to fix.

**`catalog/<name> already holds this installer and its record, and history/<name> its version`**

`unchanged`: a rerun of a release the catalog already installs, by the same
action version, with the same card (what the repository, `README.md`, the
icon and the release say), the same inputs, the same links and the same
`since`. Nothing to fix. A run that logs only the record’s diff is a
`publish` of the record alone: the repository or the release says
something new.

**`catalog/<name> holds the installer of <tag> by octomation/install-action@<newer>, newer than octomation/install-action@<older>; nothing to do`**

`unchanged`: a rerun of the release with an older pin of the action, after a
newer one published it. The newer installer and its record stay. Nothing to
fix; update the pin. With the input `since`, the message adds that the
claim is not applied: publish with the newer version to apply it.

## The inputs

**`publish needs the input(s): token, catalog-repository, catalog-url`**, **`check needs the input catalog-url: the https address of the catalog's site, …`**, **`catalog-repository is required: the catalog the installer is published to, owner/name`**, **`catalog-url is required: the https address of the catalog's site, such as https://install.octolab.org, where the card's link and the commands of the history point`**

`token` is the catalog token: pass `${{ steps.hub.outputs.token }}` of
the mint step. `catalog-repository` names the catalog, such as
`octolab/install`: there is no default. `catalog-url` is the address of the
catalog's site, the same as the step `Link install` passes, such as
`https://install.octolab.org`: since v0.3.3 the card carries its own link,
and `publish` writes it; `check` asks for it before the tag, so a pin
bumped without it fails `hub-check` on its pull request. Run the skill
again: it adds the input to the job `install` and to the step `Check
install`. The tag needs no input: an empty
`tag` is the latest stable release; `cd.hub.yml` passes
`${{ needs.tag.outputs.tag }}`.

**`<owner>/<repo> has no stable vX.Y.Z release to publish`**

The input `tag` is empty and the repository has no published stable
release, or none the `github-token` can read. Pass the tag, or publish the
release first.

**`publish takes no dist since v0.3.1: the model is the one of .goreleaser.yml at the tag, checked against the assets and the checksums of the release; remove the input and the upload of dist`**

A workflow of v0.3.0 or of an early v0.3.1 pin. Remove `dist` from the
step, and the upload and download of the artifact between the jobs; the
release needs no `include_meta` either. The skill’s `cd.hub.yml` is the
current shape.

**`command must be check, publish, link or render, not describe: install-action has no describe since v0.3.1; to update the record without a release, publish the tag again (workflow_dispatch of cd.hub.yml)`**

The catalog no longer rewrites records on its own, and a publisher no
longer runs `describe`. Remove the step or the scheduled workflow, and
publish the record’s tag again, `gh workflow run cd.hub.yml -f tag=<tag>`,
when the card should change without a release.

**`catalog-repository <repo> is not owner/name`**

Pass the catalog as `owner/name`, such as `octolab/install`.

**`tag <tag>: release tags look like vX.Y.Z`**

The input `tag` is not a stable version. Pass the released tag, as
`cd.hub.yml` does, or leave it empty for the latest stable release. A
workflow that still passes `source-tag` gets the runner's warning about an
unexpected input: the action reads only `tag`.

**`since <since>: release tags look like vX.Y.Z`**, **`since <since> is later than <tag>: an installer installs from a release up to its own`**

The `since` input is a release tag no later than the tag, or empty.

**`name "<name>": kebab-case, at most 64 characters, e.g. maintainer`**

The `name` input, or the repository name it defaults to, is not a catalog
name. Set `name` to lowercase letters and digits joined by `-`.

**`dry-run must be true or false, not <value>`**

Pass a boolean: `dry-run: true`, or an expression that yields one.

**`command must be check, publish, link or render, not <command>`**

There are four commands; `publish` is the default.

**`render needs the dist or the tag input`**

`command: render` reads a `dist` directory or the release of the tag.

**`the caller repository <repo> is not owner/name`**, **`repository "<repo>" is not owner/name`**

The action runs outside a GitHub workflow, or an input holds something else
than `owner/name`.

**`<dir>/metadata.json: not found; is <dir> the dist directory of a GoReleaser run?`**

`command: render` or `check` with a `dist` input that points at a
directory without GoReleaser’s output. It is relative to the workspace:
`dist`, after a GoReleaser step in the same job. Leave `dist` out to
render from the release.

**`<dir>/config.yaml: not found; GoReleaser v2 writes it beside metadata.json`**

The `dist` directory has the metadata but not the configuration GoReleaser
ran with: a directory of an older GoReleaser, or files copied by hand. Run
GoReleaser v2, or leave `dist` out.

## The release

**`<owner>/<repo>: no published release <tag>; run the installer job after GoReleaser has published it`**

The release doesn’t exist yet, or the token can’t see it. Give the job
`needs: [ release ]`, and keep `github-token` able to read the repository:
the workflow’s token with `contents: read` is.

**`<owner>/<repo> <tag>: the release is a draft: the installer installs published stable releases only`**, **`<owner>/<repo> <tag>: the release is a draft; publish it first`**

A notice and a green `skip` of `publish`, a refusal of `render --release`: GoReleaser’s `release.draft: true` leaves the
release unpublished, and the installer can’t download a draft’s assets.
Publish the release, then run the job again. GitHub shows a draft only to a
token that may push to the repository; to any other token it is a missing
release, the message above.

**`<owner>/<repo> <tag>: no GoReleaser configuration (.goreleaser.yml, .goreleaser.yaml, goreleaser.yml, goreleaser.yaml); set the input config to its path`**, **`<owner>/<repo> <tag>: no <path>; set the input config to the path of the GoReleaser configuration`**

The repository at the tag has no configuration where GoReleaser looks for
it, or at the path of `config`. Set `config` to the path GoReleaser runs
with (`goreleaser release --config <path>`).

**`<owner>/<repo> <tag>: <path> is not a file`**, **`<owner>/<repo> <tag>: <path> is too large to read through the API`**

The path is a directory, or a file over the 1 MB the contents API returns.
Name the file with `config`.

**`<owner>/<repo> <tag>: the release has no <files>, which the model of .goreleaser.yml at <tag> names; the installer would download nothing`**

The model of the configuration at the tag names a file the release doesn’t
have: an asset deleted after the release, a release made with
`--skip=publish` and uploaded by hand, a configuration at another path or
a `--config` flag of the release job (set `config`), or a GoReleaser whose
defaults differ from v2.20.3’s (write the key in the configuration). Look
at the names the message lists against the release’s assets; upload the
missing files, or publish the next release. A name the action gets wrong
is a bug: report it with the message.

**`<owner>/<repo> <tag>: <checksums> has no line for <name>`**

The checksums file of the release doesn’t list an archive of the model:
`checksum.ids` leaves it out, or the file was replaced. The installer
could never verify the archive. Fix `checksum` for the next release.

**`<owner>/<repo> <tag>: the <algorithm> of <name> is <sum>, but <checksums> says <sum>; the installer would refuse the download`**

The asset is not the file the checksums file was written for: replaced
after the release, or uploaded by another tool under the same name. The
installer would refuse it too. Upload the right file, or publish the next
release.

**`<owner>/<repo> <tag>: <checksums> could not be downloaded`**, **`<owner>/<repo> <tag>: <name> could not be downloaded to check its sum`**

The asset is listed but its download failed: the API or the network. Run
the job again.

## The release model

`<configuration>` is `.goreleaser.yml`, the path of `config`, or
`dist/config.yaml` of `render --dist`. [The release model](/model/) has the
rules behind each message.

**`<configuration> does not describe <tag>: <os/arch>: the configuration gives <X>, GoReleaser built <Y>`**

The witness of `render --dist`, or of the snapshot of `check`: the action’s
reading of `dist/config.yaml` differs from what GoReleaser built in that
run. It is a reading the action gets wrong: report it with the message.

**`<configuration>: version <n>; the action reads GoReleaser configurations of version: 2`**

Add `version: 2` and keep the configuration valid for GoReleaser v2
(`goreleaser check`).

**`<configuration>: not YAML cue reads: <reason>`**, **`<configuration>: not a mapping`**

The file doesn’t parse. `goreleaser check` names the line.

**`<configuration>: no project_name; GoReleaser guesses it from Cargo.toml, go.mod or the git remote, which the action does not read: set project_name`**

Set `project_name`. `render --dist` takes the one of `metadata.json`; a
publication and a preview can’t.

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

**`metadata.json: project_name "<name>" is not a plain name`**, and the same of `tag` and `version`; **`metadata.json: not an object`**, **`artifacts.json: not a list`**, **`<file>: not JSON: <reason>`**

The files are not GoReleaser’s, or name the project with characters the
installer doesn’t quote. Use the files GoReleaser wrote, unchanged.

**`<value>: not a plain name`**

The owner or the name of the repository holds a character the installer
doesn’t quote. Rare; ask a catalog maintainer.

## The repository

**`<owner>/<repo>: the repository is not readable with the github-token`**, **`<owner>/<repo>: GitHub reports no repository id`**

The action reads the workflow’s repository for its id and its card: the
description, homepage, topics and license, and `README.md` and
`docs/public/icon.svg` at the tag. Keep `github-token` the workflow’s
token, or one that reads the repository.

**`<owner>/<repo> has id <id>, but the workflow runs in repository <id>`**

The repository GitHub reports under that name is not the one the workflow
runs in, the workflow’s `GITHUB_REPOSITORY_ID`: a `github-token` of another
account, or a name that now belongs to another repository. `publish` and
`command: check` both refuse it. Run the job in the repository of the
release with its own token.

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

**`<owner>/<repo> <tag>: <field>: form error, <code> (<detail>): <hint>`**, **`<owner>/<repo> <tag>: <field>: warning, <code>: <hint>`**

A warning of `publish`: the card read from the repository has a value
declared wrongly (a form error: two `kind--` topics, an invalid value of an
axis, `status--archived`, an icon that is not one a hub takes) or missing
(a warning: no `kind--` topic, no emoji in the description, no README
paragraph). The field is `null` in the record, and the installer is
published. The hint says what to change, such as `keep one kind--… topic` or
`start the description of the repository with an emoji and a space`;
[The hubs](/hubs/#what-a-project-prepares) lists what a project prepares.
`command: check` refuses the same form errors before the tag.

**`<owner>/<repo>: the repository declares kind--service, but the GoReleaser configuration has no service block in brews; the record keeps the declared kind service`**, **`<owner>/<repo>: the GoReleaser configuration has a service block in brews, but the repository declares kind--<kind>; declare kind--service; the record keeps the declared kind <kind>`**

A warning: the topic `kind--…` contradicts the channel, GoReleaser’s
`service` block under `brews`. Fix the topic, or the configuration.

**`links: none given; the record goes without neighbors`**, **`links: not JSON (<reason>); the record goes without neighbors`**, **`links: not a JSON object of hub to link; the record goes without neighbors`**

A warning: the input `links` is empty, or not the output of the job
`links` of `cd.hub.yml`. The record has no `neighbors`; the installer is
published. Pass `${{ needs.links.outputs.links }}`.

**`links.<hub>: no https url of one line and at most 2048 characters; the link is dropped`**, **`links.<hub>.install: not a list; dropped`**, **`links.<hub>.install: an element without an id; dropped`**, **`links.<hub>.install: the <id> command is not one line of at most 512 characters; dropped`**, **`links.<hub>.<fact>: not a value a link takes; the fact is dropped`**

A warning: the link of another hub, one of its commands or one of its
facts is not one a link may carry. The rest of `neighbors` is written. The
fix is in that hub’s action; the next publication takes the corrected
link. A command of an id outside the shared list, an unknown field and a
hub this catalog does not show go without a word.

**`version-command "<command>" is not one of the binaries with plain arguments, separated by single spaces; …`**, **`version-command "<command>" runs <bin>, which is not one of the binaries: <binaries>; …`**, **`notice is longer than 200 characters; the record goes without a notice`**, **`notice is not one line: …; the record goes without a notice`**

A warning of `publish`, and a refusal of `command: check`: the input is
not one a record takes, and the record has `null`. Fix the input.

**`<owner>/<repo> <tag>: the release has no publication time`**

GitHub reports no `published_at` for the release. Publish the release, then
rerun the job.

**`<owner>/<repo>: the commit of <tag> not found`**

GitHub has no commit for the tag, the record’s `sha`. Check that the tag
exists on GitHub.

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
claims a range it is wrong about. Nothing is written. Set `since` as the
message says, in the areas of `cd.hub.yml` (`connect.mjs --since <tag>`
writes it into `check`, `link` and `publish` alike), and publish `<tag>`
again from the `Hubs` workflow (see
[Publish a tag again](/quick-start/#publish-a-tag-again)); a rerun of the
old run keeps the old input.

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

## The history

**`history/<name>/<tag>.json is of the commit <sha>, and <tag> points at <sha> now: a tag is never moved; delete the file only if the release is really another one`**

The tag was moved, or deleted and created again, after its version was
listed. Nothing is written. Tags of a release are never moved: tag a new
release instead. Only a catalog maintainer deletes the file, and only when
the release really is another one.

**`history/<name>/<tag>.json is installed by catalog/<name>/install.sh, which this run replaces, and no installer of its layout is left to install it; publish <tag> again first`**

A version of the history relies on the current installer, and this
release changes the layout without keeping one that installs it. Publish
`<tag>` again, which saves the installer of its layout, then this release.

**`the installer rendered for <tag> does not install <tag>: a bug of the action`**

Report it with the log.

**`history/<name> would not pass install-action check after this commit: <problems>`**

The history the commit would leave fails the catalog’s check: a file
left by hand, or a bug of the action. Nothing was written; the lines are
the problems of [the check](#the-render-and-check-commands).

## Check before the tag

`command: check` and `install-action preview` print the record the catalog
would get, then refuse with `check refuses:` (the action) or one
`refused: …` line each (the command), followed by the problems:

**`axis kind: cli`**, **`axis family: —`**, **`note: kind clii is not one of the values in use (cli, app, …); a new value is fine, a typo is not`**

Not an error: the axes `check` read from the topics, one line each, `—`
when there is none, and a note for a value no project uses yet. The
vocabularies are open; fix the topic if it is a typo.

**`topics: <n> of 20 places taken`**, **`topics: <n> of 20 places taken, <m> needed, <k> missing: remove <k> topic(s) first`**, then such as **`project.kind: form error, multiple-values (cli, service): keep one kind--… topic`**

The line before a refusal for the topics says how many of the 20 topics
GitHub keeps are taken and how many the card still needs. Keep one topic
of each axis, `<axis>--<value>` with a double dash, and remove topics first
when there is no room.

**`<field>: form error, <code> (<detail>): <hint>`**

A value of the card declared wrongly, such as `icon: form error,
external-reference`: the publication would write `null`. Do what the hint
says, or see [The hubs](/hubs/#what-a-project-prepares). A line
`warning: <field>: warning, <code>: <hint>` is only printed.

**`the repository declares kind--service, but the GoReleaser configuration has no service block in brews`**, **`the GoReleaser configuration has a service block in brews, but the repository declares kind--<kind>; declare kind--service`**

The topic `kind--…` contradicts the channel. Fix the topic, or the
configuration.

**`the GoReleaser configuration: <reason>`**

The configuration of the working copy is one the [release model](/model/)
refuses; the reason is the same as at a publication.

**`since <since>: release tags look like vX.Y.Z`**

The input `since` is a release tag, `vX.Y.Z`, or empty.

**`version-command "<command>" printed no version <version> (<output>)`**

The command ran on the archive of the snapshot build in `dist` for this
machine and printed no snapshot version, such as `0.6.3-SNAPSHOT-<sha>`.
Pass a command that prints the version.

**`version-command "<command>" is not checked: no dist with an archive for the platform of the runner (goreleaser release --snapshot --clean writes one)`**, **`version-command "<command>" is not checked: <dist> has no archive for the platform of the runner`**

A warning: run `goreleaser release --snapshot --clean` and
`preview --path . --dist dist` locally: no other step runs the command,
`publish` writes it as given.

**`<dist> is stale: what GoReleaser built there is not what <config> makes; run goreleaser release --snapshot --clean again`**

A warning: the snapshot in `dist` is of another configuration than the
working copy’s. Build it again.

**`<owner>/<repo> has id <id>, but the workflow runs in repository <id>`**

The identity, as `publish` checks it: see [The repository](#the-repository).

A refusal of the gate, when `token` and `catalog-repository` are given, is
one of [the gate](#the-gate)’s messages.

## Link

**`no link: <tag> is no stable vX.Y.Z: the catalog installs stable releases only`**, **`no link: <owner>/<repo> is private: nothing private goes into the links of the hubs`**, **`no link: <owner>/<repo> has no published release <tag>`**, **`no link: <owner>/<repo> <tag> is a prerelease on GitHub: the catalog installs stable releases only`**, **`no link: <owner>/<repo> has no stable vX.Y.Z release`**, **`no link: <owner>/<repo> could not be read`**

A notice, and a green step with the decision `none`: there is no link, no
`link-file` and an empty output `link`, so the other hubs get no block
about this installer. That
is the rule for a private repository or a release the catalog does not
install. The last one is the API or the token: rerun the job. The step
`Link install` is `continue-on-error: true`, so a failure of it never
stops the publications.

**`catalog-url "<url>": the https address of the catalog's site, such as https://install.octolab.org, with no path`**

A usage error of `command: link`: pass `catalog-url` as the skill writes
it, and the tag.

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

The usage follows the message. The commands are `render`, `check`,
`preview` and `link`.

**`--hub: the root of a working copy of the hub`**, **`--hub reads the records of the hub; it takes no --tag, …`**, **`<dir>/catalog: no directory catalog/; --hub takes the root of a working copy of the hub`**

`link --hub DIR --catalog-url URL` takes the root of a checkout of the
catalog and nothing else. A line `warning: <file>: not a record of <name>`
names a record it skipped. A line `notice: <owner>/<repo>
(repository <id>) has <n> names in the hub: the link is of <name>, the main
one; not of <names>` is not an error: one repository, one link.

**`preview: the installer of <tag> made from <file> with the defaults of GoReleaser v2.20.3; nothing GoReleaser built is compared with it`**

Not an error: `--config FILE --tag TAG` previews a configuration.

**`note: <version> is a snapshot of <tag>; the installer names files by the version of the release it installs`**

Not an error: the dist directory is of a snapshot, and the installer is
printed anyway.

**`PUB_INSTALL is not set: --gate required checks every record against it`**

`check --gate required` runs without the variable, or with an empty one:
pass it in the environment, from `vars` in a workflow.

**`--gate required needs --catalog-url URL: the https address of the catalog's site, …`**

A usage error, exit 2: where the admission is required, the site is too.
Add `--catalog-url https://install.octolab.org`, or the catalog's own
address, to the check of the deploy.

**`<n> record(s): each a whole pair; their admission is not checked: PUB_INSTALL is not set, and --gate required makes that a failure`**

Not an error: the check passed without the gate, as on a pull request from
a fork, and says what it left out. A deploy runs with `--gate required`.

**`catalog/<name>/<file>: a file the contract does not name; the directory holds index.json and install.sh, and icon.svg when the record names it`**, **`catalog/<name>: no install.sh`**, **`catalog/<name>: no index.json`**, **`catalog/<name>: no icon.svg, which index.json names`**

A stray or missing file. The next publication of the name writes the set
and deletes the rest; a catalog maintainer can do the same by hand.

**`catalog/<name>/icon.svg: not an icon a hub takes (https://install-action.octolab.org/hubs/): <code> (<detail>)`**

The icon is too large, not SVG, or holds a script, an event attribute or
an external reference. A publication never writes such an icon: the file
was put there by hand. Publish the name again; the project fixes
`docs/public/icon.svg` first.

**`catalog/<name>/index.json: a card of schema 2, which install-action v0.3.1 to v0.3.2 wrote; the card is schema 1 now, with its link: publish <name> again, or rewrite the cards: install-action rewrite --root . --catalog-url <catalog-url>`**, **`catalog/<name>/index.json: a card of schema 1 without its link: publish <name> again, or rewrite the cards: …`**

The catalog pins v0.3.3 or later, and the card was written by v0.3.1 to
v0.3.2, as `schema: 2` without `link`: since v0.3.3 the card of every hub
is `schema: 1` and carries its link. Rewrite every card of the catalog and
every file of its history in place, without the network, in the commit
that moves the pin, then check:

```sh
npx -y github:octomation/install-action#v0.3.3 rewrite --root . --catalog-url https://install.octolab.org
npx -y github:octomation/install-action#v0.3.3 check --root . --catalog-url https://install.octolab.org
```

Or publish the name again with v0.3.3 (`gh workflow run cd.hub.yml -f
tag=<tag>` in the project), which writes the same bytes. The installers
keep theirs either way. A project still on v0.3.1 to v0.3.2 writes `schema: 2` again
at its next publication: move it to v0.3.3 by running the skill.

**`catalog/<name>/index.json: a record of the form install-action v0.1.0 to v0.3.0 wrote, which no version reads any more: publish <name> again, or remove catalog/<name>/ (revoke)`**

A record older than the common core, with `name` at the top. `rewrite`
cannot make a card of it, since the core comes from the repository: publish
the name again, or revoke it with the skill’s `revoke.mjs`.

**`catalog/<name>/index.json: link.url "<url>" is not <catalog-url>/catalog/<name>/, the page of <name> by the rule of addresses; …`**, **`catalog/<name>/index.json: link.install is not what the rule of addresses gives for <name> at <site>, …; …`**, **`catalog/<name>/index.json: link.url is of <site>, and the catalog is served at <catalog-url>; …`**, **`the links of the cards are of <n> sites, and a catalog is served at one: …`**

The card's link is not the one the rule of addresses gives: the page
`<catalog-url>/catalog/<name>/` and the commands of `<catalog-url>/<name>`,
`curl` and `wget`, all cards at one site, the one of `--catalog-url` when
the check is given it. The card was edited by hand, or published with
another `catalog-url`. Rewrite the cards with the catalog's address, as
the message says, or publish the name again with the right `catalog-url`.

**`catalog/<name>/index.json: the card's link is of <site>, and this run publishes for <catalog-url> (catalog-url): a catalog is served at one site. …`**

A refusal of `publish`, before it writes anything: the card already in the
catalog points to another site than the input `catalog-url` of this run.
Usually the job has a typo or the address of another hub: pass the address
the catalog's cards name, as the message says. When the catalog has really
moved, its owner rewrites its cards first with `install-action rewrite
--root . --catalog-url <new address>`, then the project publishes again.

**`catalog/<name>/index.json does not pass schema/install.cue: …`**, **`catalog/<name>/index.json: the record of <other> in the directory of <name>`**, **`catalog/<name>/index.json: since <since> is later than tag <tag>`**

A record the contract refuses: written by hand, or by a writer of another
schema. Fix it, or publish the name again.

**`catalog/<name>/install.sh does not agree with index.json: <key> is <value> in index.json, <value> in install.sh; …`**, **`install.sh is not an installer of install-action`**

The pair was edited apart. Publish the name again.

**`catalog/<name>/install.sh does not agree with index.json: install.sh downloads from <owner>/<repo>, index.json is of <owner>/<repo> (repository <id>), and <why>`**

The installer downloads from another name than the record’s
`repository`, and GitHub does not confirm it is the same
repository. `<why>` is one of:

- `GitHub could not confirm they are one repository: <error>`: the API
  failed, or the network is down, or the anonymous rate limit of 60
  requests an hour ran out. Run the check with `GITHUB_TOKEN` or
  `GH_TOKEN`, and again;
- `GitHub has no repository <owner>/<repo>`, `<owner>/<repo> is another repository on GitHub`:
  the installer downloads from a repository that is not the record’s. Publish the
  name again from the repository of the record, or remove the directory;
- `nothing here can confirm they are one repository`: the check ran
  without a way to ask GitHub.

**`warning: catalog/<name>/install.sh downloads from <old>, the name of repository <id> at its publication, now <new>; GitHub confirms they are one repository, and the next publication writes the new name`**

Not an error: the repository was renamed after the publication. The next
publication writes the record and the installer with the new name.

**`catalog/<name>: PUB_INSTALL does not admit <name>`**, **`catalog/<name>: PUB_INSTALL admits <name> for another repository; the record is of <owner>/<repo> (repository <id>)`**

A record the gate doesn’t admit: a name removed from the variable before
its record was taken over, or given to another repository. Follow the
[administration](/reference/#administering-the-registry) of the registry,
or revoke the name with the skill’s `revoke.mjs`, which removes the name
and both directories together.

**`history/<name>: a history without a record catalog/<name>; revoke removes both`**

`history/<name>/` stayed after `catalog/<name>/` was removed by hand.
Remove it too, or revoke the name with `revoke.mjs`.

**`history/<name>/<file>: a file the contract does not name; history/<name>/ holds <tag>.json and install.<layout>.sh`**, **`history/<name>/<tag>.json: not JSON`**, **`history/<name>/<tag>.json does not pass #Version of schema/install.cue: …`**, **`history/<name>/<tag>.json: the file of <other tag>`**, **`history/<name>/<tag>.json: repository <id>, the record is of repository <id>`**

A file of the history the contract refuses: written by hand, or left by a
writer of another version. The next publication of the name deletes what
the contract doesn’t name and the files of another repository.

**`history/<name>/<tag>.json: installer <path> does not exist`**, **`history/<name>/<tag>.json: installer <path> is neither catalog/<name>/install.sh nor a file of history/<name>/`**, **`history/<name>/<tag>.json: <path> is not an installer of install-action`**, **`history/<name>/<tag>.json: <path> is the installer of <other>`**, **`history/<name>/<tag>.json: <path> does not install <tag>: …`**

A version names an installer that can’t install it. Publish the tag again:
the publication saves the installer of its layout.

**`history/<name>/<tag>.json: no install, the commands that install <tag>, which the file of a version carries since install-action v0.3.3: publish <tag> again, or rewrite the files: install-action rewrite --root . --catalog-url <catalog-url>`**, **`history/<name>/<tag>.json: install is not what the rule of addresses gives for <installer> and <tag> at <site>, …; …`**

The file of a version was written by v0.3.2 or earlier, without the
commands that install it, or edited by hand. `install-action rewrite`
writes `install` into every file of the history from its `installer`, the
same as the cards; the next publication of the name does too.

**`history/<name>/<tag>.json does not agree with the record: <fields>`**

The file of the record’s tag differs from the record in the fields named.
Publish the record’s tag again.

**`warning: history/<name>: no file of <tag>, the version of the record: the record was written without its version file (a run on an older pin, or before the history was filled); publish <tag> again`**, **`warning: history/<name>/install.<layout>.sh: no version uses it`**

Not errors. A record without its version file was written by an older
pin; the next publication writes it. An installer nobody uses
is deleted by the next publication of the name.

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
