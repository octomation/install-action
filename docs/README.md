# install-action documentation

An English site for install-action v0.3.3: a landing page that plays one release from GoReleaser to `curl | sh`, the guides of a project’s release workflow, the reference and the changelog. Nextra 4 on Next.js, the stack and layout shared with octomation/vanity-action, octomation/skills-action, octopot/indexit, octomation/maintainer and octopot/sushi.

## Run locally

Use Node 24 (the CI version). From `docs/`:

```sh
npm ci
npm run dev
```

Open the local URL printed by Next.js, normally <http://localhost:3000>.

## Build

For GitHub Pages, from `docs/`:

```sh
npm ci
TARGET=static SITE_URL=https://install-action.octolab.org/ npm run build
```

This is everything CI needs: no install in the repository root. Static output is written to `docs/dist/`. `SITE_URL` is required; add `BASE_PATH=/install-action` only when hosting under a path, as on the default `octomation.github.io/install-action/`. The [Pages workflow](../.github/workflows/cd.docs.yml) supplies both: from the Pages configuration on main, from `.github/settings.json` for pull requests.

For a production server: `npm run build`, then `npm start`.

## Edit the content

| Location | Purpose |
| --- | --- |
| `content/index.mdx` | The landing page: the hero, the release stage, one section per idea, the release workflow, the release band, the install band |
| `components/release.jsx` | The landing’s illustrations: the release stage, the job, the decision, the platform and the header. The maintainer release is `tests/fixtures/maintainer`, the hashes and the platform demo’s tool are made up; the decisions, messages, header lines and platform rules are the action’s own |
| `components/reveal.jsx` | Fades a block in when it scrolls into view |
| `content/quick-start.md` | Get started: the configuration, with no include_meta, the secrets, the catalog’s admission in `PUB_INSTALL`, the job and its catalog input, the names the catalog already has, the card on GitHub, the first release and `since`, a dispatch to publish a tag again, the step of the release job |
| `content/publish.md` | The steps of a publication, the configuration and its witness, the record and its check with `cue`, the gate in `PUB_INSTALL`, the owner of a name, the action’s directory and the decision table, `since`, the check and the commit, a race on main, a dry run, the log |
| `content/installer.md` | The installer: flags, `since`, platforms, downloads, checksums, formats, exit codes, the header |
| `content/model.md` | The release model made from the GoReleaser configuration: the project’s side, where the configuration comes from, the keys, the defaults of GoReleaser v2.20.3, the templates, the witness, and every refusal; `scripts/config.mjs` and `scripts/template.mjs` name it as their contract |
| `content/decisions.md` | Why it works this way: the configuration as godownloader read it, no godownloader fork, one installer per project and its `since`, the gate in GitHub, the action’s own directory, the record built from the release, the schema and the check the action owns, an installer that names no address, POSIX sh, include_meta, deterministic bytes |
| `content/tauri.md` | A design note, not implemented and open again since v0.3.0: installers of Tauri apps such as octopot/sushi |
| `content/reference.md` | Inputs, outputs, requirements, the step summary, the exit codes, the catalog’s directory, names and their owner, the gate and its administration, the commit, the record, `install-action check` and the example catalog, and the versions of writers and catalogs |
| `content/render-command.md` | The `render` and `check` commands for maintainers |
| `content/troubleshooting.md` | Every notice, warning and refusal of the action, the render and check commands and the installer, quoted, with its fix |
| `content/changelog/index.mdx` | Release overview |
| `content/changelog/v*.md` | The release notes, also the GitHub release bodies and the changelog’s announcements: a heading `# vX.Y.Z — Slogan.`, and an optional front matter `description` (see below) |
| `content/**/_meta.js` | Navigation order and labels |
| `navigation.mjs` | Release groups in the sidebar; keeps published release URLs unchanged |
| `app/globals.css` | Shared styles, byte-identical to octopot/indexit |
| `app/brand.css` | install-action’s tokens over the shared styles: the palette of vanity-action, ivory paper, plum ink, violet, a little gold |
| `app/landing.css` | The landing page and its consoles, dark in either theme |
| `app/layout.jsx` | Site identity and Nextra theme |
| `app/[[...mdxPath]]/page.jsx` | Page titles and social metadata |
| `public/icon.svg` | The favicon: a gold package and a download arrow on violet |
| `public/thumb.png` | The social preview of the home page and the picture of the changelog’s announcements, 2400×1260 (see [below](#social-preview-image)) |
| `scripts/thumb.html`, `scripts/thumb.mjs` | The source of `thumb.png` and its renderer |

The public origin in metadata comes from `SITE_URL` (see `site.mjs`). Internal links use Next.js/Nextra and keep the configured base path. Get started lives at `/quick-start/`; the guides stay at the top level, such as `/publish/` and `/model/`. The changelog is a section of the same sidebar, with All releases first; `navigation.mjs` groups release pages into `v0.1.x` and later branches, newest first. Add each release note and its label to `content/changelog/_meta.js`; keep the notes at `content/changelog/{tag}.md`, so published links and `cd.yml` stay valid.

A release note starts with the heading `# vX.Y.Z — Slogan.`, the slogan at most 48 characters; a front matter with one key, `description`, one line of at most 400 characters, may precede it. Before it publishes the release, `cd.yml` runs octomation/changelog-action with `command: check`, at the version of the job `changelog` of `cd.hub.yml`, in a job of its own that may only read: the action checks the note and `public/thumb.png` as the announcement will, and gives the title and the body of the release; for a tag that is already released, the check is skipped. The job `changelog` of `cd.hub.yml` then announces the release on the changelog, with the links of the other channels.

The newest release's changelog card says `LATEST`, the landing’s pill “Latest release” and its release band “THE LATEST RELEASE”; the release commit of the next version moves them to it, as AGENTS.md describes for every release.

The guides restate the action’s contract: when an input, an output, a decision or a message changes in `action.yml` or `scripts/`, change the page that quotes it, and the illustrations in `components/release.jsx` that show it. `content/installer.md` quotes the rendered installer of `tests/fixtures/maintainer`; render it again when `scripts/installer.sh` changes:

```sh
node bin/install-action.mjs render --dist tests/fixtures/maintainer --repository octomation/maintainer
```

## Social preview image

`public/thumb.png`, 2400×1260, is the social preview of the home page, its `og:image`, and the picture octomation/changelog-action takes for the announcement of a release; other pages share a link without an image (`app/[[...mdxPath]]/page.jsx`). On ivory paper with a faint grid, it shows the `📦 install-action` wordmark, the slogan "Ship the release. install.octolab.org installs it." with the second sentence in violet, the monospaced line "One release in. One script out." and the version label at the bottom left. On the right are two panes of the landing’s release stage, held at the end of the run: the checks of the action with its decision, and the signed catalog commit with its diff and the installer’s URL.

`scripts/thumb.html` is a page of 1800×945 CSS pixels with the styles of `app/brand.css` and `app/landing.css`; `scripts/thumb.mjs` renders it with headless Chrome at a scale of 4/3, which gives 2400×1260. It needs a copy of `playwright-core` the script can import:

```sh
PLAYWRIGHT_CORE=/path/to/playwright-core/index.js npm run thumb
```

The version label `v0.3.0` is set in `ui-monospace` (Menlo on macOS), weight 600, 26 px, colour `#6c3fb4`; its box is x 96, y 855, 94×26 in CSS pixels, x 128, y 1140, 125×35 in the image. A release changes only the text of `.version` in `thumb.html` and renders again; the script prints the box of the label in CSS pixels. Compare the result with the previous image: only the pixels inside that box may change.

## Change the domain

The site is served from the custom domain `install-action.octolab.org`, recorded as `pages.cname` in [`.github/settings.json`](../.github/settings.json), with HTTPS enforced; `octomation.github.io/install-action/` redirects to it, keeping the path. The build bakes the domain into asset paths and metadata, and changing it in Settings → Pages triggers no rebuild. To change it:

1. Change Settings → Pages → Custom domain, and keep Enforce HTTPS on once the certificate is issued.
2. Update `pages.cname` to match (remove it for the default domain), and the places that spell the domain out: the build command here, `site.mjs`, `AGENTS.md`, the root `README.md`, and `tests/pages.test.mjs`, which asserts `pages.cname`. Push to main: a change to `.github/settings.json` runs [`cd.docs.yml`](../.github/workflows/cd.docs.yml), which rebuilds and deploys the site; otherwise run `gh workflow run cd.docs.yml -f reason="domain change"`.

The daily [`doctor.yml`](../.github/workflows/doctor.yml) compares the Pages configuration with `.github/settings.json`, HTTPS enforcement included, and checks the live site.
