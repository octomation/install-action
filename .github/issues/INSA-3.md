---
code: INSA-3
id: I_kwDOV9uqM88AAAABlNic2w
databaseId: 6792191195
number: 6
url: https://github.com/octomation/install-action/issues/6
title: "publish: one PUB_INSTALL gate, a record with a schema, the catalog from the caller"
issueType: Feature
labels:
  - "type: feature"
  - "scope: inventory"
  - "impact: high"
  - "effort: large"
assignees:
  - kamilsk
milestone: null
parent: null
issueFields: {}
state: CLOSED
stateReason: COMPLETED
duplicateOf: null
createdAt: 2026-12-04T12:36:21Z
updatedAt: 2026-12-25T11:03:59Z
lastEditedAt: 2026-12-25T11:03:59Z
closedAt: 2026-12-04T19:16:38Z
---

# publish: one PUB_INSTALL gate, a record with a schema, the catalog from the caller

## Motivation

v0.2.0 admits a publisher by one organization variable per project, `PUB_<NAME>` = `"<name>=<owner>/<repo>"`, writes the record from a `.github/card.json` the project has to keep, with icon and preview files and a tag `<name>--vX.Y.Z` per version in the catalog, and only refuses when the token may not read the variables. It also names its catalog: `catalog-repository` defaults to octolab/install and the installer's URL is install.octolab.org. No project has published with v0.2.0 yet: octolab/install has no `catalog/` and no `--v` tags.

[octomation/changelog-action](https://github.com/octomation/changelog-action) v0.1.0 proved a simpler form in the changelog of octopot/kamil.samigullin.info: one variable per catalog, `PUB_CHANGELOG`, a JSON object of name to repository id; the record built at run time from the release and the repository's own description and checked against a schema the action ships; the catalog pins the action's npm package and vets its records with that schema; the catalog repository passed by the caller. A maintainer admits a project with one command, a project keeps no card file, and the catalog checks every record against the contract it pins.

## PoC

```yaml
      - name: Mint the catalog token
        id: catalog
        uses: actions/create-github-app-token@v3.4.0
        with:
          client-id: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          private-key: ${{ secrets.OCTOLAB_RELEASER_KEY }}
          owner: octolab
          repositories: install
      - name: Publish the installer
        uses: octomation/install-action@v0.3.0
        with:
          token: ${{ steps.catalog.outputs.token }}
          catalog-repository: octolab/install
```

```console
$ gh variable get PUB_INSTALL --org octolab
{"godownloader":415391941,…,"maintainer":325270885,"reminders":1477481831,…}
$ cue vet -c -d '#Record' node_modules/install-action/schema/install.cue catalog/maintainer/index.json
```

## Acceptance criteria

- [x] The gate is `PUB_INSTALL`, a JSON object of installer name to repository id shared with the catalog alone; the id comes from GitHub and must match `GITHUB_REPOSITORY_ID`; a renamed repository stays admitted. Every failure refuses, a failure to read the variable too, and no message shows its value. A refusal prints the one command that admits the name and the rerun.
- [x] The record `catalog/<name>/index.json` is built from the release and the repository (its description is the card, its https homepage the URL), passes `cue vet` against `schema/install.cue` before anything is written, and goes into the same commit as the installer, `catalog/<name>/install.sh`: the action's own directory holds exactly these two files, and a publication reads and writes nothing else of the catalog. No `.github/card.json`, no icon or preview files, no catalog tags; `catalog-tag` is gone.
- [ ] The npm package ships `schema/`, `install-action check` and `examples/catalog/`; a catalog pins `github:octomation/install-action#v0.3.0` and runs the check before it deploys, and `publish` runs the same check on its directory before the commit.
  **Deferred:** The v0.3.0 package shipped the check. The Install showcase adopted that package workflow with v0.3.1 in 46c7fbb, so the exact v0.3.0 deployment pin was skipped.
- [x] `catalog-repository` is required to publish and is all a publisher names. The installer names no address: the catalog serves it where it decides, and never parses it. Nothing in the action names a catalog or reserves a name.
- [x] `scripts/hub-kit.mjs`, its fixtures and its test are removed; AGENTS.md, README.md and the site describe the new contract.
- [x] The installer is made from the project's GoReleaser configuration with the defaults of the GoReleaser `ci` pins, checked against `metadata.json` and `artifacts.json` of the release; it installs every release from `since` on, which the record holds and the action keeps or the project claims, and answers an older tag with where the older releases are.

## Out of scope

- octolab/install itself: pinning the package and checking its records against the schema and `PUB_INSTALL` is octolab/install#64, after this release; records for its godownloader and vendored scripts are not planned.
- Moving the `PUB_<NAME>` variables into `PUB_INSTALL`: done by the owner of octolab on 2026-12-04, nine names, and the old variables are no longer shared with octolab/install.
- The other OctoLab hubs and their actions, still on hub-kit.
