import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'vue/compiler-sfc'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { buildNotFoundShell, escapeQMetaScript, prerenderSsr } from '../bin/ssr-prerender.mjs'
import { createQuasarConfig } from '../src/quasar.factory.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf-8')

const tempDirs = []
afterEach(() => {
  vi.restoreAllMocks()
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

const findAll = (node, predicate, found = []) => {
  if (node.type === 1 && predicate(node)) found.push(node)
  for (const child of node.children || []) findAll(child, predicate, found)
  return found
}

const bindExp = (node, name) => {
  const prop = (node.props || []).find(p => p.type === 7 && p.name === 'bind' && p.arg?.content === name)
  return prop?.exp?.content?.replace(/\s+/g, '')
}

function createFixtureProject ({ strategy = 'prefix_except_default', maliciousTitle = false, withBootMeta = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'docsector-prerender-'))
  tempDirs.push(root)

  mkdirSync(join(root, 'src', 'pages', 'guide'), { recursive: true })
  mkdirSync(join(root, 'src', 'pages', 'manual'), { recursive: true })
  mkdirSync(join(root, 'public'), { recursive: true })
  writeFileSync(join(root, 'README.md'), '# Secret root README')
  writeFileSync(join(root, 'public', 'public-doc.md'), '# Public MD')

  writeFileSync(join(root, 'docsector.config.js'), `export default {
  siteUrl: 'https://docs.example.com',
  defaultLanguage: 'en-US',
  i18n: { strategy: ${JSON.stringify(strategy)} },
  languages: [
    { value: 'en-US', code: 'en', label: 'English' },
    { value: 'pt-BR', code: 'pt', label: 'Português' }
  ],
  branding: {
    name: 'Example',
    description: { 'en-US': 'Example docs', 'pt-BR': 'Docs Exemplo' },
    logo: 'https://docs.example.com/logo.png'
  },
  homePage: { source: 'local' }
}
`)

  const enTitle = maliciousTitle ? 'Queues </title><script>alert(1)</script> $\'' : 'Queues'
  const enDesc = maliciousTitle ? 'Desc " onload="alert(1) $&' : 'Queue guide'

  writeFileSync(join(root, 'src', 'pages', 'guide.book.js'), "export default { id: 'guide', label: 'Guide', icon: 'school', order: 1 }\n")
  writeFileSync(join(root, 'src', 'pages', 'guide.index.js'), `export default {
  '/queues': {
    config: { status: 'done', meta: { description: { 'en-US': ${JSON.stringify(enDesc)}, 'pt-BR': 'Guia de filas' } } },
    data: { 'en-US': { title: ${JSON.stringify(enTitle)} }, 'pt-BR': { title: 'Filas' } }
  },
  '/untranslated': {
    config: { status: 'done' },
    data: { 'en-US': { title: 'Untranslated' }, 'pt-BR': { title: 'Sem traducao' } }
  },
  '/shortcut': {
    config: { status: 'done', link: { to: '/guide/queues/' } },
    data: { 'en-US': { title: 'Shortcut' }, 'pt-BR': { title: 'Atalho' } }
  },
  '/empty-page': {
    config: { status: 'empty' },
    data: { 'en-US': { title: 'Empty' }, 'pt-BR': { title: 'Vazio' } }
  }
}
`)
  writeFileSync(join(root, 'src', 'pages', 'guide', 'queues.overview.en-US.md'), '# Queues EN\n')
  writeFileSync(join(root, 'src', 'pages', 'guide', 'queues.overview.pt-BR.md'), '# Filas PT\n')
  writeFileSync(join(root, 'src', 'pages', 'guide', 'untranslated.overview.en-US.md'), '# Untranslated EN\n')

  if (withBootMeta) {
    writeFileSync(join(root, 'src', 'pages', 'boot.js'), `export default {
  meta: {
    title: { 'en-US': 'Boot Home EN', 'pt-BR': 'Boot Home PT' },
    description: { 'en-US': 'Boot Desc EN', 'pt-BR': 'Boot Desc PT' }
  }
}
`)
    writeFileSync(join(root, 'src', 'pages', 'Homepage.en-US.md'), '# Home EN\n')
  } else {
    writeFileSync(join(root, 'src', 'pages', 'Homepage.en-US.md'), '---\nseoTitle: Example Docs\ndesc: Home EN\n---\n# Home EN\n')
    writeFileSync(join(root, 'src', 'pages', 'Homepage.pt-BR.md'), '---\nseoTitle: Docs Exemplo\ndesc: Home PT\n---\n# Home PT\n')
  }

  return root
}

describe('crawlable navigation links (Phase 2)', () => {
  it('renders book tabs as semantic <nav> with real <router-link> anchors in DefaultLayout and filters getFirstRoutePathByBook by locale', () => {
    const source = read('../src/layouts/DefaultLayout.vue')
    const { descriptor } = parse(source)
    const navs = findAll(descriptor.template.ast, n => n.tag === 'nav' && (n.props || []).some(p => p.name === 'class' && p.value?.content?.includes('d-book-tabs')))
    expect(navs).toHaveLength(1)

    const links = findAll(navs[0], n => n.tag === 'router-link')
    expect(links).toHaveLength(1)
    expect(bindExp(links[0], 'to')).toBe('getFirstRoutePathByBook(book.id)')
    expect(bindExp(links[0], 'aria-current')).toBe("activeBookTab===book.id?'page':null")
    expect(findAll(descriptor.template.ast, n => n.tag === 'q-tabs')).toEqual([])

    expect(descriptor.scriptSetup.content).toContain('if (topRoute.meta?.locale && topRoute.meta.locale !== activeLocale) continue')
  })

  it('renders Overview, Showcase and Versus subpage buttons with real :to links in DPage', () => {
    const { descriptor } = parse(read('../src/components/DPage.vue'))
    const submenu = findAll(descriptor.template.ast, n => n.tag === 'q-toolbar' && (n.props || []).some(p => p.name === 'id' && p.value?.content === 'submenu'))
    expect(submenu).toHaveLength(1)

    const btns = findAll(submenu[0], n => n.tag === 'q-btn' && bindExp(n, 'to') !== undefined)
    expect(btns.map(b => bindExp(b, 'to'))).toEqual(['overviewTo', 'showcaseTo', 'vsTo'])
  })

  it('buildNotFoundShell strips canonical/hreflang links (any attr order), prunes window.__Q_META__.link, re-escapes < after JSON roundtrip, and empties nested #q-app', () => {
    const qmeta = JSON.stringify({
      title: 'Home </script><script>alert(1)</script>',
      link: {
        canonical: { rel: 'canonical', href: 'https://docs.example.com/' },
        'alternate-en-US': { rel: 'alternate', hreflang: 'en-US', href: 'https://docs.example.com/' },
        'alternate-pt-BR': { rel: 'alternate', hreflang: 'pt-BR', href: 'https://docs.example.com/pt/' },
        icon: { rel: 'icon', href: '/favicon.ico' }
      }
    }).replace(/</g, '\\u003c')
    const html = [
      '<!DOCTYPE html><html><head>',
      '<link rel=canonical href=https://docs.example.com/ data-qmeta=canonical>',
      '<link rel="alternate" hreflang="en-US" href="https://docs.example.com/" data-qmeta="alternate-en-US">',
      '<link hreflang="pt-BR" rel="alternate" href="https://docs.example.com/pt/" data-qmeta="alternate-pt-BR">',
      '<link rel="stylesheet" href="/assets/app.css" crossorigin>',
      '</head><body><div id=q-app><div class="outer"><div class="inner">hello</div></div></div>',
      `<script id=qmeta-init>window.__Q_META__=${qmeta}</script></body></html>`
    ].join('')

    const notFound = buildNotFoundShell(html)
    expect(notFound).not.toContain('canonical')
    expect(notFound).not.toContain('hreflang')
    expect(notFound).toContain('<link rel="stylesheet" href="/assets/app.css" crossorigin>')
    expect(notFound).toContain('<div id=q-app></div>')
    expect(notFound).not.toContain('hello')
    expect(notFound).toContain('\\u003c/script>')
    expect(notFound).not.toContain('Home </script>')

    // window.__Q_META__.link keeps only non-SEO links (icon), never pruned canonical/hreflang keys
    const match = notFound.match(/window\.__Q_META__=(\{[\s\S]*?\})<\/script>/)
    expect(match).not.toBeNull()
    const parsedMeta = JSON.parse(match[1])
    expect(Object.keys(parsedMeta.link)).toEqual(['icon'])
  })

  it('escapeQMetaScript handles nested objects, escaped quotes, braces in strings, quote-less id=qmeta-init, boundaries, and multiple matches', () => {
    const html = [
      '<html><body>',
      '<script id=qmeta-init-extra>window.__Q_META__={"raw":"<keep>"}</script>',
      '<script id=qmeta-init>window.__Q_META__={"title":"A \\"quoted\\" } </script><script>alert(1)</script>","nested":{"x":"<b>"}}</script>',
      '<script id="qmeta-init">window.__Q_META__ = {"second":"</script>"}</script>',
      '</body></html>'
    ].join('')
    const safe = escapeQMetaScript(html)
    expect(safe).toContain('<script id=qmeta-init-extra>window.__Q_META__={"raw":"<keep>"}</script>')
    expect(safe).toContain('\\u003c/script>')
    expect(safe).toContain('\\u003cb>')
    expect(safe).toContain('"second":"\\u003c/script>"')
    // Only the 3 real closing script tags remain
    expect(safe.match(/<\/script>/g)).toHaveLength(3)
  })

  it('prerenderSsr executes end-to-end: multi-locale single-copy HTML, escapeQMetaScript wiring, 404.html Q_META sync, empty/shortcut skipping, and deduplicated _headers', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = createFixtureProject()

    const ssrDir = join(root, 'dist', 'ssr')
    const clientDir = join(ssrDir, 'client')
    mkdirSync(join(ssrDir, 'server'), { recursive: true })
    mkdirSync(clientDir, { recursive: true })
    // Pre-seed _headers with /*.md X-Robots-Tag: noindex (as createMarkdownBuildPlugin writes)
    writeFileSync(join(clientDir, '_headers'), '/*.md\n  Content-Type: text/markdown; charset=utf-8\n  X-Robots-Tag: noindex\n')
    writeFileSync(join(ssrDir, 'render-template.js'), `export default function renderTemplate (ctx) {
  const url = ctx.req.url
  const lang = url.startsWith('/pt') ? 'pt-BR' : 'en-US'
  const qmeta = JSON.stringify({
    title: 'Evil </script><script>alert(1)</script>',
    link: {
      canonical: { rel: 'canonical', href: 'https://docs.example.com' + url },
      'alternate-pt-BR': { rel: 'alternate', hreflang: 'pt-BR', href: 'https://docs.example.com/pt/' }
    }
  })
  return '<!DOCTYPE html><html lang="' + lang + '"><head>' +
    '<link rel="stylesheet" href="/assets/index.css" crossorigin>' +
    '<link rel="canonical" href="https://docs.example.com' + url + '" data-qmeta="canonical">' +
    '<link hreflang="pt-BR" rel="alternate" href="https://docs.example.com/pt/" data-qmeta="alternate-pt-BR">' +
    '</head><body><div id="q-app"><div>' + ctx._meta.runtimePageContent + '</div></div>' +
    '<script id="qmeta-init">window.__Q_META__=' + qmeta + '</script></body></html>'
}
`)
    writeFileSync(join(ssrDir, 'quasar.manifest.json'), JSON.stringify({}))
    writeFileSync(join(ssrDir, 'server', 'server-entry.js'), `import { createSSRApp, h } from 'vue'
export default async function serverEntry (ctx) {
  return createSSRApp({ render: () => h('main', 'Rendered ' + ctx.req.url) })
}
`)

    const packageRoot = new URL('..', import.meta.url).pathname
    const result = await prerenderSsr({ projectRoot: root, packageRoot })
    // 2 canonical doc pages (queues, untranslated) x 2 locales + 2 homepages = 6
    expect(result).toEqual({ rendered: 6, failed: 0 })

    const spaDir = join(root, 'dist', 'spa')
    expect(existsSync(join(spaDir, 'index.html'))).toBe(true)
    expect(existsSync(join(spaDir, 'pt', 'index.html'))).toBe(true)
    expect(existsSync(join(spaDir, 'guide', 'queues', 'overview', 'index.html'))).toBe(true)
    expect(existsSync(join(spaDir, 'pt', 'guide', 'queues', 'overview', 'index.html'))).toBe(true)
    // Single-copy: zero .html twins, zero bare duplicates, zero shortcut or empty-page HTML
    expect(existsSync(join(spaDir, 'guide', 'queues', 'overview.html'))).toBe(false)
    expect(existsSync(join(spaDir, 'guide', 'queues', 'index.html'))).toBe(false)
    expect(existsSync(join(spaDir, 'guide', 'shortcut', 'overview', 'index.html'))).toBe(false)
    expect(existsSync(join(spaDir, 'guide', 'empty-page', 'overview', 'index.html'))).toBe(false)

    // escapeQMetaScript wiring is active in prerenderSsr output
    const renderedHome = readFileSync(join(spaDir, 'index.html'), 'utf-8')
    expect(renderedHome).toContain('\\u003c/script>')
    expect(renderedHome).not.toContain('Evil </script>')

    // 404.html has empty #q-app, stripped canonical+hreflang, pruned window.__Q_META__.link, and re-escaped '<'
    const notFound = readFileSync(join(spaDir, '404.html'), 'utf-8')
    expect(notFound).toContain('<div id="q-app"></div>')
    expect(notFound).not.toContain('canonical')
    expect(notFound).not.toContain('hreflang')
    expect(notFound).toContain('\\u003c/script>')
    expect(notFound).not.toContain('Evil </script>')

    // _headers has Early Hints crossorigin, /pt + /pt/*, and deduplicated /*.md X-Robots-Tag: noindex
    const headers = readFileSync(join(spaDir, '_headers'), 'utf-8')
    expect(headers).toContain('</assets/index.css>; rel=preload; as=style; crossorigin')
    expect(headers).toContain('/pt\n')
    expect(headers).toContain('/pt/*\n')
    expect(headers.match(/X-Robots-Tag: noindex/g)).toHaveLength(1)
  })

  it('SPA createPrerenderMetaPlugin handles Quasar-minified unquoted meta, escapes HTML + $ patterns, merges boot.meta, strips 404.html, and SSR createMarkdownBuildPlugin deduplicates _redirects', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = createFixtureProject({ strategy: 'prefix_except_default', maliciousTitle: true, withBootMeta: true })
    const distDir = join(root, 'dist', 'spa')
    mkdirSync(distDir, { recursive: true })
    // Simulate Quasar html-minifier-terser output with quote-less attributes + stale canonical/hreflang
    writeFileSync(join(distDir, 'index.html'), [
      '<!DOCTYPE html><html><head>',
      '<title>Default</title>',
      '<meta name=description content=Default>',
      '<meta property=og:title content=Default>',
      '<meta property=og:description content=Default>',
      '<meta property=og:image content=https://old.example/x.png>',
      '<meta name=twitter:title content=Default>',
      '<meta name=twitter:description content=Default>',
      '<meta name=twitter:image content=https://old.example/x.png>',
      '<link rel=canonical href=https://stale.example/>',
      '<link hreflang=pt-BR rel=alternate href=https://stale.example/pt/>',
      '</head><body><div id=q-app></div></body></html>'
    ].join('\n'))

    const prevSsr = process.env.DOCSECTOR_SSR
    delete process.env.DOCSECTOR_SSR
    try {
      const cfg = createQuasarConfig({ projectRoot: root })
      const prerenderPlugin = cfg.build.vitePlugins.find(p => p?.name === 'docsector-prerender-meta')
      const mdBuildPlugin = cfg.build.vitePlugins.find(p => p?.name === 'docsector-markdown-build')

      await prerenderPlugin.closeBundle()
      await mdBuildPlugin.closeBundle()

      // Verify SSR build mode also emits _redirects and deduplicates on repeated closeBundle
      process.env.DOCSECTOR_SSR = '1'
      const ssrClientDir = join(root, 'dist', 'ssr', 'client')
      mkdirSync(ssrClientDir, { recursive: true })
      mdBuildPlugin.configResolved({ build: { ssr: true } })
      await mdBuildPlugin.closeBundle()
      await mdBuildPlugin.closeBundle()

      const ssrRedirects = readFileSync(join(ssrClientDir, '_redirects'), 'utf-8')
      expect(ssrRedirects).toContain('/guide/queues /guide/queues/overview/ 301')
      expect(ssrRedirects.match(/# Docsector canonical 301 redirects/g)).toHaveLength(1)
    } finally {
      if (prevSsr !== undefined) process.env.DOCSECTOR_SSR = prevSsr
      else delete process.env.DOCSECTOR_SSR
    }

    // Localized SPA HTML shells exist (no 404 on /pt/ when 404.html is present)
    expect(existsSync(join(distDir, 'index.html'))).toBe(true)
    expect(existsSync(join(distDir, 'pt', 'index.html'))).toBe(true)
    expect(existsSync(join(distDir, 'guide', 'queues', 'overview', 'index.html'))).toBe(true)
    expect(existsSync(join(distDir, 'pt', 'guide', 'queues', 'overview', 'index.html'))).toBe(true)
    // Single-copy + skips shortcuts and empty pages
    expect(existsSync(join(distDir, 'guide', 'queues', 'overview.html'))).toBe(false)
    expect(existsSync(join(distDir, 'guide', 'queues', 'index.html'))).toBe(false)
    expect(existsSync(join(distDir, 'guide', 'shortcut', 'overview', 'index.html'))).toBe(false)
    expect(existsSync(join(distDir, 'guide', 'empty-page', 'overview', 'index.html'))).toBe(false)

    // 404.html strips canonical and hreflang
    const spaNotFound = readFileSync(join(distDir, '404.html'), 'utf-8')
    expect(spaNotFound).not.toContain('canonical')
    expect(spaNotFound).not.toContain('hreflang')

    // boot.meta merges into SPA homepages
    const enHomeHtml = readFileSync(join(distDir, 'index.html'), 'utf-8')
    const ptHomeHtml = readFileSync(join(distDir, 'pt', 'index.html'), 'utf-8')
    expect(enHomeHtml).toContain('<title>Boot Home EN — Example</title>')
    expect(enHomeHtml).toContain('<meta name="description" content="Boot Desc EN">')
    expect(ptHomeHtml).toContain('<title>Boot Home PT — Example</title>')
    expect(ptHomeHtml).toContain('<meta name="description" content="Boot Desc PT">')

    // Minified quote-less meta tags are replaced, HTML-escaped, and immune to $& / $' expansion
    const enQueueHtml = readFileSync(join(distDir, 'guide', 'queues', 'overview', 'index.html'), 'utf-8')
    expect(enQueueHtml).not.toContain('<script>alert(1)</script>')
    expect(enQueueHtml).not.toContain('content=Default')
    expect(enQueueHtml).toContain('&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; $&#39;')
    expect(enQueueHtml).toContain('<meta name="description" content="Desc &quot; onload=&quot;alert(1) $&amp;">')
    expect(enQueueHtml).toContain('<meta property="og:title" content="Queues &lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; $&#39; — Example">')
    expect(enQueueHtml).toContain('<meta property="og:image" content="https://docs.example.com/logo.png">')
    expect(enQueueHtml).toContain('rel="canonical" href="https://docs.example.com/guide/queues/overview/"')
    expect(enQueueHtml).toContain('hreflang="pt-BR"')
    expect(enQueueHtml.match(/<\/head>/g)).toHaveLength(1)

    // SPA _headers includes X-Robots-Tag: noindex on /*.md and _redirects has 301 rules
    const headers = readFileSync(join(distDir, '_headers'), 'utf-8')
    expect(headers).toContain('/*.md')
    expect(headers).toContain('X-Robots-Tag: noindex')
    expect(existsSync(join(distDir, '_redirects'))).toBe(true)
    expect(readFileSync(join(distDir, '_redirects'), 'utf-8')).toContain('/guide/queues /guide/queues/overview/ 301')
  })

  it('dev createMarkdownEndpointPlugin blocks ?lang= traversal (exact depth), symlinks, malformed // URLs, and resolves translated vs fallback .md', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = createFixtureProject()
    // Create a symlink inside src/pages pointing outside pagesDir to root README.md
    symlinkSync(join(root, 'README.md'), join(root, 'src', 'pages', 'guide', 'leak.overview.en-US.md'))
    symlinkSync(join(root, 'README.md'), join(root, 'public', 'public-leak.md'))

    const cfg = createQuasarConfig({ projectRoot: root })
    const mdEndpoint = cfg.build.vitePlugins.find(p => p?.name === 'docsector-markdown-endpoint')

    let middleware = null
    mdEndpoint.configureServer({
      middlewares: {
        use: (fn) => { middleware = fn }
      }
    })

    const invoke = (url, headers = {}) => new Promise((resolvePromise, rejectPromise) => {
      const resHeaders = {}
      const res = {
        statusCode: 200,
        setHeader: (k, v) => { resHeaders[k.toLowerCase()] = v },
        end: (body = '') => resolvePromise({ status: res.statusCode, headers: resHeaders, body, passedNext: false })
      }
      Promise.resolve(
        middleware({ url, headers }, res, () => resolvePromise({ status: 0, headers: resHeaders, body: '', passedNext: true }))
      ).catch(rejectPromise)
    })

    // Security: exact 4-level traversal `?lang=/../../../../README` reaches <root>/README.md if unguarded
    const trav = await invoke('/guide/queues/overview.md?lang=/../../../../README')
    expect(trav.body).not.toContain('Secret root README')
    expect(trav.body).toContain('# Queues EN')

    // Security: symlink inside src/pages/ pointing outside pagesDir returns 404
    const symPage = await invoke('/guide/leak/overview.md')
    expect(symPage.status).toBe(404)
    expect(symPage.body).not.toContain('Secret root README')

    // Security: symlink inside public/ pointing outside publicDir returns 404 (does not pass to next())
    const symPublic = await invoke('/public-leak.md')
    expect(symPublic.passedNext).toBe(false)
    expect(symPublic.status).toBe(404)

    // Legitimate public/*.md passes through to Vite static server
    const okPublic = await invoke('/public-doc.md')
    expect(okPublic.passedNext).toBe(true)

    // Security: existing page path containing raw backslash or control char is rejected before URL normalization
    const badBackslash = await invoke('/guide\\queues\\overview.md')
    expect(badBackslash.status).toBe(404)
    const badControl = await invoke('/guide/queues/overview\t.md')
    expect(badControl.status).toBe(404)

    // Security: `GET //` does not crash and `GET //guide/queues/overview.md` collapses leading slashes
    const doubleSlash = await invoke('//')
    expect(doubleSlash.passedNext).toBe(true)
    const doubleSlashMd = await invoke('//guide/queues/overview.md')
    expect(doubleSlashMd.status).toBe(200)
    expect(doubleSlashMd.body).toContain('# Queues EN')

    // Explicit translated .pt-BR.md serves pt-BR content over en-US
    const translatedPt = await invoke('/guide/queues/overview.pt-BR.md')
    expect(translatedPt.status).toBe(200)
    expect(translatedPt.body).toContain('# Filas PT')

    // Explicit untranslated .pt-BR.md falls back cleanly to en-US
    const fallbackPt = await invoke('/guide/untranslated/overview.pt-BR.md')
    expect(fallbackPt.status).toBe(200)
    expect(fallbackPt.body).toContain('# Untranslated EN')

    // Negotiated /pt/guide/queues/overview/ returns translated pt-BR markdown
    const ptNeg = await invoke('/pt/guide/queues/overview/', { accept: 'text/markdown' })
    expect(ptNeg.status).toBe(200)
    expect(ptNeg.body).toContain('# Filas PT')
  })
})
