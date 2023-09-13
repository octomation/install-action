---
title: Get started
description: Publish the installer of a GoReleaser project to install.octolab.org with its next release, step by step. GoReleaser's include_meta, the Releaser secrets and the catalog's admission, the install job, the tool's card, the first release, a dispatch to publish a tag again, and the action as a step of the release job.
---

# Get started

By the end of this page, your project’s next stable release puts its
installer on `install.octolab.org`:

```bash
curl -sSf https://install.octolab.org/<name> | sh -s -- -b /usr/local/bin
```

installs the latest release, and the catalog has your script. It takes four
steps, and the first three are done once per repository. The project must
release with [GoReleaser](https://goreleaser.com/) v2.

## 1. Let GoReleaser upload its metadata

The action reads what GoReleaser built from two files GoReleaser writes to
its `dist` directory: `metadata.json` and `artifacts.json`. With
`include_meta`, GoReleaser uploads both with the release, in
`.goreleaser.yml`:

```yaml
release:
  # metadata.json and artifacts.json: what install-action reads
  include_meta: true
```

The release must also hold what the installer downloads: an archive or an
uploaded binary per platform, and one checksums file that lists every
archive, GoReleaser’s defaults.
[The release model](/model/) has the rules; to see what the action makes of
your configuration before a release, render the installer of a snapshot:

```bash
goreleaser release --snapshot --clean
npx --yes github:octomation/install-action#v0.2.0 render --dist dist
```

## 2. Make the Releaser credentials available

The action writes to [octolab/install](https://github.com/octolab/install)
with a token of the OctoLab Releaser GitHub App, minted in the job from two
secrets:

| Secret | What it is |
|:--|:--|
| `OCTOLAB_RELEASER_CLIENT_ID` | the client ID of the App |
| `OCTOLAB_RELEASER_KEY` | its private key |

In the OctoLab organizations they are organization secrets: check that the
repository can see them in **Settings → Secrets and variables → Actions**.
Elsewhere, ask a catalog maintainer. The App must be installed on
octolab/install with **Contents: read and write**, to write the installer,
and **Variables: read**, to read the gate below; the job mints a token for
that one repository without `permission-*` inputs, so that it inherits
both. Without the secrets the job warns and ends green, so a release never
fails for want of them.

### The catalog admits the repository

octolab/install publishes only what its owner admits: an organization
variable of octolab, shared with octolab/install, whose value is
`<name>=<owner>/<repo>`, with the installer’s name of
[step 3](#3-add-the-job). The variable is `PUB_<NAME>`, the name in
capitals with `-` as `_`, and the same variable admits the tool to the
other OctoLab hubs it is shared with. An owner of octolab creates it once
and opens it to the catalog:

```sh
gh api -X POST orgs/octolab/actions/variables -f name=PUB_MAINTAINER -f value=maintainer=octomation/maintainer -f visibility=selected
gh api -X PUT orgs/octolab/actions/variables/PUB_MAINTAINER/repositories/$(gh api repos/octolab/install -q .id)
```

Without it the job fails before anything is written, and its error
prints these two commands for your name and repository; run them, then
rerun the job. The catalog token reads the variables with the App’s
Variables: read: a token minted with `permission-contents` alone can’t,
and the job fails with `the token cannot read the organization variables`.

## 3. Add the job

Add a job to the workflow that already runs on your release tags, after the
release job:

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

The job needs no checkout and no Go: it reads the release, and the two
files GoReleaser uploaded with it, through the API with the workflow’s own
token. It is a job of its own for a reason: when publishing fails after the
release is out, rerun this job only. Its `if` keeps prereleases out; the
action would end a prerelease green anyway, with a notice.

In octomation/maintainer, `.github/workflows/cd.yml` has the jobs `skill`
and `vanity` of the same shape after `release`; `install` is the third.

## Names the catalog already has

The installer’s name defaults to the repository name. Some scripts of the
catalog live under other names, and a project that has one must keep it with
the `name` input, or it publishes a second script under its repository name
and the old one stays. The scripts of `dist/` in octolab/install today:

| Name | Installs | Kind |
|:--|:--|:--|
| `maintainer` | octomation/maintainer | godownloader |
| `tool` | octomation/go-tool | godownloader: set `name: tool` |
| `service` | octomation/go-service | godownloader: set `name: service` |
| `goimports` | kamilsk/go-tools | godownloader: set `name: goimports` |
| `godownloader` | kamilsk/godownloader | godownloader |
| `golangci-lint` | kamilsk/golangci-lint | godownloader |
| `sparkle` | withsparkle/service | godownloader: set `name: sparkle` |
| `dotfiles` | | a script by hand |
| `lookup` | | a file of the catalog, reserved |
| `vendor/` | | third-party tools, reserved |

The godownloader script of the same repository is replaced at its URL by the
first publication; see [What the action does](/publish/#6-the-catalog).

## The card

What install.octolab.org says about the tool, its title, tagline, icon and
the command that checks the install, comes with the publication from
`.github/card.json` in your repository, the one file every OctoLab hub
reads:

```json
{
  "schema": 1,
  "title": "maintainer",
  "emoji": "👨‍🔧",
  "tagline": "See all of your open source. Move it every day.",
  "summary": "A local hub shows every checkout and every issue across your repositories in one place, and one CLI keeps the checkouts current and plans your next contribution.",
  "site": "https://maintainer.octolab.org/",
  "changelog": "https://maintainer.octolab.org/changelog/v{version}/",
  "kind": "service",
  "status": "active",
  "icon": "docs/public/icon.svg",
  "og": "docs/public/og.png",
  "hubs": {
    "install": { "check": "maintainer version" }
  }
}
```

The sections of the other hubs, `skills`, `tap` and `vanity`, sit next to
`install` in `hubs`; the action reads only its own, and checks the whole
card.

The action reads it at the release tag and writes
`catalog/maintainer/index.json`, with `icon.svg` and `og.png` next to it,
in the commit of the installer. [The record](/reference/#the-record) lists
every field. The card is optional: without it, or with a broken one, the
installer is published with a warning, and the catalog shows the tool from
its installer alone.

## 4. Release

Push the tag as usual. GoReleaser publishes the release, then the job writes
the installer. Its step summary names the installer, the release, the
decision and the platforms:

| Installer | Release | Decision | Platforms |
|:--|:--|:--|:--|
| https://install.octolab.org/maintainer | v0.6.1 | publish | darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 |

In octolab/install, `main` has a new commit signed by the App, with
`dist/maintainer` and `catalog/maintainer/`, tagged `maintainer--v0.6.1`:

```text
chore(maintainer): install v0.6.1

Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
Source: octomation/maintainer@acd39335fdb77d82c4f33dac6fac945d98dfd9fe
Publisher: octomation/install-action@v0.2.0
```

Once the catalog deploys `dist/` to Pages, a few minutes later, the script
installs the release:

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin
```

A name new to the catalog installs from its address at once, and the
catalog’s page describes it from its record, or from the installer alone
until a release brings a card.

## Publish a tag again

Rerun the job, or dispatch a workflow that passes the tag as `source-tag`:
on a branch, `github.ref_name` is the branch name. A workflow of its own,
`.github/workflows/install.yml`, publishes any released tag again, or tries
it dry first:

```yaml
name: Installer

on:
  workflow_dispatch:
    inputs:
      tag:
        description: The released tag to publish the installer of, e.g. v1.2.3.
        type: string
        required: true
      dry-run:
        description: Decide and log the installer without writing it.
        type: boolean
        default: true

concurrency:
  group: install-${{ inputs.tag }}
  cancel-in-progress: false

permissions:
  contents: read

jobs:
  install:
    name: Publishing the installer
    runs-on: ubuntu-24.04

    steps:
      # the credentials check of the job above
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
          source-tag: ${{ inputs.tag }}
          dry-run: ${{ inputs.dry-run }}
```

With `dry-run`, the action does everything but write: it reads the release,
builds the model, renders the installer, reads the catalog, decides and logs
the script as a diff against the one in the catalog. The step summary says
`(dry run)`. A rerun is always safe: the same release and action give the
same bytes, `unchanged`, and an older release than the catalog installs is a
`backport`, a notice and a green run. [What the action does](/publish/) has
every case.

## A step of the release job

To keep `metadata.json` and `artifacts.json` off the release, leave
`include_meta` out and run the action as a step of the release job, right
after GoReleaser, with `dist: dist`. The action then reads both files from
the directory GoReleaser just wrote, and still reads the release through the
API: it must be published, not a draft, and hold every file the installer
downloads.

```yaml
      - name: Publish the release
        uses: goreleaser/goreleaser-action@v7.3.0
        with:
          distribution: goreleaser
          version: v2.20.3
          args: release --clean
        env:
          GITHUB_TOKEN: ${{ github.token }}
      - name: Mint the catalog token
        if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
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
        if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
        uses: octomation/install-action@v0.2.0
        with:
          token: ${{ steps.catalog.outputs.token }}
          dist: dist
```

The price is the rerun: a failure here fails the release job, and a rerun
of it runs GoReleaser again. The job of its own, with `include_meta`, is the
recommended way.

## Next

- [What the action does](/publish/): the steps of a publication and every
  decision.
- [What the installer does](/installer/): flags, platforms, checksums and
  formats.
- [Troubleshooting](/troubleshooting/): what each refusal means and how to fix it.
