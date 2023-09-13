#!/usr/bin/env node
// install-action render: prints the installer of a GoReleaser release for
// maintainers, the same script the action publishes. See scripts/cli.mjs.
//
//   npx --yes github:octomation/install-action#v0.2.0 render --dist dist

import { cli } from '../scripts/cli.mjs'

process.exitCode = await cli(process.argv.slice(2))
