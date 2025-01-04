---
title: Troubleshooting
description: What each warning, notice and error of the action, the render, check, preview and link commands and the installer means, and how to fix it. Credentials, inputs, the release and its configuration, the release model and its check against the published release, the repository, the showcase's hugs.json, the gate in PUB_INSTALL, the card, the record and the links of the other hubs, since, the action's directories in the catalog and the history, command check before the tag, command link, the check of a catalog, and the installer on the user's machine.
---

# Troubleshooting

Every refusal of the action names its reason in an `::error::` annotation of
the job, and most name the fix. The messages below are quoted as the action
and the installer write them, with your values in place of `<…>`;
`<catalog>` is the `catalog-repository` input, such as `octolab/install`. A
refusal exits 1, a usage error 2.

## Where warnings show

A note that asks you or the owner of the catalog to do something is a
warning, `::warning title=<topic>::`: the topic is `PUB_INSTALL` for the
gate and `install-action` otherwise. A note that only informs, such as a
skipped prerelease, is a `::notice::`. Every warning of the run shows twice,
even on a green run:

- as an annotation on the run page, above the logs;
- in the block `Needs attention`, first in the job summary, one bullet per
  warning with its command in a code span.

An agent reads them without the logs: `gh run view <run-id>` lists the
annotations, and
`gh api repos/<owner>/<repo>/check-runs/<check-run-id>/annotations`
returns them as JSON.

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
claim is not applied: publish with the newer version to apply it. Then it
is a warning, not a notice.

## The inputs

**`publish needs the input(s): token, catalog-repository`**, **`catalog-repository is required: the catalog the installer is published to, owner/name`**

`token` is the catalog token: pass `${{ steps.hub.outputs.token }}` of
the mint step. `catalog-repository` names the catalog, such as
`example/install`: there is no default. The tag needs no input: an empty
`tag` is the latest stable release; `cd.hub.yml` passes
`${{ needs.tag.outputs.tag }}`.

**`Unexpected input(s) 'catalog-url'`**

A warning of the runner: the areas were written by a skill older than
v0.3.4, or a Dependabot bump moved the pin alone. The action has no
`catalog-url` since v0.3.4: the card and the link name no address. Run the
skill again with `--catalog`: it rewrites the areas of the channel.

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

Pass the catalog as `owner/name`, such as `example/install`.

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

**`<configuration>: builds[<i>].builder: <builder>; the action reads the builds of Go and Rust`**

The action makes the model of the builds of Go and of Rust; a build of
another builder (`zig`, `bun`, `deno`, `uv`, `poetry`) has no installer of
the action. The refusal does not depend on `ids`: every build of the
configuration is read.

**`<configuration>: builds[<i>].buildmode: <mode> builds a library, not a program an installer installs`**

Only builds of programs are installed. Build the library in another
configuration.

**`<configuration>: builds[<i>].targets[<j>]: <target> is not a Rust target GoReleaser v2.20.3 builds`**

