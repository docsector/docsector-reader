import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import {
  buildCanonicalRedirectTable,
  buildRedirectLocation,
  renderStaticRedirects,
  resolveCanonicalHtmlForMarkdown,
  resolveCanonicalRedirect,
  resolveMarkdownCandidatesForPath
} from '../src/canonical-redirects.js'
import { normalizeLocaleRouting } from '../src/i18n/routing.js'
import { renderMiddlewareCode } from '../src/quasar.factory.js'

const tempDirs = []
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

const config = {
  defaultLanguage: 'en-US',
  languages: [
    { value: 'en-US', label: 'English (US)' },
    { value: 'pt-BR', label: 'Português (BR)' }
  ]
}

const pageEntries = [
  {
    book: 'guide',
    pagePath: '/queues',
    versionPrefix: '',
    page: {
      config: { status: 'done', subpages: { showcase: true, vs: true } }
    }
  },
  {
    book: 'sponsors',
    pagePath: '',
    versionPrefix: '',
    page: {
      config: { status: 'done', menu: { hidden: true } }
    }
  },
  {
    book: 'manual',
    pagePath: '/queues-shortcut',
    versionPrefix: '',
    page: {
      config: { status: 'done', link: { to: '/guide/queues/' } }
    }
  },
  {
    book: 'manual',
    pagePath: '/empty-page',
    versionPrefix: '',
    page: {
      config: { status: 'empty' }
    }
  }
]

