import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { appendSitemapsToRobots, createSitemap } from '../src/sitemap.js'
import { collectGitDates, collectStandardSitemapEntries } from '../src/quasar.factory.js'

const tempDirs = []
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('sitemap generation', () => {
  it('creates a root-relative sitemap when siteUrl is omitted', () => {
    const sitemap = createSitemap({
      generatedAt: '2026-05-30T00:00:00.000Z',
      entries: [
        { path: '/', priority: '1.0' },
        { path: '/manual/basic/ai-assistant/overview' }
      ]
    })

    // The root stays `/`; page routes get the trailing slash the router and
    // prerender treat as canonical, so the URL does not redirect.
    expect(sitemap).toContain('<loc>/</loc>')
    expect(sitemap).toContain('<loc>/manual/basic/ai-assistant/overview/</loc>')
    expect(sitemap).not.toContain('<loc>/manual/basic/ai-assistant/overview</loc>')
    expect(sitemap).toContain('<lastmod>2026-05-30</lastmod>')
  })

  it('creates an absolute sitemap when siteUrl is configured', () => {
    const sitemap = createSitemap({
      siteUrl: 'https://docs.example.com/',
      generatedAt: '2026-05-30T00:00:00.000Z',
      entries: [
        { path: '/manual/basic/ai-assistant/overview' }
      ]
    })

    expect(sitemap).toContain('<loc>https://docs.example.com/manual/basic/ai-assistant/overview/</loc>')
  })

  it('leaves an already-slashed route untouched and never doubles the slash', () => {
    const sitemap = createSitemap({
      entries: [{ path: '/guide/getting-started/overview/' }]
    })

    expect(sitemap).toContain('<loc>/guide/getting-started/overview/</loc>')
    expect(sitemap).not.toContain('<loc>/guide/getting-started/overview//</loc>')
  })

  it('does not add a trailing slash to file-like paths', () => {
    const sitemap = createSitemap({
      entries: [{ path: '/llms.txt' }]
    })

    expect(sitemap).toContain('<loc>/llms.txt</loc>')
    expect(sitemap).not.toContain('<loc>/llms.txt/</loc>')
  })

  it('emits xhtml:link hreflang alternates and preserves per-file lastmod dates', () => {
    const sitemap = createSitemap({
      siteUrl: 'https://docs.bootgly.com',
      generatedAt: '2026-12-20T00:00:00.000Z',
      entries: [
        {
          path: '/guide/queues/overview/',
          lastmod: '2026-04-12',
          alternates: [
            { hreflang: 'en-US', href: 'https://docs.bootgly.com/guide/queues/overview/' },
            { hreflang: 'pt-BR', href: 'https://docs.bootgly.com/pt/guide/queues/overview/' },
            { hreflang: 'x-default', href: 'https://docs.bootgly.com/guide/queues/overview/' }
          ]
        }
      ]
    })

    expect(sitemap).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"')
    expect(sitemap).toContain('<lastmod>2026-04-12</lastmod>')
    expect(sitemap).not.toContain('<lastmod>2026-12-20</lastmod>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="en-US" href="https://docs.bootgly.com/guide/queues/overview/"/>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="pt-BR" href="https://docs.bootgly.com/pt/guide/queues/overview/"/>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://docs.bootgly.com/guide/queues/overview/"/>')
  })

  it('collects multilingual canonical sitemap entries with per-locale git lastmod and skips shortcuts', () => {
    const root = mkdtempSync(join(tmpdir(), 'docsector-sitemap-'))
    tempDirs.push(root)
    const pagesDir = join(root, 'src', 'pages')
    mkdirSync(join(pagesDir, 'guide'), { recursive: true })
    writeFileSync(join(pagesDir, 'guide', 'queues.overview.en-US.md'), '# Queues')
    writeFileSync(join(pagesDir, 'guide', 'queues.overview.pt-BR.md'), '# Filas')

    const entries = collectStandardSitemapEntries({
      pagesDir,
      defaultLang: 'en-US',
      siteUrl: 'https://docs.bootgly.com',
      config: {
        defaultLanguage: 'en-US',
        languages: [{ value: 'en-US' }, { value: 'pt-BR' }]
      },
      gitDates: {
        'Homepage.en-US.md': '2026-06-01T10:00:00Z',
        'Homepage.pt-BR.md': '2026-06-02T10:00:00Z',
        'guide/queues.overview.en-US.md': '2026-04-10T10:00:00Z',
        'guide/queues.overview.pt-BR.md': '2026-05-15T10:00:00Z'
      },
      pageEntries: [
        {
          book: 'guide',
          pagePath: '/queues',
          versionPrefix: '',
          sourceRoot: '',
          page: { config: { status: 'done' } }
        },
        {
          book: 'manual',
          pagePath: '/shortcut',
          versionPrefix: '',
          sourceRoot: '',
          page: { config: { status: 'done', link: { to: '/guide/queues/overview/' } } }
        }
      ]
    })

    expect(entries.map(e => [e.path, e.lastmod])).toEqual([
      ['/', '2026-06-01'],
      ['/pt/', '2026-06-02'],
      ['/guide/queues/overview/', '2026-04-10'],
      ['/pt/guide/queues/overview/', '2026-05-15']
    ])
    expect(entries[2].alternates).toEqual([
      { hreflang: 'en-US', locale: 'en-US', href: 'https://docs.bootgly.com/guide/queues/overview/' },
      { hreflang: 'pt-BR', locale: 'pt-BR', href: 'https://docs.bootgly.com/pt/guide/queues/overview/' },
      { hreflang: 'x-default', locale: 'en-US', href: 'https://docs.bootgly.com/guide/queues/overview/' }
    ])
  })

  it('handles strategy: prefix, no_prefix, standalone pages, showcase/vs subpages, and missing-translation date fallback', () => {
    const root = mkdtempSync(join(tmpdir(), 'docsector-sitemap-modes-'))
    tempDirs.push(root)
    const pagesDir = join(root, 'src', 'pages')
    mkdirSync(join(pagesDir, 'guide'), { recursive: true })
    writeFileSync(join(pagesDir, 'guide', 'queues.overview.en-US.md'), '# Queues')
    writeFileSync(join(pagesDir, 'guide', 'queues.showcase.en-US.md'), '# Showcase')
    writeFileSync(join(pagesDir, 'guide', 'queues.vs.en-US.md'), '# Vs')
    writeFileSync(join(pagesDir, 'sponsors.overview.en-US.md'), '# Sponsors')

    const pageEntries = [
      {
        book: 'guide',
        pagePath: '/queues',
        versionPrefix: '',
        sourceRoot: '',
        page: { config: { status: 'done', subpages: { showcase: true, vs: true } } }
      },
      {
        book: 'sponsors',
        pagePath: '',
        versionPrefix: '',
        sourceRoot: '',
        page: { config: { status: 'done', menu: { hidden: true } } }
      }
    ]
    const gitDates = {
      'Homepage.en-US.md': '2026-06-01T10:00:00Z',
      'guide/queues.overview.en-US.md': '2026-04-10T10:00:00Z',
      'guide/queues.showcase.en-US.md': '2026-04-11T10:00:00Z',
      'guide/queues.vs.en-US.md': '2026-04-12T10:00:00Z',
      'sponsors.overview.en-US.md': '2026-05-01T10:00:00Z'
    }

    // 1. strategy: 'prefix' emits /en/... and /pt/... with fallback dates for untranslated pt-BR files
    const prefixed = collectStandardSitemapEntries({
      pagesDir,
      defaultLang: 'en-US',
      siteUrl: 'https://docs.bootgly.com',
      config: {
        defaultLanguage: 'en-US',
        i18n: { strategy: 'prefix' },
        languages: [{ value: 'en-US', code: 'en' }, { value: 'pt-BR', code: 'pt' }]
      },
      gitDates,
      pageEntries
    })
    expect(prefixed.map(e => [e.path, e.lastmod])).toEqual([
      ['/en/', '2026-06-01'],
      ['/pt/', '2026-06-01'],
      ['/en/guide/queues/overview/', '2026-04-10'],
      ['/pt/guide/queues/overview/', '2026-04-10'],
      ['/en/guide/queues/showcase/', '2026-04-11'],
      ['/pt/guide/queues/showcase/', '2026-04-11'],
      ['/en/guide/queues/vs/', '2026-04-12'],
      ['/pt/guide/queues/vs/', '2026-04-12'],
      ['/en/sponsors/overview/', '2026-05-01'],
      ['/pt/sponsors/overview/', '2026-05-01']
    ])

    // 2. strategy: 'no_prefix' emits single unprefixed URLs without hreflang alternates
    const single = collectStandardSitemapEntries({
      pagesDir,
      defaultLang: 'en-US',
      siteUrl: 'https://docs.bootgly.com',
      config: {
        defaultLanguage: 'en-US',
        i18n: { strategy: 'no_prefix' },
        languages: [{ value: 'en-US' }, { value: 'pt-BR' }]
      },
      gitDates,
      pageEntries
    })
    expect(single.map(e => e.path)).toEqual([
      '/',
      '/guide/queues/overview/',
      '/guide/queues/showcase/',
      '/guide/queues/vs/',
      '/sponsors/overview/'
    ])
    expect(single.every(e => !e.alternates || e.alternates.length === 0)).toBe(true)
  })
})

