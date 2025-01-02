---
title: Get started
description: Publish the installer of a GoReleaser project to install.octolab.org with its next release, step by step. The configuration the installer is made from and the checksums file of the release, the Releaser secrets and the catalog's admission in PUB_INSTALL, the workflows the skill writes (cd.hub.yml with the link step and the install job, the hub job of the release workflow, hub-check in CI), the project's card from the repository, its README and icon, command check before the tag, the first release, publishing a tag again, and the action as a step of the release job.
---

# Get started

By the end of this page, your project’s next stable release puts its
installer on `install.octolab.org`:

```bash
curl -sSf https://install.octolab.org/<name> | sh -s -- -b /usr/local/bin
```

installs the latest release, and the catalog has your script. It takes four
steps, and the first three are done once per repository; a check before
each tag keeps the fourth from failing. The project must
release with [GoReleaser](https://goreleaser.com/) v2. The page publishes to
octolab/install, the catalog behind `install.octolab.org`; another catalog
works the same way with its own repository and App. The catalog is a
showcase of the Hugs contract: its `hugs.json` names the type `install`, and
the address and the command above are the catalog's own, made from it; the
action writes no address.

## 1. Keep the configuration

The action makes the installer from your GoReleaser configuration,
`.goreleaser.yml` of `version: 2` at the tag, as godownloader did: the
archives, their names, formats and binaries, and the checksums file, with
GoReleaser’s defaults where the configuration says nothing. Then it checks
its reading against the published release: every archive the installer
would download must be an asset of the release, with the sum the release’s
checksums file gives. Nothing else is needed: no `dist` handed between
jobs, no `release.include_meta`, which an immutable release refuses
anyway.

The release must hold what the installer downloads: an archive or an
uploaded binary per platform, and one checksums file that lists every
archive, GoReleaser’s defaults. Names may use `{{ .Version }}`, `{{ .Tag }}`,
the platform and a few functions, nothing the release decides; [the release
model](/model/) has the rules. One installer serves every release that
keeps the configuration’s archives the same: that is your side of the
contract.

To see the installer before a release, render it directly from `.goreleaser.yml`:

```bash
npx --yes github:octomation/install-action#v0.4.3 render --config .goreleaser.yml --tag v0.6.1
```

Or build a local snapshot and render from `dist/`:

```bash
goreleaser release --snapshot --clean
npx --yes github:octomation/install-action#v0.4.3 render --dist dist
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

octolab/install takes installers only from the repositories its owner
admits: the organization variable `PUB_INSTALL` of octolab, shared with
octolab/install alone, is a JSON object of GitHub repository id to
`owner/repo`:

```json
{"325270885": "octomation/maintainer"}
```

The id is the repository’s, `gh api repos/<owner>/<repo> -q .id`, and
survives a rename or a transfer, so a moved repository stays admitted; the
value only names it for the reader. One key admits every installer of the
repository: the gate holds no installer names. An owner of octolab adds
the pair once; the command reads the variable, adds the pair and writes the
value back, leaving the repositories it is shared with as they are:

```sh-template
id="$(gh api repos/octomation/maintainer -q .id)" \
  && v="$(gh variable get PUB_INSTALL --org octolab)" \
  && v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r octomation/maintainer 'if type=="object" and all(keys[]; test("^[1-9][0-9]*$")) and all(.[]; type=="string") then . + {($id): $r} else error("PUB_INSTALL is not in the form {\"<repository id>\": \"owner/repo\"}") end')" \
  && gh api -X PATCH orgs/octolab/actions/variables/PUB_INSTALL -f value="$v" \
  && gh variable get PUB_INSTALL --org octolab | jq -e --arg id "$id" '.[$id] != null'