describe('canonical 301 redirect table & resolver', () => {
  const table = buildCanonicalRedirectTable({ pageEntries, config })

  it('redirects bare page paths, slash-less canonicals, legacy .html twins and /home to canonical trailing-slash URLs', () => {
    expect(resolveCanonicalRedirect('/home', table)).toBe('/')
    expect(resolveCanonicalRedirect('/home/', table)).toBe('/')
    expect(resolveCanonicalRedirect('/index.html', table)).toBe('/')
    expect(resolveCanonicalRedirect('/pt', table)).toBe('/pt/')
    expect(resolveCanonicalRedirect('/pt///', table)).toBe('/pt/')
    expect(resolveCanonicalRedirect('/pt/index.html', table)).toBe('/pt/')
    expect(resolveCanonicalRedirect('/pt/home', table)).toBe('/pt/')
    expect(resolveCanonicalRedirect('/pt/home/', table)).toBe('/pt/')

    expect(resolveCanonicalRedirect('/guide/queues', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/guide/queues/', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/guide/queues.html', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/guide/queues/index.html', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/guide/queues/overview', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/guide/queues/overview.html', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/guide/queues/overview/index.html', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/guide/queues/showcase', table)).toBe('/guide/queues/showcase/')
    expect(resolveCanonicalRedirect('/guide/queues/vs', table)).toBe('/guide/queues/vs/')

    expect(resolveCanonicalRedirect('/pt/guide/queues', table)).toBe('/pt/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/pt/guide/queues/', table)).toBe('/pt/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/pt/guide/queues/overview', table)).toBe('/pt/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/pt/guide/queues/showcase', table)).toBe('/pt/guide/queues/showcase/')

    expect(resolveCanonicalRedirect('/sponsors', table)).toBe('/sponsors/overview/')
    expect(resolveCanonicalRedirect('/sponsors/', table)).toBe('/sponsors/overview/')
    expect(resolveCanonicalRedirect('/pt/sponsors', table)).toBe('/pt/sponsors/overview/')
    expect(resolveCanonicalRedirect('/pt/sponsors/', table)).toBe('/pt/sponsors/overview/')
  })

  it('collapses shortcut link.to targets pointing to bare pages into a single 301 hop and localizes them under /pt/', () => {
    expect(resolveCanonicalRedirect('/manual/queues-shortcut', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/manual/queues-shortcut/', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/manual/queues-shortcut/overview', table)).toBe('/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/pt/manual/queues-shortcut', table)).toBe('/pt/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/pt/manual/queues-shortcut/overview/', table)).toBe('/pt/guide/queues/overview/')
  })

  it('returns null (no redirect) for already-canonical URLs', () => {
    expect(resolveCanonicalRedirect('/', table)).toBeNull()
    expect(resolveCanonicalRedirect('/pt/', table)).toBeNull()
    expect(resolveCanonicalRedirect('/guide/queues/overview/', table)).toBeNull()
    expect(resolveCanonicalRedirect('/guide/queues/showcase/', table)).toBeNull()
    expect(resolveCanonicalRedirect('/guide/queues/vs/', table)).toBeNull()
    expect(resolveCanonicalRedirect('/pt/guide/queues/overview/', table)).toBeNull()
    expect(resolveCanonicalRedirect('/sponsors/overview/', table)).toBeNull()
    expect(resolveCanonicalRedirect('/pt/sponsors/overview/', table)).toBeNull()
  })

  it('returns null for unknown paths and 404 shells so they keep real HTTP 404 status', () => {
    expect(resolveCanonicalRedirect('/does-not-exist', table)).toBeNull()
    expect(resolveCanonicalRedirect('/does-not-exist/', table)).toBeNull()
    expect(resolveCanonicalRedirect('/pt/does-not-exist', table)).toBeNull()
    expect(resolveCanonicalRedirect('/guide/queues/nonexistent', table)).toBeNull()
    expect(resolveCanonicalRedirect('/manual/empty-page', table)).toBeNull()
    expect(resolveCanonicalRedirect('/404.html', table)).toBeNull()
    expect(resolveCanonicalRedirect('/404.md', table)).toBeNull()
  })

  it('supports strategy: prefix by redirecting unprefixed URLs to default locale prefix', () => {
    const prefixedTable = buildCanonicalRedirectTable({
      pageEntries,
      config: { ...config, i18n: { strategy: 'prefix' } }
    })

    expect(resolveCanonicalRedirect('/', prefixedTable)).toBe('/en/')
    expect(resolveCanonicalRedirect('/en', prefixedTable)).toBe('/en/')
    expect(resolveCanonicalRedirect('/en/', prefixedTable)).toBeNull()
    expect(resolveCanonicalRedirect('/guide/queues/overview/', prefixedTable)).toBe('/en/guide/queues/overview/')
    expect(resolveCanonicalRedirect('/en/guide/queues/overview/', prefixedTable)).toBeNull()
  })

  it('renders static _redirects fallback rules for both locales', () => {
    const rules = renderStaticRedirects(table)

    expect(rules).toContain('/home / 301')
    expect(rules).toContain('/pt/home /pt/ 301')
    expect(rules).toContain('/guide/queues /guide/queues/overview/ 301')
    expect(rules).toContain('/guide/queues/ /guide/queues/overview/ 301')
    expect(rules).toContain('/pt/guide/queues /pt/guide/queues/overview/ 301')
    expect(rules).toContain('/pt/guide/queues/ /pt/guide/queues/overview/ 301')
    expect(rules).toContain('/sponsors /sponsors/overview/ 301')
    expect(rules).toContain('/pt/sponsors /pt/sponsors/overview/ 301')
  })
})

