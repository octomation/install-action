---
code: null
id: I_kwDOV9uqM88AAAABmt-eiQ
databaseId: 6893313673
number: 11
url: https://github.com/octomation/install-action/issues/11
title: "record: write the card in schema 1, the one schema of every hub"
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
state: OPEN
stateReason: null
duplicateOf: null
createdAt: 2026-12-09T10:40:50Z
updatedAt: 2026-12-09T10:41:49Z
lastEditedAt: 2026-12-09T10:41:49Z
closedAt: null
---

# record: write the card in schema 1, the one schema of every hub

## Motivation

Since v0.3.1 `publish` writes the card of an installer, `catalog/<name>/index.json`, as `schema: 2` (`#RecordV2` of `schema/install.cue`), and the action still reads `schema: 1` as `#RecordV1`, the record of v0.1.0 to v0.3.0. No catalog holds a record of that old form any more: [octolab/install](https://github.com/octolab/install) has four records, indexit, maintainer, pulse and reminders, all of `schema: 2`.

The hubs of the line read one another's records, and [octolab/hugs](https://github.com/octolab/hugs) builds its pages from all of them. Today the number says different things in different hubs: [vanity-action](https://github.com/octomation/vanity-action) and [changelog-action](https://github.com/octomation/changelog-action) write `schema: 1`, the common core of the hubs is labelled version 1 in every schema that carries it, while install-action, brew-action and skills-action write the same core as `schema: 2`. Every reader then keeps a table of which number means what in which hub. The line moves to one rule: the card of every hub is `schema: 1`, and a number above 1 means a real change of the shape that every hub makes together.

## PoC

```console
$ jq .schema catalog/indexit/index.json history/indexit/v0.4.2.json
1
1
$ npx -y github:octomation/install-action#<release> check --root . --gate required
4 record(s): each a whole pair, admitted by PUB_INSTALL
```

## Acceptance criteria

- [ ] `publish` writes the card as `schema: 1` with the fields of today's `schema: 2`; `schema/install.cue` names one form of the card, and the documentation, the skill and the release note say so.
- [ ] The form of v0.1.0 to v0.3.0 is gone from the action: no reader, no schema definition, no fixture of it. A record of that form, if a catalog still holds one, is either removed or rewritten in the new form, and the release note says which.
- [ ] `check` accepts a card of `schema: 1` and refuses a card of `schema: 2` with a message that names the fix: publish again, or the one command that rewrites the card. The troubleshooting page holds that refusal.
- [ ] The four cards of octolab/install move to `schema: 1` in one commit, and the catalog site of that repository (`hub/read.mjs`, its stubs and scenarios) reads them; its check in CI passes with the new release pinned.
- [ ] The build of octolab/hugs expects `schema: 1` for the install records, and its copy of the records is taken again after the move.
- [ ] The installers stay the same byte for byte; only `index.json` changes.
- [ ] The move lands together with the same move in brew-action (https://github.com/octomation/brew-action/issues/9) and skills-action (https://github.com/octomation/skills-action/issues/11), so that no catalog site reads two meanings of one number.

## Out of scope

- The files of `history/<name>/`: they are `schema: 1` already.
- The fields of the card: this is a change of the number, not of the shape.
- vanity-action and changelog-action: they write `schema: 1` already.
