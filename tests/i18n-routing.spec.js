import { readFileSync } from 'node:fs'
import { babelParse, parse as parseSfc, walk } from 'vue/compiler-sfc'
import { describe, expect, it, vi } from 'vitest'

import {
  buildHreflangAlternates,
  extractLocaleFromMarkdownFilename,
  localizeDocHref,
  localizePath,
  normalizeLocaleRouting,
  resolveLocaleFromPath,
  stripLocalePrefix,
  switchLocalePath
} from '../src/i18n/routing.js'
import { tokenizePageSectionSource } from '../src/components/page-section-tokens.js'
import { compilePageTokens } from '../src/components/page-tokens-compile.js'
import { parseCompiledPageTokens, relocalizeCompiledTokens } from '../src/components/page-tokens-support.js'
import { createQuasarConfig } from '../src/quasar.factory.js'
import appStore from '../src/store/App.js'

const bilingualConfig = {
  siteUrl: 'https://docs.bootgly.com',
  defaultLanguage: 'en-US',
  languages: [
    { value: 'en-US', label: 'English (US)' },
    { value: 'pt-BR', label: 'Português (BR)' }
  ]
}

describe('i18n URL routing normalization', () => {
  it('defaults to prefix_except_default for multi-locale configs and derives short codes', () => {
    const routing = normalizeLocaleRouting(bilingualConfig)

    expect(routing.strategy).toBe('prefix_except_default')
    expect(routing.defaultLocale).toBe('en-US')
    expect(routing.prefixes).toEqual(['pt'])
    expect(routing.byLocale.get('en-US')).toMatchObject({
      value: 'en-US',
      code: 'en',
      prefix: '',
      segment: '',
      isDefault: true,
      dir: 'ltr',
      hreflang: 'en-US',
      ogLocale: 'en_US'
    })
    expect(routing.byLocale.get('pt-BR')).toMatchObject({
      value: 'pt-BR',
      code: 'pt',
      prefix: '/pt',
      segment: 'pt',
      isDefault: false,
      dir: 'ltr',
      hreflang: 'pt-BR',
      ogLocale: 'pt_BR'
    })
  })

  it('defaults to no_prefix for single-locale configs', () => {
    const routing = normalizeLocaleRouting({
      defaultLanguage: 'en-US',
      languages: [{ value: 'en-US', label: 'English' }]
    })

    expect(routing.strategy).toBe('no_prefix')
    expect(routing.prefixes).toEqual([])
    expect(routing.byLocale.get('en-US').prefix).toBe('')
  })

  it('disambiguates colliding primary subtags automatically unless explicit codes are given', () => {
    const auto = normalizeLocaleRouting({
      defaultLanguage: 'en-US',
      languages: [{ value: 'en-US' }, { value: 'pt-BR' }, { value: 'pt-PT' }]
    })

    expect(auto.prefixes).toEqual(['pt-br', 'pt-pt'])
    expect(auto.byLocale.get('pt-BR').prefix).toBe('/pt-br')
    expect(auto.byLocale.get('pt-PT').prefix).toBe('/pt-pt')

    const explicit = normalizeLocaleRouting({
      defaultLanguage: 'en-US',
      languages: [
        { value: 'en-US', code: 'en' },
        { value: 'pt-BR', code: 'pt' },
        { value: 'pt-PT', prefix: '/pt-eu/' }
      ]
    })

    expect(explicit.prefixes).toEqual(['pt', 'pt-eu'])
    expect(explicit.byLocale.get('pt-BR').prefix).toBe('/pt')
    expect(explicit.byLocale.get('pt-PT').prefix).toBe('/pt-eu')
  })

  it('supports prefix and no_prefix strategies and detects RTL direction', () => {
    const prefixed = normalizeLocaleRouting({
      defaultLanguage: 'en-US',
      i18n: { strategy: 'prefix' },
      languages: [{ value: 'en-US' }, { value: 'ar-SA' }]
    })

    expect(prefixed.strategy).toBe('prefix')
    expect(prefixed.prefixes).toEqual(['en', 'ar'])
    expect(prefixed.byLocale.get('en-US').prefix).toBe('/en')
    expect(prefixed.byLocale.get('ar-SA')).toMatchObject({ prefix: '/ar', dir: 'rtl', ogLocale: 'ar_SA' })

    const noPrefix = normalizeLocaleRouting({
      ...bilingualConfig,
      i18n: { strategy: 'no_prefix' }
    })

    expect(noPrefix.strategy).toBe('no_prefix')
    expect(noPrefix.prefixes).toEqual([])
  })
})

