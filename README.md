# 📦 Install action

A GitHub Action that publishes the installer of a GoReleaser release to
[octolab/install](https://github.com/octolab/install), the catalog behind
`install.octolab.org`. The project lives and releases in its own repository;
after GoReleaser has published a stable release, its workflow calls this
action, which reads what GoReleaser built from its `metadata.json` and
`artifacts.json`, renders one POSIX shell script and writes it to the
catalog as `dist/<name>` in one GitHub-signed commit, together with the
tool's record from its `.github/card.json`, and tags that commit
`<name>--vX.Y.Z`. The catalog publishes only what it admits: an
organization variable `PUB_<NAME>` decides. GitHub Pages serves the script:

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin
```

📚 The documentation is at <https://install-action.octolab.org/>: a quick
start, the guides, the reference and the changelog.
<!-- 📦 Publish installers of GoReleaser releases to install.octolab.org through octolab/install. -->

## 🚀 Publish from a project

The owner of octolab admits the repository to the catalog once, with an
organization variable shared with octolab/install: `PUB_<NAME>` holds
`<name>=<owner>/<repo>`, where `<name>` is the installer's name (see
[A hub refused the publication](#-a-hub-refused-the-publication)).

Let GoReleaser upload its metadata to the release, in `.goreleaser.yml`:

```yaml
release:
  # metadata.json and artifacts.json: what install-action reads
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
        uses: octomation/install-action@v0.2.0
        with:
          token: ${{ steps.catalog.outputs.token }}
          # name: tool # when the repository name is taken or doesn't fit
```

The job needs no checkout and no Go: it reads the release through the API.
The catalog token writes the installer and reads the variables that admit
publishers: the Releaser App needs **Contents: read and write** and
**Variables: read** on octolab/install, and the mint step asks for no
`permission-*`, so that the token inherits both. A token narrowed to
`permission-contents` can't read the gate, and the job fails.
To keep the metadata off the release, run the action as a step of the
release job right after GoReleaser, with `dist: dist`.

To publish a tag again, re-run the job, or dispatch a workflow that passes
the tag as `source-tag`: on a branch, `github.ref_name` is the branch name.

| Input | Default | |
|:------|:--------|:--|
| `command` | `publish` | `publish`, or `render` to write the installer to a file on the runner |
| `token` | | token with contents write access to the catalog; it reads the variables that admit publishers too |
| `name` | repository name | the installer's name and URL, `install.octolab.org/<name>`: kebab-case, unique in the catalog |
| `dist` | | GoReleaser's dist directory with `metadata.json` and `artifacts.json`; empty: download both from the release |
| `ids` | | comma-separated archive ids, when the release has two archives for one platform |
| `source-tag` | `github.ref_name` | release tag, `vX.Y.Z`, of a published release |
| `repository` | `github.repository` | `render` only: the repository of the release |
| `catalog-repository` | `octolab/install` | catalog to publish to |
| `github-token` | `github.token` | token that reads the release |
| `dry-run` | `false` | decide and log the installer, write nothing |

| Output | |
|:-------|:--|
| `decision` | `publish`, `unchanged`, `backport`, `skip` or `render`: see below |
| `changed` | whether this run wrote a catalog commit |
| `catalog-commit` | catalog commit that holds the installer; empty when none |
| `catalog-tag` | `<name>--vX.Y.Z`, the tag of the version's first publication; empty when none |
| `name` | the installer's name in the catalog |
| `script-path` | `dist/<name>` |
| `script-url` | `https://install.octolab.org/<name>` |
| `script-file` | `render` only: the installer written on the runner |
| `version` | the release tag the installer was generated from |

## ⚙️ What the action does

1. Checks the inputs (exit 2 on a usage error). A prerelease tag `vX.Y.Z-…`
   ends here, successfully, as `skip`.
2. Reads the published release of `source-tag` with `github-token`; a
   release GitHub marks as a prerelease is a `skip` too, a draft or a missing
   release fails. Downloads its `metadata.json` and `artifacts.json`, or
   reads them from `dist`.
3. Builds the release model: one archive per platform (the most
   compatible variant, `v1` of amd64, `power8` of ppc64, softfloat; the most
   portable of several formats), its name with the tag and version replaced
   by `${TAG}` and `${VERSION}`, its format, its binaries and the directory
   they are wrapped in, the combined checksums file and its algorithm.
   Everything the installer would download must be an asset of the release.
4. Reads the organization variables shared with the catalog, with `token`:
   one must hold `<name>=<owner>/<repo>`, compared without regard to case.
   None does: the run fails before anything is written, naming the variable
   and the two commands that admit the repository. A 401 or 403 is a token
   that may not read them: the run fails too, naming the permission. Any
   other failure of the API (a 404, a rate limit, the network): a warning,
   and the run goes on.
5. Reads the tool's card, `.github/card.json` at `source-tag`, with
   `github-token`, and the icon and the social preview it names: see
   [the record](#-the-record). No card, or an invalid one: a warning, and
   the installer goes without a record.
6. Renders the installer and reads `dist/<name>` on the catalog's `main`:

| State of the catalog | Result |
|:--|:--|
| no `dist/<name>` | `publish`: writes the installer |
| the same bytes | `unchanged`: success, nothing written |
| an installer of an older release, or of this one by an older action version (or one whose `# generator:` has no version) | `publish` |
| an installer of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| the same bytes, but another record | `publish`: writes the record |
| an installer of a newer release | `backport`: success, a notice, nothing written |
| a godownloader script of the same repository | `publish`: replaces it |
| an installer or a godownloader script of another repository | failure: set `name`, or a maintainer moves it |
| any other file | failure: a maintainer has to look at it |

The commit is made with GraphQL `createCommitOnBranch`, so GitHub signs it
as the token's App: `chore(<name>): install vX.Y.Z`, with `dist/<name>` and
`catalog/<name>/` in it, and the platforms and the trailers
`Source: <owner>/<repo>@<commit>` and
`Publisher: octomation/install-action@vX.Y.Z` in its body. It retries up to
five times when `main` moves meanwhile. Once GitHub reports the commit as
verified, the action tags it `<name>--vX.Y.Z`; a tag that exists stays
where it is, so a later run of the same version never moves it. The
catalog's own workflow deploys `dist/` to Pages.

## 🗂️ The record

What install.octolab.org says about the tool comes with its publication,
from `.github/card.json` in the tool's repository: the same file feeds
every OctoLab hub.

```json
{
  "schema": 1,
  "title": "Tact Reminders",
  "emoji": "📅",
  "tagline": "See every deadline coming.",
  "summary": "Keep reminders as Markdown notes with a window from start to due.",
  "site": "https://reminders.octolab.org/",
  "changelog": "https://reminders.octolab.org/changelog/v{version}/",
  "kind": "service",
  "status": "active",
  "icon": "docs/public/icon.svg",
  "og": "docs/public/og.png",
  "hubs": {
    "install": { "check": "remindersctl version" }
  }
}
```

The action writes `catalog/<name>/index.json` from it, in the canonical
form of the hubs' contract (`scripts/hub-kit.mjs`): the common fields,
`hubs.install` (`check`, `notice`, `upstream`) as `hub`, and
`publisher: octomation/install-action@vX.Y.Z`. `icon.svg` and `og.png` are
copied next to it when they pass their checks: an SVG with no script, event
handler or outside link, at most 64 KiB; a PNG of at least 600×315, at most
2 MiB. A file that fails is left out with a warning; a file the record no
longer has is removed. Links to the tool's Formula and agent skill are not
card fields: the catalog shows them when the tap and the skills catalog
already have them.

## 🚫 A hub refused the publication

```text
octolab/install does not admit <name>=<owner>/<repo>. The owner of octolab admits it: …
```

The error names the variable and both commands. The owner of octolab runs
them, once per repository: the first creates `PUB_<NAME>` if it doesn't
exist, the second opens it to octolab/install. Then rerun the failed job,
`gh run rerun <run-id> --failed`. A 404 of the second command while another
edit of the same variable runs: wait and repeat it.

```text
octolab/install: the token cannot read the organization variables shared with the hub (403). …
```

is not a refusal of the tool but of the token: give the Releaser App the
repository permission Variables: read, accept it on the installation, and
mint the token without `permission-*` inputs.

## 🧭 What the installer does

```text
Usage: curl -sSf https://install.octolab.org/<name> | sh -s -- [-b bindir] [-d] [-x] [tag]
  -b  installation directory, ${BINDIR} or ./bin by default
  -d  debug logging
  -x  trace every command
  -h  this help
  tag a release tag, or latest: the latest release by default
```

It is POSIX `sh` (dash, bash, busybox, macOS), runs only once fully
downloaded, and:

1. detects the platform with `uname`: `linux/amd64`, `darwin/arm64`,
   `linux/armv7`, …, and `windows/amd64` under MSYS or Cygwin (mapped, not
   exercised by ci); an armv7 machine takes an armv6 build, a Mac a
   universal one (`darwin/all`);
2. resolves the tag on github.com, the latest release by default;
3. downloads the archive and the checksums file with curl or wget, and
   verifies the archive's sha256 (or sha512) with `sha256sum`, `shasum` or
   `openssl`: a mismatch installs nothing;
4. unpacks `tar.gz`, `tar.xz`, `tar.zst`, `tar`, `zip`, `gz` or a bare
   binary, refusing an archive with a member outside its directory or with
   a link, a device or a fifo, and
   installs every binary of the archive into the directory, mode 0755; a
   binary that is a symbolic link, or lies under one, is refused.

The script ends in `{ main "$@"; }`: cut short anywhere, it runs nothing.

The names come from the release it was generated from: a later release that
changes its archive names needs its own installer, which its release
publishes. `INSTALLER_GITHUB_URL` points it at a mirror of github.com.

## 🧑‍🔧 Render an installer

```bash
npx --yes github:octomation/install-action#v0.2.0 render \
  [--dist DIR | --release TAG] [--repository OWNER/NAME] [--name NAME] \
  [--ids ID,...] [--output FILE]
```

prints the installer of a GoReleaser run's `dist` directory (default
`dist`, a snapshot too) or of a published release with its metadata.
`--repository` defaults to `GITHUB_REPOSITORY`, then to the `origin`
remote; `GITHUB_TOKEN`, if set, reads the release. Exit codes: 0 done,
1 refused, 2 usage.

<p align="right">made with ❤️ for everyone by <a href="https://www.octolab.org/">OctoLab</a></p>