describe('collectGitDates', () => {
  it('extracts per-file ISO dates via execFileSync (immune to shell metacharacters), caches results, and honors forceRefresh', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'docsector-git-dates-'))
    tempDirs.push(repo)
    const pagesDir = join(repo, 'src', 'pages', 'guide')
    mkdirSync(pagesDir, { recursive: true })

    const marker = join(repo, 'pwned')
    const safeFile = join(pagesDir, 'queues.overview.en-US.md')
    const metaFile = join(pagesDir, '$(touch pwned).overview.en-US.md')
    writeFileSync(safeFile, '# Queues\n')
    writeFileSync(metaFile, '# Meta\n')

    const git = (args, env = {}) => execFileSync('git', args, {
      cwd: repo,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
        ...env
      },
      stdio: 'pipe'
    })

    git(['init'])
    git(['add', '.'])
    git(['commit', '-m', 'init'], { GIT_COMMITTER_DATE: '2026-04-10T12:00:00+00:00', GIT_AUTHOR_DATE: '2026-04-10T12:00:00+00:00' })

    const first = await collectGitDates(repo)
    expect(existsSync(marker)).toBe(false)
    expect(new Date(first['guide/queues.overview.en-US.md']).toISOString()).toBe('2026-04-10T12:00:00.000Z')
    expect(new Date(first['guide/$(touch pwned).overview.en-US.md']).toISOString()).toBe('2026-04-10T12:00:00.000Z')

    // Update file and commit later date: cached call still returns first snapshot
    writeFileSync(safeFile, '# Queues v2\n')
    git(['add', '.'])
    git(['commit', '-m', 'update'], { GIT_COMMITTER_DATE: '2026-05-20T15:30:00+00:00', GIT_AUTHOR_DATE: '2026-05-20T15:30:00+00:00' })

    const cached = await collectGitDates(repo)
    expect(new Date(cached['guide/queues.overview.en-US.md']).toISOString()).toBe('2026-04-10T12:00:00.000Z')

    // forceRefresh re-walks git history
    const refreshed = await collectGitDates(repo, { forceRefresh: true })
    expect(new Date(refreshed['guide/queues.overview.en-US.md']).toISOString()).toBe('2026-05-20T15:30:00.000Z')

    // Missing src/pages returns empty object gracefully
    const emptyDir = mkdtempSync(join(tmpdir(), 'docsector-no-pages-'))
    tempDirs.push(emptyDir)
    expect(await collectGitDates(emptyDir)).toEqual({})
  })
})

