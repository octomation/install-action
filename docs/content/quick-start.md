---
title: Get started
description: Publish the installer of a GoReleaser project to install.octolab.org with its next release, step by step. GoReleaser's include_meta, the Releaser secrets and the catalog's admission in PUB_INSTALL, the catalog's website, the install job and its catalog input, the project's card on GitHub, the first release, a dispatch to publish a tag again, and the action as a step of the release job.
---

# Get started

By the end of this page, your project’s next stable release puts its
installer on `install.octolab.org`:

```bash
curl -sSf https://install.octolab.org/<name> | sh -s -- -b /usr/local/bin
```

installs the latest release, and the catalog has your script. It takes four
steps, and the first three are done once per repository. The project must
release with [GoReleaser](https://goreleaser.com/) v2. The page publishes to
octolab/install, the catalog behind `install.octolab.org`; another catalog
works the same way with its own repository, site and App.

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
npx --yes github:octomation/install-action#v0.3.0 render --dist dist --catalog octolab/install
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

### The catalog names its address

The catalog repository’s website on GitHub (Settings → About → Website) is
the site that serves its `dist/`, and the installer’s URL is
`<website><name>`. octolab/install has it set; the owner of a new catalog
sets it once:

```sh
gh repo edit octolab/install --homepage https://install.octolab.org/
```

Without a website, the installer names its raw `dist/<name>` on GitHub,
with a notice. A new website takes effect with the next publication of
each installer.

### The catalog admits the repository

octolab/install publishes only what its owner admits: the organization
variable `PUB_INSTALL` of octolab, shared with octolab/install alone, is a
JSON object of installer name to GitHub repository id:

```json
{"maintainer": 325270885}
```

The name is the installer’s name of [step 3](#3-add-the-job); the id is the
repository’s, `gh api repos/<owner>/<repo> -q .id`, and survives a rename or
a transfer, so a moved repository stays admitted. An owner of octolab adds
the pair once; the command reads the variable, adds the pair and writes the
value back, leaving the repositories it is shared with as they are:

```sh
id="$(gh api repos/octomation/maintainer -q .id)" \
  && v="$(gh variable get PUB_INSTALL --org octolab)" \
  && v="$(printf '%s' "$v" | jq -ce --arg p maintainer --argjson id "$id" '. + {($p): $id}')" \
  && gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL -f value="$v" \
  && gh variable get PUB_INSTALL --org octolab | jq -e --arg p maintainer --argjson id "$id" '.[$p] == $id'
```

The last step reads the variable again: another edit at the same time
could have written over the pair. Without the pair the job fails before
anything is written, and its error prints this command for your name and
repository; run it, then rerun the job. A catalog that has no
`PUB_INSTALL` yet gets the commands that share or create it instead: see
[Troubleshooting](/troubleshooting/#the-gate). The catalog token reads the
variable with the App’s Variables: read: a token minted with
`permission-contents` alone can’t, and the job fails with
`the token cannot read the organization variables`.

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
        uses: octomation/install-action@v0.3.0
        with:
          token: ${{ steps.catalog.outputs.token }}
          catalog-repository: octolab/install
          # name: tool # when the repository name is taken or doesn't fit
```

The job needs no checkout and no Go: it reads the release, and the two
files GoReleaser uploaded with it, through the API with the workflow’s own
token. It is a job of its own for a reason: when publishing fails after the
release is out, rerun this job only. Its `if` keeps prereleases out; the
action would end a prerelease green anyway, with a notice.

`catalog-repository` names the catalog the installer goes to, and is
required. The catalog’s website on GitHub is its address: the installer’s
URL is `<website><name>`, `https://install.octolab.org/<name>`.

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

What install.octolab.org says about the project comes from its repository
on GitHub: the description, `<emoji> <text>`, and the homepage, when it is
an https URL. octomation/maintainer’s description,
`👨‍🔧 Contribution assistant for open-source projects.`, gives the emoji
`👨‍🔧` and the text after it. No file in the repository: edit the
description in **About** on the repository’s page, and the next publication
brings it.

The action writes them, with the release, its platforms and its binaries,
into `catalog/maintainer/index.json`, in the commit of the installer.
[The record](/reference/#the-record) lists every field. A repository with no
description or homepage gets `null` there, and the installer is published
all the same.

## 4. Release

Push the tag as usual. GoReleaser publishes the release, then the job writes
the installer. Its step summary names the installer, the release, the
decision and the platforms:

| Installer | Release | Decision | Platforms |
|:--|:--|:--|:--|
| https://install.octolab.org/maintainer | v0.6.1 | publish | darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 |

In octolab/install, `main` has a new commit signed by the App, with
`dist/maintainer` and `catalog/maintainer/index.json`:

```text
chore(maintainer): install v0.6.1

Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
Source: octomation/maintainer@acd39335fdb77d82c4f33dac6fac945d98dfd9fe
Publisher: octomation/install-action@v0.3.0
```

Once the catalog deploys `dist/` to Pages, a few minutes later, the script
installs the release:

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin
```

A name new to the catalog installs from its address at once, and the
catalog’s page describes it from its record. The script installs any other
release tag too, `sh -s -- v0.6.0`, as long as that release named its
archives, platforms and checksums file the same way.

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
        uses: octomation/install-action@v0.3.0
        with:
          token: ${{ steps.catalog.outputs.token }}
          catalog-repository: octolab/install
          source-tag: ${{ inputs.tag }}
          dry-run: ${{ inputs.dry-run }}
```

With `dry-run`, the action does everything but write: it reads the release,
builds the model, renders the installer, reads the catalog, decides and logs
the installer and the record as diffs against the files in the catalog. The step summary says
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
        uses: octomation/install-action@v0.3.0
        with:
          token: ${{ steps.catalog.outputs.token }}
          catalog-repository: octolab/install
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