describe('resolveLocaleFromPath, stripLocalePrefix, localizePath & switchLocalePath', () => {
  const routing = normalizeLocaleRouting(bilingualConfig)

  it('resolves locale strictly by whole prefix segment', () => {
    expect(resolveLocaleFromPath('/', routing)).toBe('en-US')
    expect(resolveLocaleFromPath('/guide/queues/overview/', routing)).toBe('en-US')
    expect(resolveLocaleFromPath('/pt', routing)).toBe('pt-BR')
    expect(resolveLocaleFromPath('/pt/', routing)).toBe('pt-BR')
    expect(resolveLocaleFromPath('/pt/guide/queues/overview/', routing)).toBe('pt-BR')
    expect(resolveLocaleFromPath('/PT/guide/queues/overview/?q=1#top', routing)).toBe('pt-BR')
    expect(resolveLocaleFromPath('https://docs.bootgly.com/pt/guide/queues/overview/', routing)).toBe('pt-BR')
    expect(resolveLocaleFromPath('/pt-something/overview/', routing)).toBe('en-US')
  })

  it('strips locale prefixes while preserving query and hash', () => {
    expect(stripLocalePrefix('/pt', routing)).toBe('/')
    expect(stripLocalePrefix('/pt/', routing)).toBe('/')
    expect(stripLocalePrefix('/pt/guide/queues/overview/?a=1#sec', routing)).toBe('/guide/queues/overview/?a=1#sec')
    expect(stripLocalePrefix('/guide/queues/overview/#sec', routing)).toBe('/guide/queues/overview/#sec')
    expect(stripLocalePrefix('/pt-br/guide/', routing)).toBe('/pt-br/guide/')
  })

  it('localizes and switches paths idempotently', () => {
    expect(localizePath('/', 'en-US', routing)).toBe('/')
    expect(localizePath('/', 'pt-BR', routing)).toBe('/pt/')
    expect(localizePath('/pt/', 'pt-BR', routing)).toBe('/pt/')
    expect(localizePath('/pt/', 'en-US', routing)).toBe('/')
    expect(localizePath('/guide/queues/overview/?a=1#h', 'pt-BR', routing)).toBe('/pt/guide/queues/overview/?a=1#h')
    expect(localizePath('/pt/guide/queues/overview/#h', 'pt-BR', routing)).toBe('/pt/guide/queues/overview/#h')
    expect(localizePath('/pt/guide/queues/overview/#h', 'en-US', routing)).toBe('/guide/queues/overview/#h')

    expect(switchLocalePath('/home', 'pt-BR', routing)).toBe('/pt/')
    expect(switchLocalePath('/pt/home/', 'en-US', routing)).toBe('/')
    expect(switchLocalePath('/guide/queues/overview/#intro', 'pt-BR', routing)).toBe('/pt/guide/queues/overview/#intro')
    expect(switchLocalePath('/pt/guide/queues/overview/#intro', 'en-US', routing)).toBe('/guide/queues/overview/#intro')
  })
})

describe('localizeDocHref', () => {
  const routing = normalizeLocaleRouting(bilingualConfig)

  it('prefixes internal doc paths for secondary locales and keeps default locale untouched', () => {
    expect(localizeDocHref('/', 'pt-BR', routing)).toBe('/pt/')
    expect(localizeDocHref('/guide/queues/overview/', 'pt-BR', routing)).toBe('/pt/guide/queues/overview/')
    expect(localizeDocHref('/guide/queues/overview/#workers', 'pt-BR', routing)).toBe('/pt/guide/queues/overview/#workers')
    expect(localizeDocHref('/sponsors/overview/', 'pt-BR', routing)).toBe('/pt/sponsors/overview/')

    expect(localizeDocHref('/', 'en-US', routing)).toBe('/')
    expect(localizeDocHref('/guide/queues/overview/', 'en-US', routing)).toBe('/guide/queues/overview/')
  })

  it('preserves external URLs, anchors, already-prefixed paths, assets and non-doc endpoints', () => {
    const untouched = [
      '/pt/guide/queues/overview/',
      '/pt/',
      '#installation',
      '?tab=1',
      './relative/path',
      'https://bootgly.com/pt/',
      'http://example.com',
      '//cdn.example.com/app.js',
      'mailto:hi@bootgly.com',
      '/images/logo.png',
      '/assets/app.js',
      '/wasm/demo.wasm',
      '/guide/queues/overview.md',
      '/guide/queues/overview.pt-BR.md',
      '/mcp',
      '/llms.txt',
      '/llms-full.txt',
      '/robots.txt',
      '/sitemap.xml',
      '/.well-known/agent-skills/index.json'
    ]

    for (const href of untouched) {
      expect(localizeDocHref(href, 'pt-BR', routing), href).toBe(href)
    }
  })
})

