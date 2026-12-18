import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import * as AgentSearch from '../src/agent-search.js'

const ENDPOINT = 'https://context7.com/api/v2/ask?siteKey=ask_123'
const config = {
  siteUrl: 'https://docs.example.com/',
  agentSearch: {
    endpoint: ENDPOINT,
    verification: { name: 'context7-site-verification', content: 'ask_123' },
    attribute: 'data-context7-ask'
  }
}

const DESCRIPTION = `This site has a search endpoint: ${ENDPOINT}&query=<URL-encoded question>. It returns documentation that answers the question, with a source link for each part. No API key is needed. If nothing matches, it says so.`
const INDEX = 'Page index: https://docs.example.com/llms.txt. Add .md to any page URL for its Markdown.'

describe('AgentSearch.normalize', () => {
  it('is off without a section, when disabled or without a valid endpoint', () => {
    const warnings = []
    const onWarning = message => warnings.push(message)

    expect(AgentSearch.normalize({})).toBeNull()
    expect(AgentSearch.normalize({ agentSearch: { ...config.agentSearch, enabled: false } })).toBeNull()
    expect(AgentSearch.normalize({ agentSearch: { endpoint: '/ask' } }, { onWarning })).toBeNull()
    expect(AgentSearch.normalize({ agentSearch: { endpoint: 'https://x.dev/a>b' } }, { onWarning })).toBeNull()
    expect(AgentSearch.normalize({ agentSearch: { endpoint: 'https://x.dev/a\x00' } }, { onWarning })).toBeNull()
    expect(AgentSearch.normalize({ agentSearch: 'yes' }, { onWarning })).toBeNull()
    expect(warnings).toHaveLength(4)
  })

  it('derives the llms.txt index and the Link title from siteUrl (including subpaths)', () => {
    expect(AgentSearch.normalize(config)).toEqual({
      endpoint: ENDPOINT,
      title: 'Search docs.example.com',
      verification: { name: 'context7-site-verification', content: 'ask_123' },
      attribute: 'data-context7-ask',
      index: 'https://docs.example.com/llms.txt'
    })

    expect(AgentSearch.normalize({ ...config, siteUrl: 'https://docs.example.com/sub/' })).toMatchObject({
      title: 'Search docs.example.com',
      index: 'https://docs.example.com/sub/llms.txt'
    })
  })

  it('falls back on invalid or multi-line optional values with a warning', () => {
    const warnings = []
    const search = AgentSearch.normalize({
      siteUrl: 'https://docs.example.com',
      agentSearch: {
        endpoint: 'https://search.example/ask',
        verification: { name: 'x', content: 'line1\nline2' },
        attribute: 'onclick',
        title: 'Search\r\nX-Injected: evil'
      }
    }, { onWarning: message => warnings.push(message) })

    expect(search).toMatchObject({
      verification: null,
      attribute: 'data-agent-search',
      index: 'https://docs.example.com/llms.txt',
      title: 'Search docs.example.com'
    })
    expect(warnings).toHaveLength(3)
  })
})

describe('AgentSearch markdown', () => {
  const search = AgentSearch.normalize(config)

  it('joins the query with & when the endpoint already has a query string', () => {
    expect(AgentSearch.describe(search)).toBe(DESCRIPTION)
    expect(AgentSearch.describe({ ...search, endpoint: 'https://s.example/ask' }))
      .toContain('https://s.example/ask?query=<URL-encoded question>.')
  })

  it('builds the llms.txt section and the page section', () => {
    expect(AgentSearch.list(search)).toBe(`## Search\n\n${DESCRIPTION}\n\n`)
    expect(AgentSearch.section(search)).toBe(`## Search\n\n${INDEX}\n\n${DESCRIPTION}\n\n`)
    expect(AgentSearch.section({ ...search, index: null })).toBe(`## Search\n\n${DESCRIPTION}\n\n`)
  })

  it('prepends and strips the page section round-trip', () => {
    const page = '# Title\n\nBody\n'
    const served = AgentSearch.prepend(page, search)

    expect(served.startsWith('## Search\n\n')).toBe(true)
    expect(served.endsWith(page)).toBe(true)
    expect(AgentSearch.strip(served, search)).toBe(page)
    expect(AgentSearch.strip(page, search)).toBe(page)
    expect(AgentSearch.prepend(page, null)).toBe(page)
    expect(AgentSearch.strip(served, null)).toBe(served)
  })

  it('builds the markdown 404 page with the Search section on top when configured', () => {
    const page404 = AgentSearch.notFound(search)

    expect(page404).toBe(`${AgentSearch.section(search)}# 404 — Page Not Found\n\nThe requested documentation page could not be found.\n`)
    expect(AgentSearch.notFound(null)).toBe('# 404 — Page Not Found\n\nThe requested documentation page could not be found.\n')
  })
})