describe('markdown canonical links & /pt/ negotiation candidates', () => {
  it('resolves the canonical HTML URL for default and localized .md assets and rejects non-page/unsafe paths', () => {
    const canonicalRoutes = new Set(['/guide/queues/overview'])
    const opts = { siteUrl: 'https://docs.bootgly.com', config, canonicalRoutes }

    expect(resolveCanonicalHtmlForMarkdown('/homepage.md', opts)).toBe('https://docs.bootgly.com/')
    expect(resolveCanonicalHtmlForMarkdown('/homepage.en-US.md', opts)).toBe('https://docs.bootgly.com/')
    expect(resolveCanonicalHtmlForMarkdown('/homepage.pt-BR.md', opts)).toBe('https://docs.bootgly.com/pt/')
    expect(resolveCanonicalHtmlForMarkdown('/guide/queues/overview.md', opts)).toBe('https://docs.bootgly.com/guide/queues/overview/')
    expect(resolveCanonicalHtmlForMarkdown('/guide/queues/overview.en-US.md', opts)).toBe('https://docs.bootgly.com/guide/queues/overview/')
    expect(resolveCanonicalHtmlForMarkdown('/guide/queues/overview.pt-BR.md', opts)).toBe('https://docs.bootgly.com/pt/guide/queues/overview/')
    expect(resolveCanonicalHtmlForMarkdown('//guide//queues/overview.md', opts)).toBe('https://docs.bootgly.com/guide/queues/overview/')
    expect(resolveCanonicalHtmlForMarkdown('/SKILL.md', opts)).toBeNull()
    expect(resolveCanonicalHtmlForMarkdown('/guide/queues/overview.md\r\nEvil: 1', opts)).toBeNull()
    expect(resolveCanonicalHtmlForMarkdown('/guide/<evil>/overview.md', opts)).toBeNull()
    expect(resolveCanonicalHtmlForMarkdown('/404.md', opts)).toBeNull()
  })

  it('merges incoming query strings safely around target ?query and #hash in buildRedirectLocation and blocks protocol-relative/CRLF', () => {
    expect(buildRedirectLocation('/guide/queues/overview/', '?utm=1')).toBe('/guide/queues/overview/?utm=1')
    expect(buildRedirectLocation('/guide/queues/overview/#workers', '?utm=1')).toBe('/guide/queues/overview/?utm=1#workers')
    expect(buildRedirectLocation('/guide/queues/overview/?tab=1#workers', '?utm=1')).toBe('/guide/queues/overview/?tab=1&utm=1#workers')
    expect(buildRedirectLocation('https://example.com/docs', '?utm=1')).toBe('https://example.com/docs')
    expect(buildRedirectLocation('//evil.com', '?a=1')).toBe('/evil.com?a=1')
    expect(buildRedirectLocation('/\\evil.com', '?a=1')).toBe('/evil.com?a=1')
    expect(buildRedirectLocation('/guide/', '?a=1\r\nSet-Cookie: pwn=1')).toBe('/guide/?a=1Set-Cookie: pwn=1')

    const evilTable = buildCanonicalRedirectTable({
      pageEntries: [
        { book: 'manual', pagePath: '/bad', versionPrefix: '', page: { config: { status: 'done', link: { to: '//evil.com/phish' } } } }
      ],
      config
    })
    expect(resolveCanonicalRedirect('/manual/bad', evilTable)).toBe('/evil.com/phish/')
  })

  it('resolves /pt/ and default-locale markdown negotiation candidates with fallback and rejects unconfigured ?lang=', () => {
    expect(resolveMarkdownCandidatesForPath('/', { config })).toEqual(['/homepage.en-US.md', '/homepage.md'])
    expect(resolveMarkdownCandidatesForPath('/pt/', { config })).toEqual(['/homepage.pt-BR.md', '/homepage.md'])
    expect(resolveMarkdownCandidatesForPath('/pt', { config })).toEqual(['/homepage.pt-BR.md', '/homepage.md'])
    expect(resolveMarkdownCandidatesForPath('/guide/queues/overview/', { config }))
      .toEqual(['/guide/queues/overview.md', '/guide/queues/overview.en-US.md'])
    expect(resolveMarkdownCandidatesForPath('/pt/guide/queues/overview/', { config }))
      .toEqual(['/guide/queues/overview.pt-BR.md', '/guide/queues/overview.md'])
    expect(resolveMarkdownCandidatesForPath('/pt/guide/queues/', { config }))
      .toEqual(['/guide/queues/overview.pt-BR.md', '/guide/queues/overview.md'])
    // Malicious ?lang= values must be ignored instead of interpolated into asset paths
    expect(resolveMarkdownCandidatesForPath('/', { queryLang: '/../404', config }))
      .toEqual(['/homepage.en-US.md', '/homepage.md'])
  })
})