describe('buildHreflangAlternates & extractLocaleFromMarkdownFilename', () => {
  const routing = normalizeLocaleRouting(bilingualConfig)

  it('builds reciprocal hreflang links and x-default for home and doc routes', () => {
    expect(buildHreflangAlternates({
      siteUrl: 'https://docs.bootgly.com/',
      canonicalPath: '/',
      routing
    })).toEqual([
      { hreflang: 'en-US', locale: 'en-US', href: 'https://docs.bootgly.com/' },
      { hreflang: 'pt-BR', locale: 'pt-BR', href: 'https://docs.bootgly.com/pt/' },
      { hreflang: 'x-default', locale: 'en-US', href: 'https://docs.bootgly.com/' }
    ])

    expect(buildHreflangAlternates({
      siteUrl: 'https://docs.bootgly.com',
      canonicalPath: '/pt/guide/queues/overview',
      routing
    })).toEqual([
      { hreflang: 'en-US', locale: 'en-US', href: 'https://docs.bootgly.com/guide/queues/overview/' },
      { hreflang: 'pt-BR', locale: 'pt-BR', href: 'https://docs.bootgly.com/pt/guide/queues/overview/' },
      { hreflang: 'x-default', locale: 'en-US', href: 'https://docs.bootgly.com/guide/queues/overview/' }
    ])
  })

  it('omits hreflang when siteUrl is empty, strategy is no_prefix, or only one locale exists', () => {
    expect(buildHreflangAlternates({ siteUrl: '', canonicalPath: '/', routing })).toEqual([])
    expect(buildHreflangAlternates({
      siteUrl: 'https://docs.bootgly.com',
      canonicalPath: '/',
      routing: normalizeLocaleRouting({ ...bilingualConfig, i18n: { strategy: 'no_prefix' } })
    })).toEqual([])
    expect(buildHreflangAlternates({
      siteUrl: 'https://docs.bootgly.com',
      canonicalPath: '/',
      routing,
      availableLocales: ['en-US']
    })).toEqual([])
  })

  it('extracts locale tags from markdown filenames', () => {
    expect(extractLocaleFromMarkdownFilename('/repo/src/pages/guide/queues.overview.pt-BR.md', routing)).toBe('pt-BR')
    expect(extractLocaleFromMarkdownFilename('/repo/src/pages/Homepage.en-US.md', routing)).toBe('en-US')
    expect(extractLocaleFromMarkdownFilename('/repo/src/pages/guide/queues.overview.fr-FR.md', routing)).toBeNull()
  })
})