GoReleaser builds only the targets of its list; it refuses this one too.
Use a target of [the list](/docs/model/#the-builds-of-rust).

**`<configuration>: builds[<i>].<key>: GoReleaser refuses it for builder rust`**

GoReleaser refuses the keys of the Go toolchain for a Rust build, and the
action with it. Drop the key: list the targets in `targets` instead of
`goos`, `goarch`, the other `go*` keys and `ignore`; drop `main`, since a
Rust build reads `Cargo.toml` in `dir`; flags of cargo go into `flags`.

**`<configuration>: archives[<k>] takes builds of Go and of Rust; the action models one builder per archive: give the builds of each their own archive (ids)`**

Give the builds of each builder an archive of their own (`archives[].ids`),
with distinct names, and name the one the installer takes with the `ids`
input.

**`<configuration>: archives[<k>]: the targets <a> and <b> both install as <binary>; the installer cannot tell them apart: build one of them`**

A target twice in `targets`, or a `*-gnu` target with and without a glibc
version: both make one file of the archive. Keep one of them.

**`<configuration>: archives[<k>]: the builds <x> and <y> both install <binary> for <target>; the installer cannot tell them apart: give the builds different binary names`**

Two Rust builds of one target in one archive whose binaries have one name,
after `strip_binary_directory`. Name the binaries differently.

**`<configuration>: archives[<k>]: the universal binaries of universal_binaries[<i>] and universal_binaries[<j>] both install as <binary>; the installer cannot tell them apart: give them different name_template`**

Two universal binaries of one name in one archive, which takes Rust builds.
Give each its own `name_template`, or drop one.

**`<configuration>: builds[<i>].no_unique_dist_dir is a template the action does not read, and <a> of builds[<i>] and <b> of builds[<j>] would then share dist/<binary> with a Rust build: write it as true or false`**

The action cannot tell whether that Go build writes its binary where a Rust
build writes one. Write the value plainly.

**`<configuration>: archives[<k>]: the universal binary of universal_binaries[<i>] takes two darwin/<arch> slices; the installer cannot tell them apart: build the target once`**

A macOS target twice among the builds of the universal binary. Keep one.

**`<configuration>: builds[<i>].no_unique_dist_dir: the action reads a Rust build in a directory per target, as GoReleaser writes it by default: drop no_unique_dist_dir`**

With it GoReleaser writes the binary of every target of the build to one
path, `dist/<binary>`, and the archives of every target hold the last one
built. Drop it, a template of it too, which the action does not read here:
GoReleaser writes each target to `dist/<id>_<target>/`.

**`<configuration>: builds[<i>].binary: <binary> leaves the directory of its target in dist; the action reads a Rust binary inside it: name it without .. or a leading /`**

The binary of a Rust build stays in `dist/<id>_<target>/`; a directory
inside it is fine, such as `bin/tool`. Next to a Rust build, the binary of
a Go build and the name of a universal binary are held to the same,
`… leaves the directory of its target in dist, next to the builds of
Rust` or `… leaves the directory of the universal binary in dist, …`, so
that what lands where in dist is plain.

**`<configuration>: builds[<i>].binary: <binary> ends with a directory; the action reads a Rust binary by its own name: name it without a trailing /`**

Name the binary Cargo builds, such as `tool` or `bin/tool`. The same of `universal_binaries[<i>].name_template` of Rust slices.

**`<configuration>: universal_binaries[<i>]: replaces the slices <targets> that universal_binaries[<j>] takes too, and GoReleaser makes both at once: which one gets them depends on the run; give each universal binary its own builds, or drop replace`**

GoReleaser makes the universal binaries at the same time, and one with
`replace: true` takes its slices away when it is done: another universal
binary of the same slices may then hold some of them or all, from run to
run. Give each its own builds in `ids`, or drop `replace`.

**`<configuration>: builds[<i>].id: <id> makes a directory in dist, next to the builds of Rust: name it without / or \`**

GoReleaser writes a target to `dist/<id>_<target>/`, and a universal binary
to `dist/<id>_darwin_all/`: an id with a `/` makes more than one
directory, and the paths of two outputs may meet. Next to a Rust build,
the id of every build and universal binary is one name.

**`<configuration>: builds[<i>]: GoReleaser writes <a> of builds[<i>] and <b> of builds[<j>] to one path, dist/<path>, and copies one over the other: give the binary of builds[<i>] another path`**

A Go build with `no_unique_dist_dir` writes its binary to `dist/<binary>`,
and here that is the path of a Rust binary, `<id>_<target>/<binary>`, or
of a universal binary of Rust slices, `<id>_darwin_all/<name>`, or a Rust
binary with a directory makes another's path. The
path is compared as GoReleaser cleans it, `tool/` is `tool`. The archives of both
would hold the last one built. The path is the one the release writes:
`tool-{{ .Version }}` is `tool-1.2.3` at v1.2.3, so a release may be
refused where an earlier one was not. Give the binary of the build named
another path.

**`<configuration>: archives[<k>]: the targets <a> and <b> both install on <os/arch>; the installer installs one: put each in a build and an archive of its own, with distinct names, and name the one it installs with the ids input`**

Two targets of one platform, such as `*-linux-gnu` and `*-linux-musl`, or
`*-windows-gnu` and `*-windows-msvc`: the installer knows the OS and the
architecture, not the C library, and downloads one archive per platform.
Build each in a build of its own with an archive of its own, and give the
`ids` input the archive to install, `musl` for Linux as a rule: linked
statically by default, it runs on glibc and on musl systems alike.

**`<configuration>: archives[<k>]: the universal binary of universal_binaries[<i>] holds darwin/<arch> only, and the installer would install it on every Mac: build both aarch64-apple-darwin and x86_64-apple-darwin`**

Add the other macOS target to the builds of the universal binary, or drop
the universal binary and ship the target's own archive.

**`<configuration>: <key> "<template>": <action>: .Vendor, a field of the builds of Rust, which the action does not read: …`**

The same of `.Libc`, and of `.Target` and `.Abi`, fields of any build,
without the words on Rust. Name the archives with `.Os`, `.Arch` and
`.Arm`, which a Rust build sets as a Go build does.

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

## The showcase

**`<catalog> has no hugs.json: it is not a showcase of the Hugs contract yet; its owner adds hugs.json with the type install and the contract it accepts, then the job runs again`**

`publish` reads `hugs.json` at the root of the catalog first. The catalog
has not moved to the Hugs contract yet, or `catalog-repository` names
another repository. Nothing was written: the catalog's owner adds
`hugs.json` ([The showcase](/reference/#the-showcase)), then rerun the
job.

**`<catalog>/hugs.json: not JSON (<reason>)`**, **`<catalog>/hugs.json: not a JSON object`**, **`<catalog>/hugs.json: schema <value> is not the number of a contract`**

The catalog's `hugs.json` is broken: its owner fixes it. Nothing was
written.

**`<catalog>/hugs.json: the showcase is of the type "<type>", and install-action publishes to a showcase of the type install; check catalog-repository`**

`catalog-repository` names a showcase of another channel, such as a
Homebrew tap. Pass the install catalog.

**`<catalog>/hugs.json: the showcase accepts contract <n>, and this action writes contract <m>: the showcase moves to a version of Hugs that accepts contract <m> first, then the job runs again`**

The action is newer than the catalog. The catalog moves first; until then,
keep the pin the catalog accepts.

## The gate

Every message of the gate fails the run before anything is written. Its
fix is a change of `PUB_INSTALL`, the App or the mint step, then a rerun of
the failed job, `gh run rerun <run-id> --failed`.

**`<catalog> does not admit <owner>/<repo> (repository <id>). The owner of <org> admits it: … Then run the job again.`**

`PUB_INSTALL`, shared with the catalog, has no key of your repository’s
id. The message carries one command for an owner of the organization, with
your repository in it; for octomation/maintainer in octolab/install:

```sh-template
id="$(gh api repos/octomation/maintainer -q .id)" \
  && v="$(gh variable get PUB_INSTALL --org octolab)" \
  && v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r octomation/maintainer 'if type=="object" and all(keys[]; test("^[1-9][0-9]*$")) and all(.[]; type=="string") then . + {($id): $r} else error("PUB_INSTALL is not in the form {\"<repository id>\": \"owner/repo\"}") end')" \
  && gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL -f value="$v" \
  && gh variable get PUB_INSTALL --org octolab | jq -e --arg id "$id" '.[$id] != null'
