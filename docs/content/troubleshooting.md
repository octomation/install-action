---
title: Troubleshooting
description: What each warning, notice and error of the action, the render command and the installer means, and how to fix it. Credentials, inputs, the release and its metadata, the release model, the gate, the record, the catalog and its tags, and the installer on the user's machine.
---

# Troubleshooting

Every refusal of the action names its reason in an `::error::` annotation of
the job, and most name the fix. The messages below are quoted as the action
and the installer write them, with your values in place of `<…>`. A refusal
exits 1, a usage error 2.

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

**`octolab/install already installs <owner>/<repo> <newer>; <tag> is older, nothing to do`**

A `backport`: the catalog installs a newer release, and this older one
doesn’t take its place. Nothing to fix.

**`dist/<name> already holds this installer`**, **`dist/<name> already holds this installer, and catalog/<name>/ its record`**

`unchanged`: a rerun of a release the catalog already installs, by the same
action version. Nothing to fix. The first alone, followed by the record’s
diff, is a `publish` of the record only.

**`dist/<name> holds the installer of <tag> by octomation/install-action@<newer>, newer than octomation/install-action@<older>; nothing to do`**

`unchanged`: a rerun of the release with an older pin of the action, after a
newer one published it. The newer installer stays. Nothing to fix; update the
pin.

## The inputs

**`publish needs the input(s): token, source-tag`**

`token` is the catalog token: pass `${{ steps.catalog.outputs.token }}` of
the mint step. `source-tag` is empty only when `github.ref_name` is, so pass
it explicitly.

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

**`the caller repository <repo> is not owner/name`**, **`catalog-repository <repo> is not owner/name`**, **`repository "<repo>" is not owner/name`**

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

## The gate

**`octolab/install does not admit <name>=<owner>/<repo>. The owner of octolab admits it: create the variable PUB_<NAME> = "<name>=<owner>/<repo>" …`**

No organization variable shared with octolab/install holds
`<name>=<owner>/<repo>`. Nothing was written. The message goes on with the
two commands an owner of octolab runs, once:

```sh
# create the variable, if it does not exist
gh api -X POST orgs/octolab/actions/variables -f name=PUB_<NAME> -f value=<name>=<owner>/<repo> -f visibility=selected
# open it to the catalog
gh api -X PUT orgs/octolab/actions/variables/PUB_<NAME>/repositories/$(gh api repos/octolab/install -q .id)
```

Then rerun the failed job, `gh run rerun <run-id> --failed`. The second
command answers 404 while another edit of the same variable runs: wait and
repeat it. When the name is not yours, the gate is not the problem: set
another `name`.

**`octolab/install: the token cannot read the organization variables shared with the hub (403). Grant the App the repository permission Variables: read, accept it on the installation, and mint the hub token without permission-* inputs.`**

The catalog token may not read the gate, so nothing was written. Either
the Releaser App lacks Variables: read on octolab/install (an owner of the
App adds it, and an owner of octolab accepts the new permission on the
installation), or the mint step narrows the token: remove every
`permission-*` input from it. Then rerun the job. A 401 is a token that is
empty, expired or of another App.

**`could not check that octolab/install admits <name>=<owner>/<repo>, <reason>; publishing without the check`**

A warning: the API didn’t list the variables, with a 404, a rate limit, a
server error or a network error, and the run published anyway. An outage
of the API is never a refusal. If it repeats, check that the Releaser App
is installed on octolab/install.

## The record

The record is optional: each message below is a warning, and the installer
is published all the same.

**`<owner>/<repo> <tag>: no .github/card.json: the installer goes without its record, and the catalog shows it from the installer alone`**