```

The edit fails, writing nothing, unless the variable is already of the
form, so it never makes a gate of both forms. The last step reads the
variable again and shows the id is there; it doesn’t make two edits at the
same time safe, so one owner edits the
variable at a time. Without the pair the job fails before
anything is written, and its error prints this command for your
repository; run it, then rerun the job. The installer’s name of
[step 3](#3-add-the-job) must be free in the catalog’s `ownership.yml`, or
yours already: the first publication claims a free name there, and a name
whose line is another repository’s refuses the job, and asks for another
`name`; the check in CI says which it is before the tag. A catalog that has no
`PUB_INSTALL` yet gets the commands that share or create it instead: see
[Troubleshooting](/troubleshooting/#the-gate). The catalog token reads the
variable with the App’s Variables: read: a token minted with
`permission-contents` alone can’t, and the job fails with
`the token cannot read the organization variables`.

## 3. Add the job

The skill `skills/install-action/` of this repository writes the workflows
([The hubs](/hubs/#the-skill) says how to get it):

```sh
node <the skill>/scripts/connect.mjs --repo . --catalog octolab/install --dry-run   # what would change
node <the skill>/scripts/connect.mjs --repo . --catalog octolab/install
```

It writes three things, and shows the diff of each:

- `.github/workflows/cd.hub.yml`, the workflow `Hubs` that every hub
  shares: a job `tag` that resolves the tag, a job `links` with the step
  `Link install`, which writes `.hub-links/install.json`, and a step that
  merges the files of every link step into one JSON array, and the job
  `install` that publishes;
- the job `hub` in the workflow that runs on your release tags, after the
  job that makes the release, which calls `cd.hub.yml` with the tag;
- the job `hub-check` with the step `Check install` in the workflow that
  runs on pull requests (see [Check before the tag](#check-before-the-tag)).

The job `install`, as the skill writes it into `cd.hub.yml`:

```yaml
  # hub:publish:install v1
  install:
    name: Install
    needs: [ tag, links ]
    if: ${{ !cancelled() && needs.tag.result == 'success' }}
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ needs.tag.outputs.tag }}
          persist-credentials: false
      # without the Releaser credentials warn and end successfully
      - name: Check the Releaser credentials
        id: preflight
        env:
          OCTOLAB_RELEASER_CLIENT_ID: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          OCTOLAB_RELEASER_KEY: ${{ secrets.OCTOLAB_RELEASER_KEY }}
        run: |
          if [ -n "${OCTOLAB_RELEASER_CLIENT_ID}" ] && [ -n "${OCTOLAB_RELEASER_KEY}" ]; then
            echo 'ready=true' >> "${GITHUB_OUTPUT}"
          else
            echo '::warning title=Install::OCTOLAB_RELEASER_CLIENT_ID and OCTOLAB_RELEASER_KEY are not available; nothing was published.'
            echo 'ready=false' >> "${GITHUB_OUTPUT}"
          fi
      # no permission-* inputs: the token gets every permission of the App's
      # installation, Variables: read among them, which the admission needs
      - name: Mint the hub token
        if: steps.preflight.outputs.ready == 'true'
        id: hub
        uses: actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3.4.0
        with:
          client-id: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          private-key: ${{ secrets.OCTOLAB_RELEASER_KEY }}
          owner: octolab
          repositories: install
      - name: Publish the installer
        if: steps.preflight.outputs.ready == 'true'
        uses: octomation/install-action@v0.4.3
        with:
          command: publish
          tag: ${{ needs.tag.outputs.tag }}
          links: ${{ needs.links.outputs.links }}
          token: ${{ steps.hub.outputs.token }}
          catalog-repository: octolab/install
  # /hub:publish:install
```

and the step `Link install` of the job `links`, which runs before every
hub publishes and gives the others the facts of your installer, one ref
of the contract in `.hub-links/install.json`:

```yaml
      # hub:link:install v1
      - name: Link install
        continue-on-error: true
        uses: octomation/install-action@v0.4.3
        with:
          command: link
          tag: ${{ needs.tag.outputs.tag }}
          link-file: .hub-links/install.json
          catalog-repository: octolab/install
      # /hub:link:install
```

The skill pins every action by its commit with the tag in a comment; the
action itself, as `@<sha> # v0.4.3`. The job reads the configuration, the
repository and the release through the API, with the workflow’s own token:
it needs no Go and no GoReleaser. It is a job of its own for a reason: when
publishing fails after the release is out, rerun this job only.