```

It reads the repository’s id and the variable, adds the pair of the id and
`owner/repo`, writes the value back with `PATCH`, which keeps the
repositories the variable is shared with, and reads it again. Each step
runs only when the one before succeeded, so a failed read never overwrites
the variable, and the edit fails, writing nothing, unless the variable is
already of the form, every key an id and every value a string: it never
makes a gate of both forms. The last step shows the id is there; it doesn’t make two
edits at the same time safe, so one owner edits the variable at a time (see
[administering the gate](/reference/#administering-the-gate)). One key
admits every installer of the repository: a second name needs no second
key.

**`PUB_INSTALL admits repository <id> under another owner/repo than <owner>/<repo>; the value only names the repository for the reader, the owner of <org> may update it: …`**

A warning titled `PUB_INSTALL`, not a refusal: the repository is admitted
by its id, and the value beside it is an older name, after a rename or a
transfer. The command in the warning writes the current `owner/repo`; the
publication goes on either way.

**`<catalog> has no PUB_INSTALL shared with it, so it admits no publisher. If <org> has PUB_INSTALL, its owner shares it with the catalog: …. If it has none, the owner creates it with the first publisher: …. Then run the job again.`**

The catalog sees no gate: the organization has no `PUB_INSTALL`, or it is
not shared with the catalog. The message has two commands, for an owner of
the organization. When the variable exists, the first adds the catalog to
the repositories it is shared with, and changes nothing else:

```sh-template
gh api -X PUT orgs/octolab/actions/variables/PUB_INSTALL/repositories/$(gh api repos/octolab/install -q .id)
```

When it doesn’t, the second creates it with the first pair, shared with
the catalog alone, and reads it back:

```sh-template
id="$(gh api repos/octomation/maintainer -q .id)" \
  && cid="$(gh api repos/octolab/install -q .id)" \
  && v="$(jq -cn --arg id "$id" --arg r octomation/maintainer '{($id): $r}')" \
  && gh api -X POST orgs/octolab/actions/variables -f name=PUB_INSTALL -f value="$v" -f visibility=selected -F "selected_repository_ids[]=$cid" \
  && gh variable get PUB_INSTALL --org octolab | jq -e --arg id "$id" '.[$id] != null'