describe('Markdown link localization at tokenization & compile time', () => {
  const routing = normalizeLocaleRouting(bilingualConfig)

  const sampleMarkdown = `---
faq:
  - q: Where are queues?
    a: Read [Queues](/guide/queues/overview/#jobs) or [Markdown](/guide/queues/overview.md).
---

See [Getting Started](/guide/getting-started/overview/) and [External](https://bootgly.com/) and [Logo](/images/logo.png).

> [!TIP]
> Check <a href="/manual/WPI/HTTP/overview/">HTTP</a> and [Home](/).

<div class="callout"><a href="/sponsors/overview/">Sponsor</a></div>

<d-block-quick-links title="Next">
  <d-block-quick-link title="Queues" description="Async jobs" to="/guide/queues/overview/" />
  <d-block-quick-link title="GitHub" description="Source" href="https://github.com/bootgly/bootgly" />
</d-block-quick-links>

<d-block-cards title="Explore">
  <d-block-card title="Testing" description="Test suite" to="/testing/overview/" />
</d-block-cards>
`

  it('rewrites internal doc links for pt-BR across markdown, HTML, alerts, blocks and FAQ while keeping assets/external untouched', async () => {
    const ptTokens = tokenizePageSectionSource(sampleMarkdown, {
      stripFrontmatter: true,
      locale: 'pt-BR',
      localeRouting: routing
    })

    const serialized = JSON.stringify(ptTokens)
    expect(serialized).toContain('href=\\"/pt/guide/getting-started/overview/\\"')
    expect(serialized).toContain('href=\\"https://bootgly.com/\\"')
    expect(serialized).toContain('href=\\"/images/logo.png\\"')
    expect(serialized).toContain('href=\\"/pt/manual/WPI/HTTP/overview/\\"')
    expect(serialized).toContain('href=\\"/pt/\\"')
    expect(serialized).toContain('href=\\"/pt/sponsors/overview/\\"')
    expect(serialized).toContain('href=\\"/pt/guide/queues/overview/#jobs\\"')
    expect(serialized).toContain('href=\\"/guide/queues/overview.md\\"')

    const quickLinks = ptTokens.find(token => token.tag === 'quick-links')
    expect(quickLinks.items[0].to).toBe('/pt/guide/queues/overview/')
    expect(quickLinks.items[1].href).toBe('https://github.com/bootgly/bootgly')

    const cards = ptTokens.find(token => token.tag === 'cards')
    expect(cards.items[0].to).toBe('/pt/testing/overview/')

    // Compiled module matches live tokenization and carries locale metadata
    const compiled = await compilePageTokens(sampleMarkdown, { locale: 'pt-BR', localeRouting: routing })
    expect(compiled.locale).toBe('pt-BR')
    expect(compiled.tokens).toContain('/pt/guide/getting-started/overview/')
    expect(compiled.tokens).toContain('/pt/sponsors/overview/')
  })

  it('re-localizes build-compiled fallback pages for active locale under both prefix_except_default and prefix strategies', async () => {
    // 1. prefix_except_default: en-US compiled fallback viewed on /pt/
    const enCompiled = await compilePageTokens(sampleMarkdown, { locale: 'en-US', localeRouting: routing })
    const ptFallbackTokens = parseCompiledPageTokens(enCompiled, { locale: 'pt-BR', localeRouting: routing })
    const serializedPt = JSON.stringify(ptFallbackTokens)
    expect(serializedPt).toContain('/pt/guide/getting-started/overview/')
    expect(serializedPt).toContain('/pt/sponsors/overview/')
    expect(serializedPt).toContain('/guide/queues/overview.md')
    expect(ptFallbackTokens.find(t => t.tag === 'quick-links').items[0].to).toBe('/pt/guide/queues/overview/')
    expect(ptFallbackTokens.find(t => t.tag === 'cards').items[0].to).toBe('/pt/testing/overview/')

    // 2. strategy: 'prefix': en-US compiled with /en/ prefix viewed on /pt/
    const prefixRouting = normalizeLocaleRouting({ ...bilingualConfig, i18n: { strategy: 'prefix' } })
    const enPrefixCompiled = await compilePageTokens(sampleMarkdown, { locale: 'en-US', localeRouting: prefixRouting })
    expect(enPrefixCompiled.tokens).toContain('/en/guide/getting-started/overview/')
    const ptPrefixTokens = parseCompiledPageTokens(enPrefixCompiled, { locale: 'pt-BR', localeRouting: prefixRouting })
    const serializedPrefixPt = JSON.stringify(ptPrefixTokens)
    expect(serializedPrefixPt).toContain('/pt/guide/getting-started/overview/')
    expect(serializedPrefixPt).not.toContain('/en/guide/getting-started/overview/')
    expect(ptPrefixTokens.find(t => t.tag === 'quick-links').items[0].to).toBe('/pt/guide/queues/overview/')
    expect(ptPrefixTokens.find(t => t.tag === 'cards').items[0].to).toBe('/pt/testing/overview/')

    // 3. Fenced code & mermaid blocks must NEVER have their source code rewritten,
    //    while image captionHtml and block captions ARE re-localized
    const codeMd = '```html\n<a href="/users/profile">Profile</a>\n```\n\n```mermaid\ngraph TD\n  A["<a href=\'/guide/queues/overview/\'>Q</a>"] --> B\n```\n'
    const compiledCode = await compilePageTokens(codeMd, { locale: 'en-US', localeRouting: routing })
    const ptCodeTokens = parseCompiledPageTokens(compiledCode, { locale: 'pt-BR', localeRouting: routing })
    const codeBlock = ptCodeTokens.find(t => t.tag === 'code')
    const mermaidBlock = ptCodeTokens.find(t => t.tag === 'mermaid')
    expect(codeBlock.content).toContain('<a href="/users/profile">Profile</a>')
    expect(codeBlock.content).not.toContain('/pt/users/profile')
    expect(mermaidBlock.content).toContain("href='/guide/queues/overview/'")
    expect(mermaidBlock.content).not.toContain('/pt/guide/queues/overview/')

    const captionTokens = [
      { tag: 'image', captionHtml: 'See <a href="/en/guide/queues/overview/">Queues</a>' },
      { tag: 'file', src: '/files/spec.pdf', caption: 'See <a href="/en/guide/queues/overview/">Queues</a>' }
    ]
    const relocCaptions = relocalizeCompiledTokens(captionTokens, 'en-US', 'pt-BR', prefixRouting)
    expect(relocCaptions[0].captionHtml).toBe('See <a href="/pt/guide/queues/overview/">Queues</a>')
    expect(relocCaptions[1].caption).toBe('See <a href="/pt/guide/queues/overview/">Queues</a>')

    // 4. Security: relocalizeCompiledTokens must never turn prefixed links (including HTML entities) into protocol-relative/backslash open redirects
    const evilTokens = [
      { tag: 'p', content: '<a href="/en//evil.com">a</a> <a href="/en/\\evil.com">b</a> <a href="/en/&sol;evil.com/a.html">c</a>' },
      { tag: 'cards', items: [{ to: '/en//evil.com', href: '/en/\\evil.com' }] }
    ]
    const relocPrefix = relocalizeCompiledTokens(evilTokens, 'en-US', 'pt-BR', prefixRouting)
    expect(relocPrefix[0].content).toBe('<a href="/pt/evil.com">a</a> <a href="/pt/evil.com">b</a> <a href="/evil.com/a.html">c</a>')
    expect(relocPrefix[1].items[0]).toEqual({ to: '/pt/evil.com', href: '/pt/evil.com' })

    const evilTabTokens = [{ tag: 'p', content: '<a href="/pt/\t/evil.com">t</a> <a href="/pt/&#47;evil.com">e</a>' }]
    const relocTab = relocalizeCompiledTokens(evilTabTokens, 'pt-BR', 'en-US', routing)
    expect(relocTab[0].content).toBe('<a href="/evil.com">t</a> <a href="/evil.com">e</a>')
  })

  it('sanitizes protocol-relative, backslash, and control-char inputs against open redirects', () => {
    for (const malicious of ['//evil.com', '/pt//evil.com', '/pt/\\evil.com', '/pt/\r\n//evil.com']) {
      const stripped = stripLocalePrefix(malicious, routing)
      const switched = switchLocalePath(malicious, 'en-US', routing)
      const localized = localizePath(malicious, 'en-US', routing)
      for (const out of [stripped, switched, localized]) {
        expect(out.startsWith('//'), `${malicious} -> ${out}`).toBe(false)
        expect(out.startsWith('/\\'), `${malicious} -> ${out}`).toBe(false)
        expect(/[\r\n]/.test(out), `${malicious} -> ${out}`).toBe(false)
      }
    }
  })

  it('leaves internal doc links unprefixed for default locale en-US', () => {
    const enTokens = tokenizePageSectionSource(sampleMarkdown, {
      stripFrontmatter: true,
      locale: 'en-US',
      localeRouting: routing
    })

    const serialized = JSON.stringify(enTokens)
    expect(serialized).toContain('href=\\"/guide/getting-started/overview/\\"')
    expect(serialized).not.toContain('/pt/guide/')
  })
})