describe('AgentSearch HTML and headers', () => {
  const search = AgentSearch.normalize(config)

  it('injects the meta into the head and the hidden note at the top of body', () => {
    const html = AgentSearch.inject('<!DOCTYPE html><html><head><title>x</title></head><body class="a">\n<!-- quasar:entry-point --></body></html>', search)

    expect(html).toContain('<meta name="context7-site-verification" content="ask_123"></head>')
    expect(html).toContain('<body class="a"><blockquote data-context7-ask="true" aria-hidden="true" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0"><h2>Search</h2>')
    expect(html).toContain(`<p>${INDEX}</p>`)
    expect(html).toContain('<p>This site has a search endpoint: https://context7.com/api/v2/ask?siteKey=ask_123&amp;query=&lt;URL-encoded question&gt;. It returns')
    expect(html.match(/This site has a search endpoint[^<]*/)[0]).not.toContain('<')
  })

  it('leaves the HTML untouched when off, skips meta without verification, and never expands $ replacement patterns', () => {
    const html = '<html><HEAD></HEAD><body>BODY</body></html>'

    expect(AgentSearch.inject(html, null)).toBe(html)
    expect(AgentSearch.inject(html, { ...search, verification: null })).not.toContain('<meta')

    const dollarSearch = AgentSearch.normalize({
      agentSearch: {
        endpoint: ENDPOINT,
        verification: { name: 'v"tag', content: "a$'b$&c" }
      }
    })
    const injected = AgentSearch.inject(html, dollarSearch)
    expect(injected).toContain('<meta name="v&quot;tag" content="a$\'b$&amp;c"></HEAD>')
    expect(injected).not.toContain('content="a<body>')
  })

  it('advertises the endpoint as a rel="search" Link value with escaped quotes and backslashes', () => {
    expect(AgentSearch.link(search))
      .toBe(`<${ENDPOINT}>; rel="search"; type="text/plain"; title="Search docs.example.com"`)
    expect(AgentSearch.link({ ...search, title: 'Search "Bootgly" \\ Docs' }))
      .toBe(`<${ENDPOINT}>; rel="search"; type="text/plain"; title="Search \\"Bootgly\\" \\\\ Docs"`)
    expect(AgentSearch.link(null)).toBe('')
  })
})

describe('AgentSearch integration seams', () => {
  it('wires AgentSearch across the factory, SSR prerenderer, Copy Page bar and WebMCP', () => {
    const factory = readFileSync(new URL('../src/quasar.factory.js', import.meta.url), 'utf-8')
    const ssrPrerender = readFileSync(new URL('../bin/ssr-prerender.mjs', import.meta.url), 'utf-8')
    const pageBar = readFileSync(new URL('../src/components/DPageBar.vue', import.meta.url), 'utf-8')
    const webMcp = readFileSync(new URL('../src/composables/useWebMcp.js', import.meta.url), 'utf-8')

    expect(factory).toContain('AgentSearch.normalize(config, { onWarning })')
    expect(factory).toContain('AgentSearch.inject(')
    expect(factory).toContain('AgentSearch.prepend(')
    expect(factory).toContain('AgentSearch.notFound(')
    expect(factory).toContain('AgentSearch.list(')
    expect(factory).toContain('AgentSearch.link(')
    expect(factory).toContain("method: 'GET'")
    expect(factory).toContain("if (url.pathname.endsWith('.md') && !isViteModule)")

    expect(ssrPrerender).toContain('AgentSearch.inject(')
    expect(ssrPrerender).toContain('AgentSearch.link(')

    expect(pageBar).toContain('AgentSearch.strip(')
    expect(webMcp).toContain('AgentSearch.strip(')
  })
})