describe('generated functions/_middleware.js runtime execution', () => {
  async function loadMiddleware (overrides = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'docsector-mw-'))
    tempDirs.push(dir)
    const entries = [
      ...pageEntries,
      {
        book: 'manual',
        pagePath: '/hash-shortcut',
        versionPrefix: '',
        page: { config: { status: 'done', link: { to: '/guide/queues/overview/?tab=1#workers' } } }
      }
    ]
    const canonicalRedirectTable = buildCanonicalRedirectTable({ pageEntries: entries, config })
    const code = renderMiddlewareCode({
      siteUrl: 'https://docs.bootgly.com',
      defaultLang: 'en-US',
      localeRouting: normalizeLocaleRouting(config),
      canonicalRedirectTable,
      searchLink: '<https://docs.bootgly.com/mcp>; rel="search"',
      ...overrides
    })
    const file = join(dir, '_middleware.mjs')
    writeFileSync(file, code)
    return import(pathToFileURL(file).href)
  }

  function makeContext (url, { headers = {}, assets = {}, nextStatus = 200, nextBody = '<html>ok</html>', nextContentType = 'text/html; charset=utf-8' } = {}) {
    const fetchedPaths = []
    const request = new Request(url, { method: 'GET', headers })
    const env = {
      ASSETS: {
        fetch: async (req) => {
          const path = new URL(req.url).pathname
          fetchedPaths.push(path)
          if (Object.hasOwn(assets, path)) {
            const assetHeaders = { 'Content-Type': 'text/markdown; charset=utf-8' }
            // Simulate Cloudflare Pages _headers rule (`/*.md` -> `X-Robots-Tag: noindex`)
            if (path.endsWith('.md')) {
              assetHeaders['X-Robots-Tag'] = 'noindex'
            }
            return new Response(assets[path], {
              status: 200,
              headers: assetHeaders
            })
          }
          return new Response('Not Found', { status: 404 })
        }
      }
    }
    const next = async () => new Response(nextBody, {
      status: nextStatus,
      headers: { 'Content-Type': nextContentType }
    })
    return { context: { request, env, next }, fetchedPaths }
  }

  it('returns 301 redirects for bare/slash-less/.html/home/shortcuts and merges query+hash cleanly', async () => {
    const { onRequest } = await loadMiddleware()

    const r1 = await onRequest(makeContext('https://docs.bootgly.com/guide/queues?ref=x').context)
    expect(r1.status).toBe(301)
    expect(r1.headers.get('Location')).toBe('/guide/queues/overview/?ref=x')

    const r2 = await onRequest(makeContext('https://docs.bootgly.com/pt/guide/queues/overview.html').context)
    expect(r2.status).toBe(301)
    expect(r2.headers.get('Location')).toBe('/pt/guide/queues/overview/')

    // Shortcut with both ?query and #hash + incoming query parameter
    const r3 = await onRequest(makeContext('https://docs.bootgly.com/manual/hash-shortcut?utm=1').context)
    expect(r3.status).toBe(301)
    expect(r3.headers.get('Location')).toBe('/guide/queues/overview/?tab=1&utm=1#workers')

    // Unknown path keeps real 404 (no redirect)
    const r4 = await onRequest(makeContext('https://docs.bootgly.com/unknown-page', { nextStatus: 404 }).context)
    expect(r4.status).toBe(404)
  })

  it('adds X-Robots-Tag: noindex + canonical Link on explicit .md, falls back for untranslated .pt-BR.md, and omits canonical for non-page static .md', async () => {
    const { onRequest } = await loadMiddleware()

    // Explicit .md page hit
    const r1 = await onRequest(makeContext('https://docs.bootgly.com/guide/queues/overview.md', {
      nextBody: '# Queues',
      nextContentType: 'text/markdown; charset=utf-8'
    }).context)
    expect(r1.status).toBe(200)
    expect(r1.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(r1.headers.get('Link')).toContain('<https://docs.bootgly.com/guide/queues/overview/>; rel="canonical"')

    // Untranslated .pt-BR.md falls back to default .md while preserving pt-BR canonical Link
    const fallbackCtx = makeContext('https://docs.bootgly.com/guide/queues/overview.pt-BR.md', {
      nextStatus: 404,
      assets: { '/guide/queues/overview.md': '# Queues EN fallback' }
    })
    const r2 = await onRequest(fallbackCtx.context)
    expect(r2.status).toBe(200)
    expect(await r2.text()).toBe('# Queues EN fallback')
    expect(r2.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(r2.headers.get('Link')).toContain('<https://docs.bootgly.com/pt/guide/queues/overview/>; rel="canonical"')
    expect(fallbackCtx.fetchedPaths).toEqual(['/guide/queues/overview.md'])

    // Non-page static .md file (/SKILL.md) gets noindex but NO bogus rel="canonical"
    const r3 = await onRequest(makeContext('https://docs.bootgly.com/SKILL.md', {
      nextBody: '# Skill',
      nextContentType: 'text/markdown; charset=utf-8'
    }).context)
    expect(r3.status).toBe(200)
    expect(r3.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(r3.headers.get('Link') || '').not.toContain('rel="canonical"')
  })

  it('negotiates /pt/ markdown without noindex, redirects LLM bots on /home/.html/shortcuts, and blocks ?lang= traversal & prototype lookups', async () => {
    const { onRequest } = await loadMiddleware()

    // Negotiated markdown on HTML URL must NOT carry X-Robots-Tag: noindex
    // even when env.ASSETS.fetch attaches X-Robots-Tag: noindex from static _headers /*.md
    const neg = makeContext('https://docs.bootgly.com/pt/guide/queues/overview/', {
      headers: { Accept: 'text/markdown' },
      assets: { '/guide/queues/overview.pt-BR.md': '# Filas PT' }
    })
    const rNeg = await onRequest(neg.context)
    expect(rNeg.status).toBe(200)
    expect(await rNeg.text()).toBe('# Filas PT')
    expect(rNeg.headers.get('X-Robots-Tag')).toBeNull()
    expect(rNeg.headers.get('Vary')).toContain('Accept')

    // LLM bot agentFallback on canonical HTML URL must also NOT leak X-Robots-Tag: noindex
    const llmNeg = makeContext('https://docs.bootgly.com/guide/queues/overview/', {
      headers: { 'User-Agent': 'OAI-SearchBot/1.0' },
      assets: { '/guide/queues/overview.en-US.md': '# Queues EN' }
    })
    const rLlmNeg = await onRequest(llmNeg.context)
    expect(rLlmNeg.status).toBe(200)
    expect(rLlmNeg.headers.get('X-Robots-Tag')).toBeNull()

    // LLM bot on /home, .html twin, and shortcut page gets 301 (NOT 404)
    for (const path of ['/home', '/guide/queues/overview.html', '/manual/queues-shortcut/']) {
      const botRes = await onRequest(makeContext(`https://docs.bootgly.com${path}`, {
        headers: { 'User-Agent': 'ClaudeBot/1.0' },
        nextStatus: 404
      }).context)
      expect(botRes.status, path).toBe(301)
    }

    // Security: ?lang=/../404 must ignore unconfigured ?lang= and NOT read /404.md
    const trav = makeContext('https://docs.bootgly.com/?lang=/../404', {
      headers: { Accept: 'text/markdown' },
      assets: {
        '/404.md': '# Should not leak',
        '/homepage.md': '# Home'
      }
    })
    const rTrav = await onRequest(trav.context)
    expect(rTrav.status).toBe(200)
    expect(await rTrav.text()).toBe('# Home')
    expect(trav.fetchedPaths).toEqual(['/homepage.en-US.md', '/homepage.md'])

    // Security: ?lang=constructor must NOT hit Object.prototype on PREFIX_BY_LOCALE
    const protoLang = makeContext('https://docs.bootgly.com/?lang=constructor', {
      headers: { Accept: 'text/markdown' },
      assets: { '/homepage.md': '# Home' }
    })
    const rProtoLang = await onRequest(protoLang.context)
    expect(rProtoLang.status).toBe(200)
    expect(protoLang.fetchedPaths).toEqual(['/homepage.en-US.md', '/homepage.md'])

    // Security: /constructor/overview/ must NOT match Object.prototype.constructor on LOCALE_BY_PREFIX
    const proto = makeContext('https://docs.bootgly.com/constructor/overview/', {
      headers: { Accept: 'text/markdown' },
      nextStatus: 404
    })
    const rProto = await onRequest(proto.context)
    expect(rProto.status).toBe(404)
    expect(proto.fetchedPaths).toEqual(['/constructor/overview.md', '/constructor/overview.en-US.md'])
  })

  it('preserves 304 Not Modified on untranslated .md fallback and strips conditional headers on negotiated markdown subrequests', async () => {
    const { onRequest } = await loadMiddleware()

    // 1. Conditional GET on untranslated .pt-BR.md gets 304 with non-null ReadableStream body from ASSETS.fetch
    const req304 = new Request('https://docs.bootgly.com/guide/queues/overview.pt-BR.md', {
      method: 'GET',
      headers: { 'If-None-Match': '"abc"' }
    })
    const res304 = await onRequest({
      request: req304,
      env: {
        ASSETS: {
          fetch: async () => ({
            ok: false,
            status: 304,
            statusText: 'Not Modified',
            headers: new Headers({ ETag: '"abc"' }),
            body: new ReadableStream()
          })
        }
      },
      next: async () => new Response('Not Found', { status: 404 })
    })
    expect(res304.status).toBe(304)
    expect(res304.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(res304.headers.get('Link')).toContain('<https://docs.bootgly.com/pt/guide/queues/overview/>; rel="canonical"')

    // 1b. HTML 304 response with non-null body through withSearchLink does not throw
    const resHtml304 = await onRequest({
      request: new Request('https://docs.bootgly.com/guide/queues/overview/', { method: 'GET' }),
      env: { ASSETS: { fetch: async () => new Response('Not Found', { status: 404 }) } },
      next: async () => ({
        ok: false,
        status: 304,
        statusText: 'Not Modified',
        headers: new Headers({ 'Content-Type': 'text/html; charset=utf-8' }),
        body: new ReadableStream()
      })
    })
    expect(resHtml304.status).toBe(304)
    expect(resHtml304.headers.get('Link')).toContain('rel="search"')

    // 1c. Generated middleware buildRedirectLocation hardens protocol-relative/backslash targets
    const { onRequest: onEvilReq } = await loadMiddleware({
      canonicalRedirectTable: {
        strategy: 'prefix_except_default',
        defaultPrefix: '',
        prefixes: ['pt'],
        canonicalRoutes: ['/guide/queues/overview'],
        redirectMap: { '/bad1': '//evil.com', '/bad2': '/\\evil.com' }
      }
    })
    const evilRes1 = await onEvilReq(makeContext('https://docs.bootgly.com/bad1?x=1').context)
    const evilRes2 = await onEvilReq(makeContext('https://docs.bootgly.com/bad2?x=1').context)
    expect(evilRes1.status).toBe(301)
    expect(evilRes1.headers.get('Location')).toBe('/evil.com?x=1')
    expect(evilRes2.status).toBe(301)
    expect(evilRes2.headers.get('Location')).toBe('/evil.com?x=1')

    // 2. Conditional GET with Accept: text/markdown strips If-None-Match/If-Modified-Since on internal fetch
    let seenConditional = false
    const reqNeg = new Request('https://docs.bootgly.com/guide/queues/overview/', {
      method: 'GET',
      headers: {
        Accept: 'text/markdown',
        'If-None-Match': '"abc"',
        'If-Modified-Since': 'Wed, 21 Oct 2025 07:28:00 GMT'
      }
    })
    const resNeg = await onRequest({
      request: reqNeg,
      env: {
        ASSETS: {
          fetch: async (subReq) => {
            if (subReq.headers.has('if-none-match') || subReq.headers.has('if-modified-since')) {
              seenConditional = true
              return new Response(null, { status: 304 })
            }
            return new Response('# Queues', { status: 200, headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
          }
        }
      },
      next: async () => new Response('Not Found', { status: 404 })
    })
    expect(seenConditional).toBe(false)
    expect(resNeg.status).toBe(200)
    expect(await resNeg.text()).toBe('# Queues')
  })

  it('redirects canonical paths even when MARKDOWN_ENABLED is false', async () => {
    const { onRequest } = await loadMiddleware({ markdownNegotiationEnabled: false })
    const res = await onRequest(makeContext('https://docs.bootgly.com/guide/queues').context)
    expect(res.status).toBe(301)
    expect(res.headers.get('Location')).toBe('/guide/queues/overview/')
  })
})
