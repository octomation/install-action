export default {
  '*': { theme: { timestamp: false } },
  index: {
    title: 'Home', type: 'page', display: 'hidden',
    theme: { layout: 'full', sidebar: false, toc: false, breadcrumb: false, pagination: false, copyPage: false },
  },
  documentation: { title: 'Documentation', type: 'page', href: '/quick-start/' },
  releases: { title: 'Changelog', type: 'page', href: '/changelog/' },
  'quick-start': 'Get started',
  publish: 'What the action does',
  installer: 'What the installer does',
  model: 'The release model',
  decisions: 'Why it works this way',
  hubs: 'The hubs',
  tauri: 'Beyond GoReleaser: Tauri apps',
  referenceGroup: { title: 'Reference', type: 'separator' },
  reference: 'Inputs and outputs',
  'render-command': 'Render an installer',
  troubleshooting: 'Troubleshooting',
  releaseHistory: { title: 'Changelog', type: 'separator' },
  // release breadcrumbs link to routes without the trailing slash of the export
  changelog: { title: 'Changelog', display: 'children', theme: { pagination: false, breadcrumb: false } },
}
