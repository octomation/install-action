import { member } from './kit/family.mjs'

export const site = {
  ...member('install-action'),
  description: 'A Node.js 24 GitHub Action that builds one sha256-verified POSIX shell installer from .goreleaser.yml at a signed tag and commits it with its Hugs record to install.octolab.org.',
  github: 'https://github.com/octomation/install-action',
  indexDoc: 'quick-start',
  legacyDocs: ['publish', 'installer', 'model', 'decisions', 'hubs', 'tauri', 'reference', 'render-command', 'troubleshooting'],
  wire: {
    uses: `uses: octomation/install-action@<sha> # vX.Y.Z\nwith:\n  tag: \${{ needs.tag.outputs.tag }}\n  links: \${{ needs.links.outputs.links }}\n  token: \${{ steps.hub.outputs.token }}\n  catalog-repository: octolab/install`,
    command: 'npx --yes github:octomation/install-action#vX.Y.Z preview --path . --catalog-repository octolab/install',
    note: 'Replace <sha> with the release commit SHA (or run the bundled agent skill). Admitting a new repository into PUB_INSTALL requires an organization owner.',
  },
}