The tool has no card at the tag. Add `.github/card.json` (see
[the record](/reference/#the-record)); the next release brings it.

**`<owner>/<repo> <tag>: .github/card.json is not JSON, <reason>: …`**, **`<owner>/<repo> <tag>: .github/card.json: <field> …: …`**

The card is not JSON, or breaks the schema: a field it doesn’t know, a
required field missing, a value of the wrong kind, a field of another hub
in `hubs.install`. Every problem is listed; fix them for the next release.

**`<owner>/<repo> <tag>: icon: <path> not found; the record goes without icon.svg`**, **`… og: <path> not found; the record goes without og.png`**

The card names a file the repository doesn’t have at the tag. Fix the path.

**`<owner>/<repo> <tag>: icon: <problem>; the record goes without icon.svg`**

The icon is not an SVG the catalog can inline safely: it is larger than
64 KiB, doesn’t start with `<svg>`, has a DOCTYPE or ENTITY, a script, a
foreign object or embedded content, an event handler, a `javascript:` or
`data:text/html` URL, an `href` or `url()` that points outside the file.
Simplify the icon: plain shapes, gradients and references inside the file
pass.

**`<owner>/<repo> <tag>: og: <problem>; the record goes without og.png`**

The social preview is not a PNG, is smaller than 600×315 or larger than
2 MiB.

**`<owner>/<repo> <tag>: the record would be invalid, …`**

The action could not write a record it would accept itself, as when it runs
from a fork whose publisher is not `octomation/install-action@vX.Y.Z`. Use
the action of octomation.

## The catalog

**`octolab/install: dist/<name> installs <other>, not <owner>/<repo>; set the name input, or a maintainer moves it`**

The name belongs to another repository. Set `name` to a name of your own;
if the other repository is a former home of the project, ask a catalog
maintainer to move it.

**`octolab/install: dist/<name> was not generated for <owner>/<repo>; a maintainer has to look at it`**

The file is neither an installer of the action nor a godownloader script:
a hand-written script under the same name. Choose another `name`, or ask a
catalog maintainer.

**`octolab/install: dist/<name> is not a file; a maintainer has to look at it`**

A directory has the name, such as `vendor`. Choose another `name`.

**`octolab/install: no main branch, or the token can't read it`**, **`octolab/install: blob <sha> of dist/<name> not found`**

The token can’t read the catalog. Mint it with `owner: octolab` and
`repositories: install`, and check that the Releaser App is installed on
octolab/install.

**`graphql: 403 …`**, **`graphql: 200 [{"type":"FORBIDDEN", …}]`**, **`GET /repos/octolab/install/…: 401 …`**

The API refused the token. The App needs **Contents: read and write** and
**Variables: read** on octolab/install, and the mint step no `permission-*`
inputs; a 401 is a token that is empty, expired or of another App.

**`main of octolab/install kept moving; 5 attempts failed, run it again`**

Other projects published at the same time, five times in a row. Rerun the
job.

**`octolab/install: catalog/<name>/<file> is not a file; a maintainer has to look at it`**

A directory is where the record’s file goes. A catalog maintainer has to
look at it.

**`<owner>/<repo>: the commit of <tag> not found`**

`metadata.json` has no full commit hash, and GitHub has no commit for the
tag. Check that the tag exists on GitHub.

## The tag

**`octolab/install@<commit>: GitHub does not report the commit as verified, so it is not tagged; run the job again once it is, and the rerun tags it`**

The installer is published, but GitHub didn’t report the commit as verified
within half a minute, and the action tags only verified commits. Rerun the
job: it finds the installer on `main` and tags the commit that wrote it.

**`octolab/install@<commit> wrote dist/<name>, but GitHub does not report it as verified; it is not tagged <name>--vX.Y.Z, a maintainer has to look at it`**

A rerun found the installer without its tag, and the commit that wrote it
is not verified: not a commit of the Releaser App, or GitHub can’t check
its signature. A catalog maintainer looks at it, and tags it by hand if it
is the publication.

**`<name>--vX.Y.Z stays on <commit>, the first publication of the version`**

Not an error: the version was published before, by this run’s action or
another, and its tag stays where it is.

## The render command

**`--repository: unknown is not owner/name`**

The command found no repository: no `--repository`, no `GITHUB_REPOSITORY`,
no `origin` remote on GitHub. Pass `--repository OWNER/NAME`.

**`--dist and --release exclude each other`**

Pass one of them.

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