```

GitHub refuses the `POST` when the variable exists, so it never overwrites
one. Both commands fail with 409 when `PUB_INSTALL` exists with another
visibility, shared with all or all private repositories: change its
repository access to selected repositories in the organization's settings
first, then share it. After sharing an existing variable, a repository it
lacks is refused with the message above, and its command adds the
repository.

**`<catalog>: PUB_INSTALL: a key is not a repository id; the gate is {"<repository id>": "owner/repo"}; the owner of <org> fixes the variable`**

The gate is of the form before v0.4.0, with installer names as keys,
such as `{"maintainer": 325270885}`, or has another key that is not a
decimal repository id. Every project of the catalog is refused until the
owner rewrites it as repository id to `owner/repo`, one key per
repository: `{"325270885": "octomation/maintainer"}`. Names leave the
variable; the records of the catalog keep who owns a name.

**`<catalog>: PUB_INSTALL is not valid JSON; …`**, **`<catalog>: PUB_INSTALL is not a JSON object; …`**, **`<catalog>: PUB_INSTALL: a value is not an owner/repo string; …`**

The variable is broken for every project of the catalog. The message never
shows the value: the owner reads it with
`gh variable get PUB_INSTALL --org <org>` and fixes it, an object of
repository id to `owner/repo`, such as `{"325270885": "octomation/maintainer"}`.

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

**`links: not JSON (<reason>); links is the JSON array of the link steps of the release, jq -s '.' .hub-links/*.json`**, **`links: not a JSON array; links is the JSON array of the link steps of the release, jq -s '.' .hub-links/*.json`**

A refusal, nothing written: the input `links` is not the output of the job
`links` of `cd.hub.yml`, or that job is of an older skeleton that merged
the links into an object. Pass `${{ needs.links.outputs.links }}`, and
replace the step `Merge the links` with the one of the skill's
`templates/cd.hub.yml`, or run the skill again. Empty `links` is no error:
the record gets `neighbors: []`.

**`links[<i>]: not a link of the contract (#Neighbor of schema/hugs): …`**

A refusal, nothing written: the link of another hub is not a ref of the
contract, usually because its link step runs an action older than its
version of the Hugs contract. The lines after the message are `cue vet`’s.
Run the skill of that hub again, or bump its pin to a version of the
contract.

**`links[<i>]: a second link of type <type> into <showcase>; one channel of a type per showcase`**

A refusal: two link steps gave refs of one type into one showcase. Keep
one channel per showcase.

**`links[<i>]: the link to <catalog>, the showcase of this run; dropped`**

Not an error: the ref this channel wrote for the other hubs comes back in
`links`, and the record does not name its own catalog as a neighbour.

**`version-command "<command>" is not one of the binaries with plain arguments, separated by single spaces; …`**, **`version-command "<command>" runs <bin>, which is not one of the binaries: <binaries>; …`**, **`notice is longer than 200 characters; the record goes without a notice`**, **`notice is not one line: …; the record goes without a notice`**

A warning of `publish`, and a refusal of `command: check`: the input is
not one a record takes, and the record has `null`. Fix the input.

**`<owner>/<repo> <tag>: the release has no publication time`**

GitHub reports no `published_at` for the release. Publish the release, then
rerun the job.

**`<owner>/<repo>: the commit of <tag> not found`**

GitHub has no commit for the tag, the record’s `sha`. Check that the tag
exists on GitHub.

**`the record of <name> does not pass #InstallRecord of schema/hugs: …`**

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

## ownership.yml

The installer names of the catalog are in its
[`ownership.yml`](/publish/#ownershipyml); publish, `install-action check`
and the check of a publisher read it.

**`ownership.yml is missing; every showcase holds its names in it`**

The catalog has no `ownership.yml` at its root. Publish refuses and writes
nothing; the check fails. A maintainer adds the file, seeded from the
records (one line per name, the `repository_id` of its record and the
record’s `repository`); an empty file is a catalog without names.

**`ownership.yml:<n>: expected <name>: {"<repository id>": "owner/repo"}`**

Line `<n>` is not of the one form: a comment, a blank line, indentation, a
quoted name, a name of another form, an id that is not a positive integer
in quotes, a label that is not `owner/repo`, two ids on a line, CRLF line
ends, or no final newline (told at the last line). A maintainer writes the
line again in the form; nothing is written until then.

**`ownership.yml:<n>: <name> is out of order; lines are sorted by name`**, **`ownership.yml:<n>: <name> appears twice`**

The lines are sorted bytewise by name, each name once. A maintainer moves
or merges the line.

**`<name> is held by <owner/repo> (repository <id>) in ownership.yml; choose another name, or a maintainer moves the line`**

The name is another repository’s: its line says so, with or without
records (a line without records is a reservation). Nothing was written;
the action never replaces another repository’s files. Set the `name`
input to another name, or ask a maintainer of the catalog to move the line
to your repository, or to remove it to free the name. A revoke does not
free a name. A renamed or moved repository keeps its id and its names:
this is not about a rename.

**`<name> has records but no line in ownership.yml`**

The check: `catalog/<name>/` or `history/<name>/` holds files, and
`ownership.yml` has no line of the name. A maintainer adds the line, of
the repository id of the records, or removes the records.

**`<path>: repository <id> does not hold <name>; ownership.yml gives it to <owner/repo> (<id>)`**

The check, and publish with `; the showcase is inconsistent: a maintainer
fixes the record or the line, then the job runs again`: the record or a
file of the history is of another repository than the line of the name,
written by hand or left from before v0.4.0. A maintainer fixes the line,
or removes the files of the repository that does not hold the name, and
its owner publishes again.

**`<path>: repository <id> holds records of <name>, and ownership.yml has no line of <name>; the showcase is inconsistent: a maintainer adds the line of <name> or removes the records, then the job runs again`**

Publish would claim the name, but records of another repository are
there. Nothing was written: the first publication claims only a name
without another repository’s records.

**`<name> has records but no line in ownership.yml, and no record of <name> gives its repository id; the showcase is inconsistent: a maintainer adds the line of <name> or removes the records, then the job runs again`**

`catalog/<name>/` or `history/<name>/` holds files, none of them a
readable record or version file (not JSON, not an object, no integer
`repository_id`, or too large to read), and the name has no line. Nothing
was written: the action fails closed rather than take a name it cannot
read. A maintainer adds the line or removes the files, then rerun the job.

**`ownership.yml: <name> is claimed for <owner/repo> (repository <id>) by this publication`**

A notice: the first publication of the name added its line, in the same
commit as the record.

**`ownership.yml: the line of <name> names <old>; this publication writes <owner/repo>, the owner/repo of repository <id> now`**

A notice: the repository was renamed or moved; the line keeps its id and
gets the current `owner/repo`, in the same commit. It fixes itself.

## The catalog

**`catalog/<name> holds no readable record; this run replaces what is there`**

A notice: the record is not readable, but the line of the name in
`ownership.yml` is of this repository; the run writes the record again.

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

**`ownership.yml: <name>: yours`**, **`ownership.yml: <name>: free, claimed by the first publication; a maintainer can reserve it now`**

Not an error: with `catalog-repository` (`--catalog-repository` of
`preview`), where the name stands in the catalog’s
[`ownership.yml`](#ownershipyml): its line is this repository’s, or there
is none and the first publication will claim it.

**`<name>: held by <owner/repo> (repository <id>)`**

The name is another repository’s in the catalog: the release would be
refused. Set the `name` input to another name, or ask a maintainer of the
catalog to move the line.

**`ownership.yml is not checked: no catalog-repository`**

Not an error, and not a pass: the check was not given the catalog
(`catalog-repository`, `--catalog-repository` of `preview`), so it cannot
say where the name stands. The area the skill writes names it.

**`<catalog>: ownership.yml is missing; every showcase holds its names in it`**

A warning, titled `ownership.yml`, in `Needs attention`: the catalog is
readable and has no `ownership.yml`. Publish would refuse; a maintainer of
the catalog adds the file, seeded from its records, before the release.

**`not checked: ownership.yml of <catalog> is not readable`**

A warning, titled `ownership.yml`, in `Needs attention`, and not a pass:
the catalog is private and the token cannot read it, or there is no
network. Publish reads it with the catalog token. A file that is there
but does not parse is a refusal, with the message of
[ownership.yml](#ownershipyml).

## Link

**`no link: <tag> is no stable vX.Y.Z: the catalog installs stable releases only`**, **`no link: <owner>/<repo> is private: nothing private goes into the links of the hubs`**, **`no link: <owner>/<repo> has no published release <tag>`**, **`no link: <owner>/<repo> <tag> is a prerelease on GitHub: the catalog installs stable releases only`**, **`no link: <owner>/<repo> has no stable vX.Y.Z release`**, **`no link: <owner>/<repo> could not be read`**

A notice, and a green step with the decision `none`: there is no link, no
`link-file` and an empty output `link`, so the other hubs get no block
about this installer. That
is the rule for a private repository or a release the catalog does not
install. The last one is the API or the token: rerun the job. The step
`Link install` is `continue-on-error: true`, so a failure of it never
stops the publications.

**`catalog-repository is required: the showcase repository the installer is published to, owner/name`**, **`catalog-repository <repo> is not owner/name`**

A usage error of `command: link`: the ref names its showcase. Pass
`catalog-repository` as the skill writes it, the same as `publish` has.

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

**`unknown command <command>`**, **`Unknown option '<flag>'`**

The usage follows the message. The commands are `render`, `check`,
`preview` and `link`; `rewrite` is gone since v0.3.4, and so is
`--catalog-url`: drop it from the command. `check` takes no `--gate` since
v0.4.0: it reads no organization variable, so drop `--gate required` and
the `PUB_INSTALL` of its environment.

**`--hub: the root of a working copy of the hub`**, **`--hub reads the records of the hub; it takes no --tag, …`**, **`<dir>/catalog: no directory catalog/; --hub takes the root of a working copy of the hub`**

`link --hub DIR --catalog-repository OWNER/NAME` takes the root of a checkout of the
catalog and nothing else. A line `warning: <file>: not a record of <name>`
names a record it skipped. A line `notice: <owner>/<repo>
(repository <id>) has <n> names in the hub: the link is of <name>, the main
one; not of <names>` is not an error: one repository, one link. The
links are refs, by repository id, with the `tag`, `since` and `platforms`
of each record.

**`preview: the installer of <tag> made from <file> with the defaults of GoReleaser v2.20.3; nothing GoReleaser built is compared with it`**

Not an error: `--config FILE --tag TAG` previews a configuration.

**`note: <version> is a snapshot of <tag>; the installer names files by the version of the release it installs`**

Not an error: the dist directory is of a snapshot, and the installer is
printed anyway.

**`<n> record(s): each a whole pair, each name of one repository`**

Not an error: the check passed.

**`catalog/<name>/<file>: a file the contract does not name; the directory holds index.json and install.sh, and icon.svg when the record names it`**, **`catalog/<name>: no install.sh`**, **`catalog/<name>: no index.json`**, **`catalog/<name>: no icon.svg, which index.json names`**

A stray or missing file. The next publication of the name writes the set
and deletes the rest; a catalog maintainer can do the same by hand.

**`catalog/<name>/icon.svg: not an icon a hub takes (https://install-action.octolab.org/hubs/): <code> (<detail>)`**

The icon is too large, not SVG, or holds a script, an event attribute or
an external reference. A publication never writes such an icon: the file
was put there by hand. Publish the name again; the project fixes
`docs/public/icon.svg` first.

**`catalog/<name>/index.json: data of the previous contract: publish it again with an action of the new contract (install-action v0.3.4 or later), once the showcase has moved to it`**, **`history/<name>/<tag>.json: data of the previous contract: …`**

The catalog pins v0.3.4 or later, and the file was written by v0.3.3 or
earlier: a card with `publisher`, `link` or `schema: 2`, a file of a version
with `publisher` or `install`. Nothing rewrites it in place. Once the
catalog is a showcase of the contract (its `hugs.json`), the project
publishes the record's tag again with v0.3.4 or later (`gh workflow run
cd.hub.yml -f tag=<tag>` in the project, after the skill ran again), which
writes the card and the file of that tag anew; an older tag whose file is
of the previous contract is published again after it. The installers keep
their bytes. `publish` refuses an older tag while the card is of the
previous contract, and any tag while another file of the history is: when
both stand in the way, the catalog's owner removes the old file of the
history first.

**`catalog/<name>/index.json: a record of the form install-action v0.1.0 to v0.3.0 wrote, which no version reads any more: publish <name> again, or remove catalog/<name>/ (revoke)`**

A record older than the common core, with `name` at the top: publish the
name again, or revoke it with the skill’s `revoke.mjs`.

**`catalog/<name>/index.json does not pass #InstallRecord of schema/hugs: …`**, **`catalog/<name>/index.json: the record of <other> in the directory of <name>`**, **`catalog/<name>/index.json: since <since> is later than tag <tag>`**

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

**`history/<name>/<tag>.json: repository <id> does not hold <name>; ownership.yml gives it to <owner/repo> (<id>)`**

A file of the history of another repository than the line of the name;
see [ownership.yml](#ownershipyml).

**`history/<name>: a history without a record catalog/<name>; revoke removes both`**

`history/<name>/` stayed after `catalog/<name>/` was removed by hand.
Remove it too, or revoke the name with `revoke.mjs`.

**`history/<name>/<file>: a file the contract does not name; history/<name>/ holds <tag>.json and install.<layout>.sh`**, **`history/<name>/<tag>.json: not JSON`**, **`history/<name>/<tag>.json does not pass #InstallVersion of schema/hugs: …`**, **`history/<name>/<tag>.json: the file of <other tag>`**

A file of the history the contract refuses: written by hand, or left by a
writer of another version. The next publication of the name deletes what
the contract doesn’t name.

**`history/<name>/<tag>.json: installer <path> does not exist`**, **`history/<name>/<tag>.json: installer <path> is neither catalog/<name>/install.sh nor a file of history/<name>/`**, **`history/<name>/<tag>.json: <path> is not an installer of install-action`**, **`history/<name>/<tag>.json: <path> is the installer of <other>`**, **`history/<name>/<tag>.json: <path> does not install <tag>: …`**

A version names an installer that can’t install it. Publish the tag again:
the publication saves the installer of its layout.

**`history/<name>/<tag>.json does not agree with the record: <fields>`**

The file of the record’s tag differs from the record in the fields named.
Publish the record’s tag again.

**`history/<name>: no file of <tag>, the version of the record; publish <tag> again`**

A card names a tag, and the file of that version is missing: the check of
the showcase refuses it too. Publish the record's tag again.

**`warning: history/<name>/install.<layout>.sh: no version uses it`**

Not an error. An installer nobody uses is deleted by the next publication
of the name.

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

The directory is not writable. Install into a user directory without `sudo`:

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin
```

Or run the script with `sudo` for a system-wide directory such as `/usr/local/bin`:

```bash
curl -sSf https://install.octolab.org/maintainer | sudo sh -s -- -b /usr/local/bin
```