describe('robots sitemap discovery', () => {
  it('moves sitemap discovery to the end without duplicating equivalent entries', () => {
    const robots = appendSitemapsToRobots('User-agent: *\nAllow: /\nSitemap: /sitemap.xml\n', {
      siteUrl: 'https://docs.example.com',
      sitemaps: ['/sitemap.xml', '/ai-search-sitemap.xml']
    })

    expect(robots.match(/Sitemap:/g)).toHaveLength(2)
    expect(robots).toBe('User-agent: *\nAllow: /\n\nSitemap: https://docs.example.com/sitemap.xml\nSitemap: https://docs.example.com/ai-search-sitemap.xml\n')
  })

  it('appends sitemap discovery at the end of existing bot blocks', () => {
    const robots = appendSitemapsToRobots('User-agent: *\nAllow: /\n\nUser-agent: Cloudflare-AI-Search\nAllow: /\n', {
      siteUrl: 'https://docs.example.com',
      sitemaps: ['/sitemap.xml']
    })

    expect(robots).toBe('User-agent: *\nAllow: /\n\nUser-agent: Cloudflare-AI-Search\nAllow: /\n\nSitemap: https://docs.example.com/sitemap.xml\n')
  })

  it('preserves explicitly configured extra sitemaps while moving them to the end', () => {
    const robots = appendSitemapsToRobots('User-agent: *\nAllow: /\nSitemap: /ai-search-sitemap.xml\n\nUser-agent: Cloudflare-AI-Search\nAllow: /\n', {
      siteUrl: 'https://docs.example.com',
      sitemaps: ['/sitemap.xml']
    })

    expect(robots).toBe('User-agent: *\nAllow: /\n\nUser-agent: Cloudflare-AI-Search\nAllow: /\n\nSitemap: https://docs.example.com/sitemap.xml\nSitemap: https://docs.example.com/ai-search-sitemap.xml\n')
  })
})