---
title: Troubleshooting
description: What each warning, notice and error of the action, the render command and the installer means, and how to fix it. Credentials, inputs, the release and its metadata, the release model, the repository, the gate in PUB_INSTALL, the record and its schema, the catalog, and the installer on the user's machine.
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

**`dist/<name> already holds this installer, and catalog/<name>/index.json its record`**

`unchanged`: a rerun of a release the catalog already installs, by the same
action version, with the same description and homepage of the repository.
Nothing to fix. A run that logs only the record’s diff is a `publish` of the
record alone.

**`<catalog> names no website: the installer names its raw file on GitHub, <url>; the owner of <catalog> sets its website to the site that serves dist/`**

A notice: the catalog repository has no website on GitHub, and the run
publishes an installer that names
`https://raw.githubusercontent.com/<catalog>/main/dist/<name>` as its URL.
When the catalog has a site, its owner sets it in Settings → About →
Website, such as
`gh repo edit octolab/install --homepage https://install.octolab.org/`;
the next publication, or a rerun, writes the installer again with that URL.

**`<catalog>: its website "<homepage>" is not a plain https URL; the installer names its raw file on GitHub, <url>`**

A warning: the catalog’s website is not https, or holds a character
outside letters, digits and `._~:/%+-`. The installer names its raw file on
GitHub. The owner of the catalog fixes the website, and the next
publication follows.

**`dist/<name> holds the installer of <tag> by octomation/install-action@<newer>, newer than octomation/install-action@<older>; nothing to do`**

`unchanged`: a rerun of the release with an older pin of the action, after a
newer one published it. The newer installer and its record stay. Nothing to
fix; update the pin.

## The inputs

**`publish needs the input(s): token, catalog-repository, source-tag`**

`token` is the catalog token: pass `${{ steps.catalog.outputs.token }}` of
the mint step. `catalog-repository` names the catalog, such as
`octolab/install`: there is no default. `source-tag` is empty only when
`github.ref_name` is, so pass it explicitly.

**`the installer names the URL it is served from: set catalog-repository`**, **`catalog-repository <repo> is not owner/name`**

`command: render` got no catalog, or one that is not `owner/name`. The
installer names its own URL in its header and its usage, and the URL comes
from the catalog’s website: pass `catalog-repository`.

**`source-tag <tag>: release tags look like vX.Y.Z`**