`catalog-repository` names the catalog the installer goes to, the same in
`link` and `publish`; it is required, and it is all the job says about the
catalog. `publish` reads the catalog's `hugs.json` first and refuses a
catalog that is not a showcase of the type `install`. The action writes
`catalog/<name>/install.sh`, its record and the file of the version in
`history/<name>/` there, facts without addresses; where it is served is the
catalog’s decision, from its `hugs.json`. The
inputs `name`, `since`, `version-command` and `notice`, when you need them,
go to `connect.mjs` (`--name tool`, `--since v0.5.0`, …), which writes them
into the areas of `check`, `link` and `publish` alike; a configuration at
another path than `.goreleaser.yml` is the input `config`.

Text outside the `# hub:` areas is yours. Without a release workflow, one
that a push of tags starts and that runs GoReleaser, the skill refuses and
writes nothing: add it, then run the skill again. Without CI it writes
`ci.hub.yml`. When it cannot
find the one job that makes the release, it says so and changes nothing:
add `templates/hub.job.yml` of the skill by hand.

## Names the catalog already has

The installer’s name defaults to the repository name. Some installers of
the catalog live under other names, and a project that has one keeps it
with the `name` input, or it publishes a second installer under its
repository name and users of the old address keep the old script. The
godownloader scripts octolab/install serves today:

| Name | Installs |
|:--|:--|
| `maintainer` | octomation/maintainer |
| `tool` | octomation/go-tool: set `name: tool` |
| `service` | octomation/go-service: set `name: service` |
| `goimports` | kamilsk/go-tools: set `name: goimports` |
| `godownloader` | kamilsk/godownloader |
| `golangci-lint` | kamilsk/golangci-lint |
| `sparkle` | withsparkle/service: set `name: sparkle` |

What a catalog serves under a name that had a script is the catalog’s
decision, not the action’s: octolab/install serves the installer of the
first publication at the same address. Which names a catalog serves is up to
its owner too.