describe('store/App configureLanguage with locale-prefixed routes', () => {
  it('stores canonical (unprefixed) page/base and i18n segments for /pt/ doc and home routes', () => {
    const commits = []
    const commit = (type, payload) => commits.push([type, payload])

    appStore.actions.configureLanguage({ commit }, [
      {
        path: '/pt/guide/queues',
        meta: {
          canonicalPath: '/guide/queues',
          i18nSegments: ['guide', 'queues'],
          locale: 'pt-BR'
        }
      },
      {
        path: '/pt/guide/queues/showcase'
      }
    ])

    expect(commits).toContainEqual(['page/setBase', 'guide/queues'])
    expect(commits).toContainEqual(['page/setRelative', '/showcase'])
    expect(commits).toContainEqual(['page/setAbsolute', 'guide/queues/showcase'])
    expect(commits).toContainEqual(['i18n/setBase', ['guide', 'queues']])
    expect(commits).toContainEqual(['i18n/setRelative', ['showcase']])
    expect(commits).toContainEqual(['i18n/setAbsolute', ['guide', 'queues', 'showcase']])

    commits.length = 0
    appStore.actions.configureLanguage({ commit }, [
      {
        path: '/pt',
        meta: {
          isHomeRoute: true,
          book: 'home',
          canonicalPath: '/',
          locale: 'pt-BR'
        }
      },
      {
        path: '/pt'
      }
    ])

    expect(commits).toContainEqual(['page/setBase', 'home'])
    expect(commits).toContainEqual(['page/setRelative', '/overview'])
    expect(commits).toContainEqual(['i18n/setAbsolute', ['home', 'overview']])
  })
})