The tag is not a stable version, or the job runs on a branch, where
`github.ref_name` is the branch name: pass `source-tag`, as the
[dispatch](/quick-start/#publish-a-tag-again) does.

**`name "<name>": kebab-case, at most 64 characters, e.g. maintainer`**

The `name` input, or the repository name it defaults to, is not a catalog
name. Set `name` to lowercase letters and digits joined by `-`.

**`name <name> is reserved by the catalog`**

The name is one of the catalog’s own paths: `index`, `vendor`, `lookup`,
`404` or `icons`. Set another `name`; [the catalog](/reference/#the-catalog)
says why.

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

**`metadata.json is of <tag>, not <source-tag>: the dist of another release`**

The `dist` directory, or the release’s `metadata.json`, belongs to another
tag. Run GoReleaser for `source-tag`, or pass the tag the files are of.

**`<owner>/<repo> <tag>: the release has no <file>, …; the installer would download nothing`**

`artifacts.json` lists a file the release doesn’t have: an asset deleted
after the release, a `dist` from another run, or a release made with
`--skip=publish` and uploaded by hand. Upload the missing files to the
release, or publish the next release.

## The release model

**`metadata.json: version <version> is not the version of <tag>: a snapshot run, not a release`**

The metadata is of `goreleaser release --snapshot`. Publish from a real
release; the render command accepts a snapshot.

**`metadata.json: project_name "<name>" is not a plain name`**, and the same of `tag` and `version`

The installer quotes nothing but letters, digits and `._+-`. Rename the
project in `.goreleaser.yml`, `project_name`.

**`metadata.json: not an object`**, **`artifacts.json: not a list`**, **`<file>: not JSON: <reason>`**

The file is not GoReleaser’s. Use the files GoReleaser wrote, unchanged.

**`artifacts.json: no archive or uploaded binary; GoReleaser built nothing to install`**

The release has no archives: `archives` is disabled, or the project builds
nothing. Archives of files only, `meta: true`, don’t count: they are
skipped.

**`artifacts.json: no archive with the id(s) <ids>; the ids are <known ids>`**

The `ids` input names an archive the release doesn’t have. Use one of the ids
the message lists: the `id` of an entry of `archives`, `default` unless set.

**`artifacts.json: <name> has no goos or goarch; leave it out with the ids input`**, **`artifacts.json: <name>: platform <os/arch> is not a plain os/arch`**

An archive of no platform that still lists binaries. Set `ids` to the
archives the installer should download.

**`artifacts.json: <os/arch> has the archives <name> (id <id>) and <name> (id <id>); choose one with the ids input`**

Two entries of `archives` build for the same platform. Set `ids` to the one
the installer should download; see
[one build per platform](/model/#one-build-per-platform).

**`artifacts.json: <os/arch> has <n> uploaded binaries (<name>, …); the installer downloads one file per platform, put the binaries in an archive`**

`formats: [ binary ]` with several builds uploads a file per build, and the
installer downloads one file per platform, whatever the builds’ CPU levels.
Put the builds in one archive, or choose one archive with `ids`.

**`artifacts.json: "<name>" is not a plain file name`**

An archive name holds a space or another character the installer doesn’t
quote. Change `name_template`.

**`artifacts.json: <name>: format "<format>" is not one the installer unpacks (…)`**

A format such as plain `xz` or `7z`, and the only format of that archive: a
second, supported format in `archives.formats` would have been taken
instead. Use `tar.gz`, the default, or another of the list.

**`artifacts.json: <name> holds no binary; an archive of files only is nothing to install`**

An archive of one platform with no builds in it. Leave it out with `ids`.

**`artifacts.json: <name>: a gz holds one binary, not <n>`**

A `gz` archive of several builds. Use an archive format such as `tar.gz`.

**`artifacts.json: <name>: binary "<path>" is not a plain path`**, **`artifacts.json: <name>: wrap_in_directory "<path>" is not a plain path`**

A binary or the wrapping directory holds `.`, `..` or a character the
installer doesn’t quote. Change the `binary` of the build, or
`wrap_in_directory`.

**`artifacts.json: <name> is not in the checksums file; add its id to checksum.ids, or leave it out with the ids input`**

`checksum.ids` leaves this archive out of the checksums file, so the
installer could never verify it. Add the archive’s id to `checksum.ids`, or
remove `checksum.ids`; or choose other archives with `ids`.

**`artifacts.json: the <archive|binary|directory|checksums file> <name> holds <version> inside a longer number; the installer cannot tell the version in it`**

The version touches other digits in the name, as `1.2.3` in
`tool_11.2.30_linux.tar.gz` or `tool-1.2.3` followed by a build number. Put a
separator around `{{ .Version }}` in the name template, such as `_` or `-`.

**`artifacts.json: no checksum file; the installer verifies every download, keep checksum enabled`**

`checksum.disable: true`. Remove it: the installer verifies every archive.

**`artifacts.json: split checksum files (checksum.split); the installer reads one combined file`**, **`artifacts.json: <n> checksum files (checksum.split); the installer reads one combined file`**

Remove `checksum.split`: the installer reads one checksums file.

**`artifacts.json: checksum file "<name>" is not a plain file name`**

Change `checksum.name_template`.

**`artifacts.json: archives checksummed with <algorithm> and <algorithm>`**, **`artifacts.json: checksum algorithm <algorithm> is not one the installer verifies (sha256, sha512)`**

Set `checksum.algorithm` to `sha256`, the default, or `sha512`; `sha3-256`,
`blake2b` and the others are not verified by the installer.

**`artifacts.json: two platforms share a file name`**

`name_template` doesn’t name the platform. Put `{{ .Os }}` and `{{ .Arch }}`
in it, and `{{ .Arm }}` for arm.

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
succeeded, so a failed read never overwrites the variable. When the last
step fails, another edit ran at the same time: run the command again. When
the name is not yours, the gate is not the problem: set another `name`.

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

**`<owner>/<repo>: the homepage "<url>" is not a plain https URL; the record goes without one`**

A warning: the repository’s homepage is not https, or holds a space or
another character the schema doesn’t take. The record has `"url": null`,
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

## The catalog

**`<catalog>: dist/<name> installs <other>, not <owner>/<repo>; set the name input, or a maintainer moves it`**

The name belongs to another repository. Set `name` to a name of your own;
if the other repository is a former home of the project, ask a catalog
maintainer to move it. A repository renamed or moved on GitHub keeps its
name in the catalog without this message: its record holds the same
repository id, or GitHub serves the installer’s old `# source:` as the same
repository.

**`<catalog>: dist/<name> was not generated for <owner>/<repo>; a maintainer has to look at it`**

The file is neither an installer of the action nor a godownloader script:
a hand-written script under the same name. Choose another `name`, or ask a
catalog maintainer.

**`<catalog>: dist/<name> is not a file; a maintainer has to look at it`**, **`<catalog>: catalog/<name>/index.json is not a file; a maintainer has to look at it`**

A directory has the name, such as `vendor`, or stands where the record
goes. Choose another `name`, or ask a catalog maintainer.

**`<catalog>: no main branch, or the token can't read it`**, **`<catalog>: blob <sha> of dist/<name> not found`**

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

## The render command

**`--repository: unknown is not owner/name`**

The command found no repository: no `--repository`, no `GITHUB_REPOSITORY`,
no `origin` remote on GitHub. Pass `--repository OWNER/NAME`.

**`--dist and --release exclude each other`**

Pass one of them.

**`the installer names the URL it is served from: set --catalog-url, or --catalog`**, **`--catalog <value> is not owner/name`**, **`--catalog-url "<url>" is not a plain https URL: letters, digits and . _ ~ : / % + - only`**

The installer prints its own URL, so the command needs the catalog: pass
`--catalog OWNER/NAME`, whose website on GitHub names the site, or
`--catalog-url https://install.octolab.org/` to preview another site, or
without GitHub. `note: <catalog> names no website: …` on stderr is the
notice of the action: the installer names its raw file on GitHub.

**`<catalog>: the catalog is not readable on GitHub; set GITHUB_TOKEN for a private one`**, **`… with the token`**

`render` reads the website of `--catalog` from GitHub, and GitHub does not
show the repository: a typo in the name, or a private catalog read without
a token that may read it. Exit code 1. The action's `render` says the same
of `catalog-repository` with its `github-token`.

**`unknown command <command>`**, **`Unknown option '<flag>'`**

The usage follows the message. The only command is `render`.

**`note: <version> is a snapshot of <tag>; the installer names files by the version of the release it installs`**

Not an error: the dist directory is of a snapshot, and the installer is
printed anyway.

## The installer

The installer prints its messages to stderr, prefixed with the project’s
name: `maintainer: error: …`. `-d` logs each download and the checksum, `-x`
traces every command.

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
network failed. A tag of a release that named its files another way than the
release the script was generated from fails here: install that tag from its
archive by hand.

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

The archive doesn’t hold the binary where the release’s `artifacts.json` said
it would. The release’s archives changed after the script was generated:
tell the project, whose next release publishes a matching installer.

**`install: cannot create regular file '<bindir>/<binary>': Permission denied`**

The directory is not writable. Run the script with `sudo` for a system
directory, or choose one of your own:

```bash
curl -sSf https://install.octolab.org/maintainer | sudo sh -s -- -b /usr/local/bin
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin
```
