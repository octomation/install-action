---
code: null
id: I_kwDOV9uqM88AAAABj3rAGA
databaseId: 6702153752
number: 2
url: https://github.com/octomation/install-action/issues/2
title: "publish: bring the tool's card with the installer"
issueType: Feature
labels:
  - "effort: medium"
  - "impact: medium"
  - "scope: code"
  - "scope: docs"
  - "type: feature"
assignees:
  - kamilsk
milestone: null
parent: null
issueFields: {}
state: OPEN
stateReason: null
duplicateOf: null
createdAt: 2026-11-30T17:24:32Z
updatedAt: 2026-11-30T17:25:20Z
lastEditedAt: 2026-11-30T17:25:20Z
closedAt: null
---

# publish: bring the tool's card with the installer

## Motivation

The action writes `dist/<name>` into octolab/install and nothing else, so the card a person reads about the tool on install.octolab.org (title, tagline, summary, icon, site, changelog, the check command, `brew` and `skills`) is written by hand in that catalog's `docs/catalog.json`. A tool's first stable release therefore leaves octolab/install red until someone adds the card, as Tact Reminders v0.1.0 did on 2026-11-30, and a new description or site of a tool has to be edited twice.

The same split is under way for the skills catalog (octolab/skills#6, octomation/skills-action#5) and the Homebrew tap (octolab/homebrew-tap#12): the gate apart, the description coming with the publication. The catalog side for the installer is octolab/install#63, which this one unblocks.

## PoC

```yaml
- uses: octomation/install-action@v0.2.0
  with:
    token: ${{ steps.catalog.outputs.token }}
    dist: dist
    # optional, defaults from the tool's repository on GitHub
    tagline: See every deadline coming.
    check: remindersctl version
```

## Acceptance criteria

- [ ] A publication writes the tool's card next to `dist/<name>`, from the action's inputs or else from the tool's GitHub repository (description, homepage, topics), and a later publication updates it.
- [ ] A first publication of a tool leaves the catalog green and shows the tool with its card.
- [ ] The token needs no permission beyond what the action has today.
- [ ] README and AGENTS.md describe the card inputs.

## Out of scope

- How the installer script is rendered.
- Moving octolab/install onto the card it writes: octolab/install#63.
