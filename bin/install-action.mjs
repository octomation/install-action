#!/usr/bin/env node
// install-action render: prints the installer of a GoReleaser release for
// maintainers, the same script the action publishes. install-action check:
// checks the records of a catalog, as publish does before its commit. See
// scripts/cli.mjs.
//
//   npx --yes github:octomation/install-action#v0.3.4 render --dist dist
//   npx --yes github:octomation/install-action#v0.3.4 check --root . --gate required

import { cli } from '../scripts/cli.mjs'

process.exitCode = await cli(process.argv.slice(2))