describe('SSR htmlAttr, boot/router runtime & meta wiring', () => {
  const parseScriptAst = (relPath) => {
    const src = readFileSync(new URL(relPath, import.meta.url), 'utf-8')
    const { descriptor } = parseSfc(src)
    const code = descriptor.scriptSetup.content
    return { code, ast: babelParse(code, { sourceType: 'module' }) }
  }
  const compact = (value) => String(value ?? '').replace(/\s+/g, '')

  it('disables Quasar Lang htmlAttrs at runtime, syncs client <html lang dir> via watch(locale), and guards async no_prefix switches with generation counter', () => {
    const quasarCfg = createQuasarConfig({ projectRoot: new URL('..', import.meta.url).pathname })
    expect(quasarCfg.framework.config.lang).toEqual({ noHtmlAttrs: true })

    const { code, ast } = parseScriptAst('../src/App.vue')
    expect(code).not.toContain('router.go()')
    // Must NOT rely on Quasar Meta htmlAttr (which filters out lang & dir)
    expect(code).not.toContain('htmlAttr:')

    let watchLocaleCode = ''
    let applyNoPrefixCode = ''
    let setLanguageCode = ''
    let onMountedCode = ''
    let onBeforeUnmountCode = ''
    walk(ast, {
      enter (node) {
        if (node.type === 'CallExpression' && node.callee?.name === 'watch' && node.arguments[0]?.name === 'locale') {
          watchLocaleCode = compact(code.slice(node.start, node.end))
        }
        if (node.type === 'FunctionDeclaration' && node.id?.name === 'applyNoPrefixLocale') {
          applyNoPrefixCode = compact(code.slice(node.start, node.end))
        }
        if (node.type === 'FunctionDeclaration' && node.id?.name === 'setLanguage') {
          setLanguageCode = compact(code.slice(node.start, node.end))
        }
        if (node.type === 'CallExpression' && node.callee?.name === 'onMounted') {
          onMountedCode = compact(code.slice(node.start, node.end))
        }
        if (node.type === 'CallExpression' && node.callee?.name === 'onBeforeUnmount') {
          onBeforeUnmountCode = compact(code.slice(node.start, node.end))
        }
      }
    })

    // Client <html lang dir> sync: guarded for SSR, immediate on mount
    expect(watchLocaleCode).toContain("typeofdocument==='undefined'")
    expect(watchLocaleCode).toContain("document.documentElement.setAttribute('lang'")
    expect(watchLocaleCode).toContain("document.documentElement.setAttribute('dir'")
    expect(watchLocaleCode).toContain('{immediate:true}')
    expect(onBeforeUnmountCode).toContain('isUnmounted=true')

    // Shared applyNoPrefixLocale loops while route changes, checks generation guard, and resets ToC only before actual locale flip
    const awaitIdx = applyNoPrefixCode.indexOf('awaitloadRouteSources(')
    const assignIdx = applyNoPrefixCode.indexOf('locale.value=targetLocale')
    const resetIdx = applyNoPrefixCode.indexOf("store.commit('page/resetAnchors')")
    expect(awaitIdx).toBeGreaterThan(-1)
    expect(assignIdx).toBeGreaterThan(awaitIdx)
    expect(resetIdx).toBeGreaterThan(awaitIdx)
    expect(applyNoPrefixCode).toContain('while(loadedPath!==route.path)')
    expect(applyNoPrefixCode).toContain('if(isUnmounted||switchId!==languageSwitchId){return}')

    expect(setLanguageCode).toContain('constswitchId=++languageSwitchId')
    expect(setLanguageCode).toContain('awaitapplyNoPrefixLocale(language,switchId)')
    expect(onMountedCode).toContain("if(localeRouting.strategy==='no_prefix')")
    expect(onMountedCode).toContain('applyNoPrefixLocale(storedLocale,switchId)')
  })

  it('pins DefaultLayout useMeta SSR sanitization guard and DPageSection compiled-token relocalization wiring via AST', () => {
    const layout = parseScriptAst('../src/layouts/DefaultLayout.vue')
    let useMetaCode = ''
    walk(layout.ast, {
      enter (node) {
        if (node.type === 'CallExpression' && node.callee?.name === 'useMeta') {
          useMetaCode = compact(layout.code.slice(node.start, node.end))
        }
      }
    })
    expect(useMetaCode).toContain('resolvePageSeoTitle(')
    expect(useMetaCode).toContain('resolvePageSeoDescription(')
    expect(useMetaCode).toContain('buildHreflangAlternates(')
    expect(useMetaCode).toContain("property:'og:locale'")
    expect(useMetaCode).toContain("property:'og:locale:alternate'")
    expect(useMetaCode).toContain("isHome?'website':'article'")
    expect(useMetaCode).toContain('returnimport.meta.env.QUASAR_SERVER?sanitizeSsrMeta(result):result')

    const section = parseScriptAst('../src/components/DPageSection.vue')
    const parseCalls = []
    walk(section.ast, {
      enter (node) {
        if (node.type === 'CallExpression' && node.callee?.name === 'parseCompiledPageTokens') {
          parseCalls.push(compact(section.code.slice(node.start, node.end)))
        }
      }
    })
    expect(parseCalls).toEqual(['parseCompiledPageTokens(value,{locale:locale.value,localeRouting})'])
  })

  it('boots vue-i18n from ssrContext.req.url, writes <html lang dir> to ssrContext._meta.htmlAttrs in boot/i18n.js, and syncs locale + loads sources in router/index.js', async () => {
    vi.resetModules()
    const bindSpy = vi.fn()
    const loadSpy = vi.fn(() => Promise.resolve())
    const syncSpy = vi.fn()

    vi.doMock('quasar/wrappers', () => ({ boot: fn => fn, route: fn => fn }))
    vi.doMock('docsector.config.js', () => ({ default: bilingualConfig }))
    vi.doMock('src/i18n', () => ({ default: { 'en-US': {}, 'pt-BR': {} } }))
    vi.doMock('../src/i18n/sources', () => ({
      bindI18n: bindSpy,
      loadRouteSources: loadSpy,
      syncI18nLocale: syncSpy
    }))
    vi.doMock('../src/composables/useUpdateCheck', () => ({ setupChunkReload: vi.fn() }))
    vi.doMock('../src/router/routes', () => ({
      default: [
        {
          path: '/pt/guide/queues',
          component: { template: '<div />' },
          meta: { locale: 'pt-BR', sourcePathBase: 'guide/queues', i18nSegments: ['guide', 'queues'] },
          children: [{ path: 'overview', component: { template: '<div />' }, meta: { subpage: 'overview' } }]
        },
        {
          path: '/guide/queues',
          component: { template: '<div />' },
          meta: { locale: 'en-US', sourcePathBase: 'guide/queues', i18nSegments: ['guide', 'queues'] },
          children: [{ path: 'overview', component: { template: '<div />' }, meta: { subpage: 'overview' } }]
        }
      ]
    }))

    try {
      const { default: bootI18n } = await import('../src/boot/i18n.js')
      const installed = []
      const onRenderedCallbacks = []
      const fakeRouter = {}
      const ssrContext = {
        req: { url: '/pt/guide/queues/overview/' },
        _meta: { htmlAttrs: 'data-lang="custom" data-info="use lang=en" lang="en-US" dir="ltr"' },
        onRendered: (fn) => onRenderedCallbacks.push(fn)
      }
      bootI18n({
        app: { use: (plugin) => installed.push(plugin) },
        router: fakeRouter,
        ssrContext
      })
      expect(installed[0].global.locale.value).toBe('pt-BR')
      // ? Messages carry page Markdown, HTML included
      expect(installed[0].global.warnHtmlMessage).toBe(false)
      expect(ssrContext._meta.htmlAttrs).toBe('data-lang="custom" data-info="use lang=en" lang="pt-BR" dir="ltr"')
      expect(bindSpy).toHaveBeenCalledWith(installed[0].global, fakeRouter, { defaultLocale: 'en-US' })

      // onRendered updates htmlAttrs cleanly without duplicating lang/dir or corrupting data-lang
      installed[0].global.locale.value = 'en-US'
      onRenderedCallbacks.forEach(fn => fn())
      expect(ssrContext._meta.htmlAttrs).toBe('data-lang="custom" data-info="use lang=en" lang="en-US" dir="ltr"')

      vi.stubEnv('QUASAR_SERVER', '1')
      try {
        const { default: createAppRouter } = await import('../src/router/index.js')
        const router = createAppRouter({})
        await router.push('/pt/guide/queues/overview/')
        await router.isReady()
        expect(loadSpy).toHaveBeenCalledWith(
          expect.objectContaining({ locale: 'pt-BR', sourcePathBase: 'guide/queues' }),
          expect.objectContaining({ locale: 'pt-BR', subpage: 'overview', router })
        )
        expect(syncSpy).toHaveBeenCalledWith('pt-BR', router)
      } finally {
        vi.unstubAllEnvs()
      }
    } finally {
      vi.resetModules()
      vi.doUnmock('quasar/wrappers')
      vi.doUnmock('docsector.config.js')
      vi.doUnmock('src/i18n')
      vi.doUnmock('../src/i18n/sources')
      vi.doUnmock('../src/composables/useUpdateCheck')
      vi.doUnmock('../src/router/routes')
    }
  })

  it('generates localized routes and merges partial homePageMeta per locale onto boot.meta in src/router/routes.js', async () => {
    vi.resetModules()
    vi.doMock('virtual:docsector-books', () => ({
      versions: [{ id: 'v1.0.0', current: true, released: true, routePrefix: '' }],
      pageEntries: [
        {
          book: 'guide',
          pagePath: '/queues',
          version: 'v1.0.0',
          page: { config: { status: 'done' }, data: { 'en-US': { title: 'Queues' }, 'pt-BR': { title: 'Filas' } } }
        }
      ]
    }))
    vi.doMock('virtual:docsector-homepage-override', () => ({
      homePageMeta: {
        'en-US': { seoTitle: 'Bootgly Docs', description: 'English Home Desc' }
      }
    }))
    vi.doMock('pages/boot', () => ({
      default: {
        meta: {
          title: { 'pt-BR': 'Boot PT Title' },
          description: { 'en-US': 'Boot EN Desc', 'pt-BR': 'Boot PT Desc' }
        }
      }
    }))
    vi.doMock('docsector.config.js', () => ({ default: bilingualConfig }))

    try {
      const { default: generatedRoutes } = await import('../src/router/routes.js')

      const enQueue = generatedRoutes.find(r => r.path === '/guide/queues')
      const ptQueue = generatedRoutes.find(r => r.path === '/pt/guide/queues')
      const enHome = generatedRoutes.find(r => r.path === '/')
      const ptHome = generatedRoutes.find(r => r.path === '/pt')
      const legacyHome = generatedRoutes.find(r => r.path === '/home')

      expect(enQueue?.meta?.isPageRoute).toBe(true)
      expect(enQueue?.meta?.locale).toBe('en-US')
      expect(ptQueue?.meta?.isPageRoute).toBe(true)
      expect(ptQueue?.meta?.locale).toBe('pt-BR')
      expect(ptQueue?.meta?.canonicalPath).toBe('/guide/queues')
      expect(legacyHome?.redirect).toBe('/')
      expect(ptHome?.meta?.isHomeRoute).toBe(true)
      // Partial en-US homePageMeta merges per locale without clobbering boot.meta['pt-BR']
      expect(enHome?.meta?.meta?.title).toEqual({ 'pt-BR': 'Boot PT Title', 'en-US': 'Bootgly Docs' })
      expect(enHome?.meta?.meta?.description).toEqual({ 'en-US': 'English Home Desc', 'pt-BR': 'Boot PT Desc' })
    } finally {
      vi.resetModules()
      vi.doUnmock('virtual:docsector-books')
      vi.doUnmock('virtual:docsector-homepage-override')
      vi.doUnmock('pages/boot')
      vi.doUnmock('docsector.config.js')
    }
  })
})
