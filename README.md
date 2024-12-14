# 📦 Install action

A GitHub Action that publishes the installer of a GoReleaser project to a
catalog repository, such as [octolab/install](https://github.com/octolab/install),
the catalog behind `install.octolab.org`. The project lives and releases in
its own repository; after GoReleaser has published a stable release, its
workflow calls this action, which makes one POSIX shell script from the
project’s GoReleaser configuration, as godownloader did, with GoReleaser’s
defaults where the configuration says nothing, checks it against what
GoReleaser built (`metadata.json` and `artifacts.json`), and writes it to
the catalog in one GitHub-signed commit: `catalog/<name>/install.sh` and
its record `catalog/<name>/index.json`, checked against the schema the
action ships. The catalog publishes only what it admits: its organization
variable `PUB_INSTALL` maps the name to the repository. The catalog serves
the script where it decides:

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin
```

📚 The documentation is at <https://install-action.octolab.org/>: a quick
start, the guides, the reference and the changelog.
<!-- 📦 Publishes the curl installer of a release. -->

## 🚀 Publish from a project

The owner of the catalog's organization admits the repository once: the
organization variable `PUB_INSTALL`, shared with the catalog repository
alone, is a JSON object of installer name to GitHub repository id, such as
`{"maintainer": 325270885}` (see
[The catalog refused the publication](#-the-catalog-refused-the-publication)).

The project keeps its GoReleaser configuration, `.goreleaser.yml` of
`version: 2`, uniform from release to release: the same archives, formats,
binaries and checksums. That is its side of the contract, and what lets one
installer install every release. Let GoReleaser upload its metadata to the
release, the witness the action checks the installer against:

```yaml
release:
  # metadata.json and artifacts.json: what install-action checks against
  include_meta: true
```

and add a job to the workflow that already runs on the release tag, after
the release job:

```yaml
  # a job of its own: if publishing fails after the release is out, rerun
  # only this job; the catalog installs stable releases only
  install:
    name: Publishing the installer
    needs: [ release ]
    if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
    runs-on: ubuntu-24.04
    permissions:
      contents: read

    steps:
      # without the Releaser credentials (a project generated from a template,
      # a private repository on the Free plan) warn and end successfully
      - name: Check the Releaser credentials
        id: preflight
        env:
          OCTOLAB_RELEASER_CLIENT_ID: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          OCTOLAB_RELEASER_KEY: ${{ secrets.OCTOLAB_RELEASER_KEY }}
        run: |
          if [ -n "${OCTOLAB_RELEASER_CLIENT_ID}" ] && [ -n "${OCTOLAB_RELEASER_KEY}" ]; then
            echo 'ready=true' >> "${GITHUB_OUTPUT}"
          else
            echo '::warning title=Install::OCTOLAB_RELEASER_CLIENT_ID and OCTOLAB_RELEASER_KEY are not available to this repository; set them as organization or repository secrets to publish the installer to install.octolab.org. Nothing was published.'
            echo 'ready=false' >> "${GITHUB_OUTPUT}"
          fi
      - name: Mint the catalog token
        if: steps.preflight.outputs.ready == 'true'
        id: catalog
        uses: actions/create-github-app-token@v3.4.0
        with:
          client-id: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          private-key: ${{ secrets.OCTOLAB_RELEASER_KEY }}
          owner: octolab
          repositories: install
          # no permission-* inputs: the token inherits the App's Contents:
          # write and Variables: read, which the gate needs
      - name: Publish the installer to install.octolab.org
        if: steps.preflight.outputs.ready == 'true'
        uses: octomation/install-action@v0.3.0
        with:
          token: ${{ steps.catalog.outputs.token }}
          catalog-repository: octolab/install
          # name: tool # when the repository name is taken or doesn't fit
```

The job needs no checkout and no Go: it reads the configuration at the tag
and the release through the API. The catalog token writes the installer
and reads `PUB_INSTALL`: the Releaser App needs **Contents: read and
write** and **Variables: read** on the catalog, and the mint step asks for
no `permission-*`, so that the token inherits both. A token narrowed to
`permission-contents` can't read the gate, and the job fails.
To keep the metadata off the release, run the action as a step of the
release job right after GoReleaser, with `dist: dist`: it reads
`config.yaml`, `metadata.json` and `artifacts.json` there.

To publish a tag again, re-run the job, or dispatch a workflow that passes
the tag as `source-tag`: on a branch, `github.ref_name` is the branch name.

| Input | Default | |
|:------|:--------|:--|
| `command` | `publish` | `publish`, or `render` to write the installer to a file on the runner |
| `token` | | token with contents write access to the catalog; it reads `PUB_INSTALL` too |
| `name` | repository name | the installer's name, its directory `catalog/<name>/`: kebab-case, at most 64 characters |
| `dist` | | GoReleaser's dist directory with `config.yaml`, `metadata.json` and `artifacts.json`; empty: the configuration at the tag, and both files from the release |
| `config` | | without `dist`: the path of the configuration, when it is not one of the names GoReleaser looks for |
| `ids` | | comma-separated archive ids, when the release has two archives for one platform |
| `since` | | the oldest release the installer installs, the project's word; empty: the action keeps its own |
| `source-tag` | `github.ref_name` | release tag, `vX.Y.Z`, of a published release |
| `repository` | `github.repository` | `render` only: the repository of the release |
| `catalog-repository` | | the catalog, `owner/name`: required to publish |
| `github-token` | `github.token` | token that reads the release, the configuration and the repository |
| `dry-run` | `false` | decide and log the installer, write nothing |

| Output | |
|:-------|:--|
| `decision` | `publish`, `unchanged`, `backport`, `skip` or `render`: see below |
| `changed` | whether this run wrote a catalog commit |
| `catalog-commit` | catalog commit that holds the installer; empty when none |
| `name` | the installer's name in the catalog |
| `script-path` | `catalog/<name>/install.sh` |
| `script-file` | `render` only: the installer written on the runner |
| `version` | the release tag the installer was generated from |

## ⚙️ What the action does

1. Checks the inputs (exit 2 on a usage error). A prerelease tag `vX.Y.Z-…`
   ends here, successfully, as `skip`.
2. Reads the published release of `source-tag` with `github-token`; a
   release GitHub marks as a prerelease is a `skip` too, a draft or a missing
   release fails. Reads the configuration at the tag and downloads
   `metadata.json` and `artifacts.json`, or reads all three from `dist`.
3. Makes the release model from the configuration, with the defaults of
   GoReleaser v2.20.3: one archive per platform (the most compatible
   variant, the most portable of several formats), its name with
   `{{ .Tag }}` and `{{ .Version }}` as `${TAG}` and `${VERSION}`, its
   format, its binaries and the directory they are wrapped in, the
   checksums file and its algorithm. Names may not depend on the release in
   any other way. The model must match what GoReleaser built, whole and
   both ways, and everything the installer would download must be an asset
   of the release.
4. Reads the repository on GitHub with `github-token`: its id, the same as
   the workflow's `GITHUB_REPOSITORY_ID`, its description and its homepage,
   and builds the record, checked with `cue` against `schema/install.cue`.
5. Reads `PUB_INSTALL` among the organization variables shared with the
   catalog, with `token`: it must map the name to that id. Every other
   answer fails the run before anything is written. A refusal names the fix.
6. Reads its own directory `catalog/<name>/` on the catalog's `main`, and
   nothing else of the catalog, and decides from the record there:

| State of `catalog/<name>/` | Result |
|:--|:--|
| empty | `publish`: writes the installer and the record |
| a record of another repository, or none readable | `publish`: replaces it, the gate gave the name to this repository |
| the same bytes | `unchanged`: success, nothing written |
| a pair of an older release, or of this one by an older action version | `publish` |
| a whole pair of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| a whole pair of a newer release | `backport`: success, a notice, nothing written |
| a pair that is not whole, of this release or an older one | `publish`: writes it again, with a warning |
| a pair that is not whole, of a newer release | failure: rerun the release of that tag |

7. Sets `since`, the oldest release the installer installs: kept from the
   record while the layout holds and no stable release in between went
   unpublished, else this tag with a warning; the `since` input is the
   project's word, checked against its releases.
8. Runs `install-action check` on the directory as the commit would leave
   it, then commits with GraphQL `createCommitOnBranch`, so GitHub signs it
   as the token's App: `chore(<name>): install vX.Y.Z`, with
   `catalog/<name>/index.json` and `catalog/<name>/install.sh`, deleting any
   other file of the directory, and the platforms and the trailers
   `Source: <owner>/<repo>@<commit>` and
   `Publisher: octomation/install-action@vX.Y.Z` in its body. It retries up
   to five times when `main` moves meanwhile, reading the gate again each
   time. Where the catalog serves the installer is the catalog's business.

## 🗂️ The record

`catalog/<name>/index.json` says what the catalog knows about one
installer. The action builds it from the release and the repository, and
writes it in the commit of the installer; a publication rewrites it.

```json
{
  "schema": 1,
  "name": "maintainer",
  "project": {
    "title": null,
    "emoji": "\ud83d\udc68\u200d\ud83d\udd27",
    "about": "Contribution assistant for open-source projects.",
    "url": "https://maintainer.octolab.org/"
  },
  "repository": "octomation/maintainer",
  "repository_id": 325270885,
  "tag": "v0.6.1",
  "since": "v0.6.1",
  "sha": "acd39335fdb77d82c4f33dac6fac945d98dfd9fe",
  "published_at": "2026-11-26T19:54:30Z",
  "platforms": [
    "darwin/amd64",
    "darwin/arm64",
    "linux/amd64",
    "linux/arm64"
  ],
  "binaries": [
    "maintainer"
  ],
  "checksum": "sha256",
  "layout": "541dacb7f94410b36212a9229961e8509e9ce663a769fbb54ac1d2150bc672e6",
  "script": "install.sh",
  "links": {
    "release": "https://github.com/octomation/maintainer/releases/tag/v0.6.1"
  },
  "publisher": "octomation/install-action@v0.3.0"
}
```

`project` is the repository's description on GitHub, `<emoji> <text>`, and
its https homepage, `null` when absent: the description is the project's
card, no file in the repository. `title`, the project's name for people,
is `null` until an input fills it. `since` is the oldest release the
installer installs, `layout` the digest of what it installs. Every field is
required, in this order, two-space JSON with everything past ASCII escaped
and a final newline. [`schema/install.cue`](schema/install.cue) is the
contract: the action runs `cue vet -c -d '#Record'` on every record before
it writes. A catalog pins the same package,
`github:octomation/install-action#vX.Y.Z` as a dev dependency, and runs its
check before it deploys:

```bash
PUB_INSTALL='…' npx install-action check --gate required
```

It checks that every `catalog/<name>/` holds exactly `index.json` and
`install.sh`, that the record passes the schema and agrees with its
installer, and that `PUB_INSTALL` admits it; `examples/catalog/` in the
package is a catalog that passes. A catalog reads the record and serves the
installer as an opaque file.

## 🚫 The catalog refused the publication

```text
octolab/install does not admit <name> from <owner>/<repo>. The owner of octolab admits it: id="$(gh api repos/<owner>/<repo> -q .id)" && … Then run the job again.
```

The message ends with one command for the owner of the organization: it
reads `PUB_INSTALL`, adds the name with the repository's id, writes the
value back with `gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL`,
which keeps the repositories the variable is shared with, and reads it
again to show the pair is there. One owner edits the variable at a time,
while no publication of the name runs. Then rerun the failed job, `gh run rerun <run-id> --failed`. When
the catalog sees no `PUB_INSTALL`, the message has two commands: one shares
an existing variable with the catalog too, the other creates the variable
with the first name, shared with the catalog alone, and fails when the
variable exists. A name of another repository asks for another `name`
input.

The catalog must belong to an organization: the gate is an organization
variable. The job runs on a Linux or macOS runner that can download from
github.com, where `cue` has pinned builds.

```text
octolab/install: the token cannot read the organization variables shared with it (403); …
```

is not a refusal of the tool but of the token: give the Releaser App the
repository permission Variables: read, accept it on the installation, and
mint the token without `permission-*` inputs.

## 🧭 What the installer does

```text
Usage: curl -sSf URL | sh -s -- [-b bindir] [-d] [-x] [tag]
  URL the address this script is served at
  -b  installation directory, ${BINDIR} or ./bin by default
  -d  debug logging
  -x  trace every command
  -h  this help
  tag a release tag from <since> on, or latest: the latest release by default
```

It is POSIX `sh` (dash, bash, busybox, macOS), runs only once fully
downloaded, and:

1. refuses a tag before `since` with where the older releases are;
2. detects the platform with `uname`: `linux/amd64`, `darwin/arm64`,
   `linux/armv7`, …, and `windows/amd64` under MSYS or Cygwin (mapped, not
   exercised by ci); an armv7 machine takes an armv6 build, a Mac a
   universal one (`darwin/all`);
3. resolves the tag on github.com, the latest release by default;
4. downloads the archive and the checksums file with curl or wget, and
   verifies the archive's sha256 (or sha512) with `sha256sum`, `shasum` or
   `openssl`: a mismatch installs nothing;
5. unpacks `tar.gz`, `tar.xz`, `tar.zst`, `tar`, `zip`, `gz` or a bare
   binary, refusing an archive with a member outside its directory or with
   a link, a device or a fifo, and
   installs every binary of the archive into the directory, mode 0755; a
   binary that is a symbolic link, or lies under one, is refused.

The script ends in `{ main "$@"; }`: cut short anywhere, it runs nothing.
It names no address of its own.

The names come from the configuration, with the tag and the version
templated: it installs every release from `since` on, as long as the
project keeps its configuration, and so its archives, platforms and
checksums file, the same. A release that changes them starts a new range
with its own installer, which its release publishes.
`INSTALLER_GITHUB_URL` points it at a mirror of github.com.

## 🧑‍🔧 Render an installer

```bash
npx --yes github:octomation/install-action#v0.3.0 render \
  [--dist DIR | --release TAG [--config PATH] | --config FILE --tag TAG] \
  [--repository OWNER/NAME] [--name NAME] [--ids ID,...] [--since TAG] [--output FILE]
```

prints the installer of a GoReleaser run's `dist` directory (default
`dist`, a snapshot too), of a published release with its metadata, or a
preview of a configuration file with the defaults of GoReleaser v2.20.3,
compared with nothing. `--repository` defaults to `GITHUB_REPOSITORY`, then
to the `origin` remote; `GITHUB_TOKEN`, if set, reads the release. Exit
codes: 0 done, 1 refused, 2 usage.

<p align="right">made with ❤️ for everyone by <a href="https://www.octolab.org/">OctoLab</a></p>
