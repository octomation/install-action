---
code: INSA-4
id: I_kwDOV9uqM88AAAABmr-AHA
databaseId: 6891208732
number: 10
url: https://github.com/octomation/install-action/issues/10
title: "publish: install a project that GoReleaser's Go builder does not build"
issueType: Feature
labels:
  - "effort: large"
  - "impact: medium"
  - "scope: code"
  - "type: feature"
assignees:
  - kamilsk
milestone: null
parent: null
issueFields: {}
state: OPEN
stateReason: null
duplicateOf: null
createdAt: 2026-12-09T08:45:44Z
updatedAt: 2026-12-09T08:45:45Z
lastEditedAt: null
closedAt: null
---

# publish: install a project that GoReleaser's Go builder does not build

## Motivation

install.octolab.org gives an address only to a project whose installer the action can make from a GoReleaser configuration with Go builds. Two projects of the line publish releases with one archive per platform and one `checksums.txt`, and v0.3.2 refuses both, so Homebrew stays their only channel:

- [lifeosm/harness](https://github.com/lifeosm/harness) is a Rust program GoReleaser builds with `builder: rust` for `aarch64-apple-darwin` and `x86_64-apple-darwin`. Its release v0.2.3 holds `harness_0.2.3_darwin-amd64.tar.gz`, `harness_0.2.3_darwin-arm64.tar.gz` and `checksums.txt`. The action stops at `.goreleaser.yml: builds[0].builder: rust; the action reads the builds of Go`.
- [octopot/sushi](https://github.com/octopot/sushi) is a macOS application with no GoReleaser configuration. Its release v0.3.1 holds `sushi_0.3.1_darwin-arm64.zip` with `Sushi.app` inside, and `checksums.txt`. The action stops at `octopot/sushi v0.3.1: no GoReleaser configuration (.goreleaser.yml, .goreleaser.yaml, goreleaser.yml, goreleaser.yaml); set the input config to its path`.

A maker of a program in another language, or of an application, should get the same address, the same checks and the same record as a maker of a Go program.

## PoC

```console
$ curl -sSf https://install.octolab.org/harness | sh -s -- -b ~/bin
harness: checking GitHub for the latest release
harness: found v0.2.3 for darwin/arm64
harness: installed ~/bin/harness
$ curl -sSf https://install.octolab.org/sushi | sh
sushi: checking GitHub for the latest release
sushi: found v0.3.1 for darwin/arm64
sushi: installed Sushi.app
```

## Acceptance criteria

- [ ] A release of lifeosm/harness publishes its record and its installer to a catalog; the installer installs `harness` on darwin/arm64 and on darwin/amd64 and verifies the download against `checksums.txt`.
- [ ] The record and the installer of a Rust build name its platforms as those of a Go build do (`darwin/arm64`), whatever the configuration calls its targets.
- [ ] A project without a GoReleaser configuration has one documented way to say what its release holds; the action checks it against the published release and refuses a difference, as it does for a model made from a GoReleaser configuration.
- [ ] A release of octopot/sushi publishes its record and its installer; the installer installs `Sushi.app` on darwin/arm64 and says where it put it; the record says that it installs an application, not a binary.
- [ ] `check --gate required`, the schema of the record and the skill accept both kinds; the documentation names what the action reads for each, and the troubleshooting page holds every new refusal.
- [ ] The installers of the projects published so far stay the same byte for byte.

## Out of scope

- Building or releasing a project: the action still reads a published release.
- Other package formats: dmg, pkg, msi, deb, rpm.
- Signing or notarizing an application: the installer installs what the release holds.
- Other catalogs: brew-action already publishes both projects.
