import { Footer, Layout, Navbar } from 'nextra-theme-docs'
import { Head } from 'nextra/components'
import { getPageMap } from 'nextra/page-map'
import 'nextra-theme-docs/style.css'
import './globals.css'
import './brand.css'
import './landing.css'
import { siteUrl } from '../site.mjs'
import { groupReleases } from '../navigation.mjs'

export const metadata = {
  title: { default: 'install-action — Ship the release. install.octolab.org installs it.', template: '%s · install-action' },
  description: 'A GitHub Action that publishes the installer of a GoReleaser release to install.octolab.org: after the release, one job reads what GoReleaser built and writes one POSIX shell script into the octolab/install catalog.',
  metadataBase: new URL(siteUrl),
  icons: { icon: `${process.env.BASE_PATH || ''}/icon.svg` },
}

function withExportLinks(items) {
  return items.map(item => ({
    ...item,
    ...('frontMatter' in item && { href: item.href || `${item.route.replace(/\/$/, '')}/` }),
    ...(item.children && { children: withExportLinks(item.children) }),
  }))
}

export default async function RootLayout({ children }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <Head color={{ hue: 263, saturation: 50, lightness: { light: 47, dark: 78 } }} backgroundColor={{ light: 'rgb(250, 248, 245)', dark: 'rgb(19, 17, 24)' }}>
        {/* The site has its own dark theme, and the illustrations their own palette. */}
        <meta name="darkreader-lock" />
      </Head>
      <body>
        <Layout
          navbar={<Navbar logo={<span className="wordmark"><span className="brand-emoji" aria-hidden="true">📦</span>install-action</span>} projectLink="https://github.com/octomation/install-action" />}
          pageMap={withExportLinks(groupReleases(await getPageMap()))}
          docsRepositoryBase="https://github.com/octomation/install-action/tree/main/docs"
          footer={<Footer><div className="site-footer"><span><b>install-action</b> <span>Ship the release. install.octolab.org installs it.</span></span><span>MIT © {new Date().getFullYear()} <a href="https://github.com/octolab">OctoLab</a></span></div></Footer>}
          search={null}
          copyPageButton={false}
          feedback={{ content: 'Something unclear?', link: 'https://github.com/octomation/install-action/issues/new' }}
          nextThemes={{ defaultTheme: 'system' }}
        >
          {children}
        </Layout>
      </body>
    </html>
  )
}
