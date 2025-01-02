// Landing copy for octomation/install-action ("Linear × Stripe — Dichroic Laser Optics").

export const copy = {
  hero: {
    title: 'Signed archives in. One curl | sh out.',
    lead: 'Synthesizes a deterministic POSIX shell installer from .goreleaser.yml on every signed tag, verifies SHA-256 checksums, and publishes to install.octolab.org.',
  },

  pillars: [
    {
      title: 'Zero script upkeep',
      text: 'Reads archive templates and binary names directly from .goreleaser.yml on every release.',
    },
    {
      title: 'SHA-256 verified',
      text: 'Matches every platform archive against published release checksums before committing.',
    },
    {
      title: 'Pure POSIX sh',
      text: 'Runs everywhere with uname fallbacks and final-line stream truncation protection.',
    },
  ],

  sequence: {
    title: 'Checked before a byte lands.',
    lead: 'Validates repository admission, GoReleaser templates, release archive digests, and CUE v1 contracts before committing.',
    modes: [
      {
        name: 'Release publish',
        simulated: true,
        command: 'git push origin v1.2.0',
        steps: [
          { gate: 'PUB_INSTALL', note: 'verifies repository ID admission and ownership.yml' },
          { gate: '.goreleaser.yml', note: 'parses archive templates and binary names at v1.2.0' },
          { gate: 'sha256 sums', note: 'confirms every platform archive matches release checksums' },
          { gate: '#InstallRecord', note: 'validates CUE v1 and commits install.sh + history' },
        ],
      },
      {
        name: 'PR preflight',
        command: 'npx --yes github:octomation/install-action#vX.Y.Z preview --path . --catalog-repository octolab/install',
        steps: [
          { gate: 'working copy', note: 'reads .goreleaser.yml, README.md, thumb.png, and icon.svg' },
          { gate: 'POSIX render', note: 'synthesizes installer script and checks platform coverage' },
          { gate: 'ownership', note: 'checks whether the installer name is yours, free, or held' },
          { gate: 'read-only', note: 'surfaces warnings on pull requests with zero showcase writes' },
        ],
      },
      {
        name: 'Local render',
        command: 'npx --yes github:octomation/install-action#vX.Y.Z render --config .goreleaser.yml --tag v1.2.0',
        steps: [
          { gate: 'pure inputs', note: 'depends only on GoReleaser config, tag, name, and action version' },
          { gate: 'zero timestamps', note: 'identical inputs always emit byte-identical POSIX sh' },
          { gate: 'domain-neutral', note: 'hardcodes no showcase hostname inside the rendered script' },
        ],
      },
    ],
  },

  lab: {
    eyebrow: 'Deterministic state machine',
    title: 'Catalog states & platform resolver.',
    lead: 'Inspect all eight idempotent catalog transitions, test live uname fallback chains, or step through the POSIX script header.',
  },

  bridge: {
    contract: '#InstallRecord',
    eyebrow: 'Showcase contract',
    title: 'The action writes facts. Hugs builds the door.',
    lead: 'Commits catalog/rocket/install.sh and a CUE-validated #InstallRecord into octolab/install.',
    recordPath: 'catalog/rocket/index.json',
    recordJson: `{
  "schema": 1,
  "type": "install",
  "profile": "published",
  "repository_id": 700000001,
  "repository": "acme/rocket",
  "tag": "v1.2.0",
  "sha": "5b7a9aba9e46ca6d6382553aff33fee77268ddfd",
  "published_at": "2026-11-15T10:30:00Z",
  "slogan": "Launch from anywhere",
  "links": {
    "release": "https://github.com/acme/rocket/releases/tag/v1.2.0"
  },
  "written_by": "octomation/install-action@vX.Y.Z",
  "project": {
    "name": "rocket",
    "title": "Rocket",
    "about": "Launches local services from the command line.",
    "description": "Rocket starts, watches and stops the services of a project on a laptop, with one command for each.",
    "emoji": "🚀",
    "url": "https://rocket.acme.example/",
    "kind": "cli",
    "theme": "dev-workflow",
    "family": "acme",
    "status": "active",
    "archived": false,
    "fork": false,
    "upstream": null,
    "license": "MIT"
  },
  "neighbors": [
    {
      "type": "brew",
      "showcase": "octolab/homebrew-tap",
      "name": "rocket",
      "tag": "v1.2.0",
      "package": "formula",
      "service": true
    },
    {
      "type": "skills",
      "showcase": "octolab/skills",
      "name": "rocket",
      "tag": "v1.2.0",
      "skills": ["rocket"]
    }
  ],
  "icon": "icon.svg",
  "since": "v1.0.0",
  "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"],
  "binaries": ["rocket"],
  "checksum": "sha256",
  "layout": "749f88e59a06790c91670d67d73f8de3682bc14ab9337c3777f47b43131016cf",
  "script": "install.sh",
  "version_command": "rocket version",
  "notice": null
}`,
    hugsUrl: 'https://hugs.octolab.net/',
    note: 'Inspect any script before piping to sh, and pass -b ~/.local/bin to choose your target directory.',
    channels: [
      {
        type: 'install',
        accent: '#38ef9c',
        demo: true,
        name: 'Paired showcase',
        what: 'Serves install.sh + human & agent cards',
        host: 'install.octolab.org',
        href: 'https://install.octolab.org/',
        command: 'curl -sSf https://install.octolab.org/rocket | sh -s -- -b ~/.local/bin',
      },
      {
        type: 'skills',
        accent: '#d47aff',
        name: 'Bundled agent skill',
        what: 'Wires cd.hub.yml and CI preview checks',
        host: 'skills.octolab.org',
        href: 'https://skills.octolab.org/',
      },
      {
        type: 'changelog',
        accent: '#ff6b4a',
        name: 'Release feed',
        what: 'Announces releases with verified neighbor links',
        host: 'changelog.octolab.org',
        href: 'https://changelog.octolab.org/',
      },
    ],
  },

  agents: {
    eyebrow: 'Agent-native setup',
    title: 'Hand one prompt to your agent.',
    lead: 'Ships with skills/install-action/SKILL.md and explicit stop_if guardrails so coding agents wire your workflow without guessing.',
    prompt: 'Connect this GoReleaser repository to octolab/install using octomation/install-action. Read AGENTS.md and https://install-action.octolab.org/docs/agents/index.md (including stop_if rules) first, pin the action by commit SHA, add preview to CI, and run preview locally.',
  },

  lineup: {
    eyebrow: 'Hugs Actions family',
    title: 'Five independent channels.',
    lead: 'Connect one channel or all five — each owns its showcase while sharing CUE v1 schemas, SHA pins, and idempotent reruns.',
  },
}
