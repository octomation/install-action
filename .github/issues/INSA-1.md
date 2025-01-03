---
code: INSA-1
id: I_kwDOV9uqM88AAAABj3rAGA
databaseId: 6702153752
number: 2
url: https://github.com/octomation/install-action/issues/2
title: "publish: admit the publisher in GitHub and bring the tool's record with the installer"
issueType: Feature
labels:
  - "type: feature"
  - "scope: code"
  - "scope: docs"
  - "impact: medium"
  - "effort: medium"
assignees:
  - kamilsk
milestone: null
parent: null
issueFields: {}
state: CLOSED
stateReason: COMPLETED
duplicateOf: null
createdAt: 2026-11-30T17:24:32Z
updatedAt: 2026-12-25T11:03:54Z
lastEditedAt: 2026-12-25T11:03:54Z
closedAt: 2026-12-04T19:16:33Z
---

# publish: admit the publisher in GitHub and bring the tool's record with the installer

## Motivation

Two things about a tool live by hand in octolab/install today, mixed in one file, `docs/catalog.json`: who may publish under a name, and the card a person reads about the tool on install.octolab.org (title, tagline, summary, icon, site, changelog, the check command). A tool's first stable release therefore leaves the catalog red until someone adds it there, as Tact Reminders v0.1.0 did on 2026-11-30, and a new description of a tool has to be edited twice.

The four OctoLab hubs move to one contract (hub-kit, `scripts/hub-kit.mjs`): the gate becomes an organization variable of octolab per publisher, `PUB_<NAME>` = `<name>=<owner>/<repo>`, shared with the hubs that admit it, and the record comes with the publication, from one `.github/card.json` in the tool's repository that feeds every hub. The same move is under way for the skills catalog (octolab/skills#6, octomation/skills-action#5) and the Homebrew tap (octolab/homebrew-tap#12); the catalog side for the installer is octolab/install#63, which reads what this one writes.

## PoC

```json
{
  "schema": 1,
  "title": "Tact Reminders",
  "emoji": "📅",
  "tagline": "See every deadline coming.",
  "summary": "Keep reminders as Markdown notes with a window from start to due.",
  "site": "https://reminders.octolab.org/",
  "kind": "service",
  "status": "active",
  "icon": "docs/public/icon.svg",
  "hubs": { "install": { "check": "remindersctl version" } }
}
```

With this `.github/card.json` at the release tag and `PUB_REMINDERS` = `reminders=tact-app/reminders` shared with octolab/install, the `install` job, with the Releaser App granted Variables: read and its mint step without `permission-*` inputs, writes one commit with `dist/reminders`, `catalog/reminders/index.json` and `catalog/reminders/icon.svg`, with the trailers `Source: tact-app/reminders@<sha>` and `Publisher: octomation/install-action@v0.2.0`, and tags it `reminders--v0.1.1`. Without the variable the job fails before writing and prints the two `gh api` commands that admit it.

## Acceptance criteria

- [x] Before anything is written, the action reads the organization variables shared with the catalog with the catalog token; a repository not admitted under the name fails the run with the variable and both commands, a token that may not read the variables (401, 403) fails with the fix, and any other API failure (404, rate limit, network) is a warning, never a refusal.
- [x] A publication writes `catalog/<name>/index.json` in hub-kit's canonical form from `.github/card.json` at the release tag (`hubs.install`: `check`, `notice`, `upstream`), with `icon.svg` and `og.png` when they pass their checks, in the same commit as `dist/<name>`; a file that fails is left out with a warning, and no card or an invalid one is a warning and no record.
- [x] The commit carries `Source: <owner>/<repo>@<sha>` and `Publisher: octomation/install-action@vX.Y.Z`, the version of the action itself whatever ref a workflow pins.
- [x] The verified publication commit is tagged `<name>--vX.Y.Z`; a re-render of the same version never moves the tag, and a rerun that finds the installer without its tag puts it back.
- [x] The existing ownership check by the installer's `# source:` header stays.
- [x] The action's inputs don't change; the catalog token needs the App's Variables: read besides Contents: write, and the project's mint step drops `permission-*` inputs so that the token inherits both.
- [x] README, AGENTS.md (with "A hub refused the publication") and install-action.octolab.org describe the gate, the card, the record and the tag.

## Out of scope

- How the installer script is rendered.
- Links to the tool's Formula and agent skill on install.octolab.org: the catalog reads them from the tap and the skills catalog, not from the card.
- Moving octolab/install onto the records it receives, and its provenance check: octolab/install#63.
- Seeding the variables of today's publishers: the owner runs `seed-publishers.mjs` before the release.