A godownloader script installed any tag; the first publication of an
installer starts its range at its own release, so the address would stop
installing older ones. A project whose old script installed older releases
publishes the first time with the `since` input set to the oldest release
of the same layout, and [publishes the tag again](#publish-a-tag-again);
the action checks that each release in between has the files the installer
asks for, and keeps that `since` with every next release of the same
layout.

## The card

What the catalog says about the project comes from the repository itself,
the same card every hub shows:

- the description, `<emoji> <what it is>.`, and the homepage, when it is an
  https URL: octomation/maintainer’s description,
  `👨‍🔧 Contribution assistant for open-source projects.`, gives the emoji
  `👨‍🔧` and the text after it;
- topics of the axes, with a double dash: one `kind--…`, one `theme--…`, at
  most one `family--…`, and `status--…` when the project is not active;
- optionally, [a series and links to project guides](/hubs/#series-and-guides)
  once the catalog accepts them;
- `README.md` that opens with `# Name` and a paragraph about the project
  before the first subheading: the title and the description;
- `docs/public/icon.svg`: a square mark, at most 64 KiB, no scripts or
  external references, copied beside the record;
- for every release, the title `<tag> — Slogan.`: the slogan.

The action reads them at the tag and writes them, with the release, its
platforms and its binaries, into `catalog/maintainer/index.json`, and the
icon into `catalog/maintainer/icon.svg`, in the commit of the installer.
[The record](/reference/#the-record) lists every field, and
[The hubs](/hubs/#what-a-project-prepares) what a project prepares. A value
that is missing or declared wrongly gets `null` there, with a warning, and
the installer is published all the same.

## Check before the tag

`command: check` runs on the working copy, before the tag: it prints the
record the catalog would get, without the release fields, a line per axis,
`axis kind: cli`, and its warnings, and refuses what would be wrong at the
release, such as two `kind--` topics, an icon with a script or a
configuration the model doesn’t read. The skill puts it into the job
`hub-check` of your CI, which runs on every pull request and push to
`main`:

```yaml
      # hub:check:install v1
      - name: Check install
        if: ${{ !cancelled() }}
        uses: octomation/install-action@v0.4.3
        with:
          command: check
      # /hub:check:install
```

Locally, the same check is
`npx -y github:octomation/install-action#v0.4.3 preview --path .`. With
`version-command`, only a local check runs the command, on a snapshot
build: `goreleaser release --snapshot --clean`, then `preview --path .
--dist dist`; without one it warns. The publication runs no binary: it
writes the command as given.

## 4. Release

Push the tag as usual. GoReleaser publishes the release, the job `hub`
calls `cd.hub.yml`, and the job `install` writes the installer. Its step
summary names the installer, the release, the decision and the platforms:

| Installer | Release | Decision | Platforms |
|:--|:--|:--|:--|
| catalog/maintainer/install.sh | v0.6.1 | publish | darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 |

In octolab/install, `main` has a new commit signed by the App, with
`catalog/maintainer/index.json`, `catalog/maintainer/install.sh`,
`catalog/maintainer/icon.svg` and `history/maintainer/v0.6.1.json`:

```text
chore(maintainer): install v0.6.1

Platforms: darwin/amd64 darwin/arm64 linux/amd64 linux/arm64
Source: octomation/maintainer@acd39335fdb77d82c4f33dac6fac945d98dfd9fe
Publisher: octomation/install-action@v0.4.3
```

Once octolab/install deploys, a few minutes later, the script installs the
release, by the command the catalog shows:

```bash
curl -sSf https://install.octolab.org/maintainer | sh -s -- -b /usr/local/bin
```

octolab/install builds its page of the project from the record. The script
installs any other release tag from `since` on, `sh -s -- v0.6.2`: the
first publication installs from its own release, and the range grows with
every next release of the same layout published through the action. To
vouch for older releases of the same layout, pass the `since` input; the
action checks that each of them has the files the installer asks for. See
[since](/publish/#since-how-far-back-an-installer-goes).

## Publish a tag again

Rerun the failed job, or run the `Hubs` workflow by hand, **Actions → Hubs →
Run workflow**, with the tag; an empty tag is the latest stable release:

```sh-template
gh workflow run cd.hub.yml -f tag=v0.6.1
```

Publishing the tag the catalog installs reads the repository and the
release again and rewrites the record: the way to bring a new description,
new topics or a new release title to the catalog without a release, since
the catalog doesn’t follow the repository. Publishing an older tag adds its
version to `history/<name>/`, `chore(maintainer): list v0.6.0`, and leaves
the current installer as it is: the decision `history`. A rerun is always safe: the
same release and action give the same bytes, `unchanged`.

To try a publication first, a workflow of your own can pass `dry-run: true`
to the action: it does everything but write, and logs the installer, the
record and the version file as diffs against the files in the catalog.
[What the action does](/publish/) has every case.

## A step of the release job

The action may also run as a step of the release job, right after
GoReleaser: it reads the configuration at the tag and the release through
the API as the job of its own does, and needs the release published, not a
draft, with every file the installer downloads.

```yaml
      - name: Publish the release
        uses: goreleaser/goreleaser-action@a4f02ab5355a589de60d917a659ce617ed19b3de # v7.3.0
        with:
          distribution: goreleaser
          version: v2.20.3
          args: release --clean
        env:
          GITHUB_TOKEN: ${{ github.token }}
      - name: Mint the catalog token
        if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
        id: catalog
        uses: actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3.4.0
        with:
          client-id: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          private-key: ${{ secrets.OCTOLAB_RELEASER_KEY }}
          owner: octolab
          repositories: install
          # no permission-* inputs: the token inherits the App's Contents:
          # write and Variables: read, which the gate needs
      - name: Publish the installer
        if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
        uses: octomation/install-action@v0.4.3
        with:
          token: ${{ steps.catalog.outputs.token }}
          catalog-repository: octolab/install
```

The price is the rerun, and the other hubs: a failure here fails the
release job, a rerun of it runs GoReleaser again, and the record gets
`neighbors: []`, since no `links` job ran before it. The job `install` of
`cd.hub.yml` is rerun alone.

## Next

- [What the action does](/publish/): the steps of a publication and every
  decision.
- [The release model](/model/): what the action reads of the
  configuration, and what it refuses.
- [The hubs](/hubs/): the card, the links between hubs, the history and
  revoking a name.
- [What the installer does](/installer/): flags, platforms, checksums and
  formats.
- [Troubleshooting](/troubleshooting/): what each refusal means and how to fix it.
