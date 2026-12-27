import { readFileSync } from 'node:fs'

import { createSSRApp, defineComponent, h, reactive } from 'vue'
import { createI18n } from 'vue-i18n'
import { parse as parseSFC } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'

import { buildPageAnchorTree } from '../src/components/page-anchor-tree.js'
import { compilePageTokens } from '../src/components/page-tokens-compile.js'
import { tokenizePageSectionSource } from '../src/components/page-section-tokens.js'

vi.mock('virtual:docsector-books', () => ({
  versions: [
    { id: 'v1.6.0-beta.1', current: true, released: true },
    { id: 'v1.5.9', released: true }
  ]
}))

const { default: useHeadingStatus } = await import('../src/composables/useHeadingStatus.js')

describe('in-section heading version chips — tokenization', () => {
  it('extracts :version, :updated, and :status across h2–h6 while keeping anchor slugs and ToC labels clean', () => {
    const tokens = tokenizePageSectionSource([
      '## Stream responses :version="v1.6.0";',
      '### Renewing a lease :updated="v1.4.0, v1.6.0";',
      '#### Combined attributes :version="v1.5.0" updated="v1.6.0";',
      '##### Repeated blocks :version="v1.5.0"; :updated="v1.6.0";',
      '###### Draft detail :status="draft";'
    ].join('\n\n'))

    expect(tokens).toHaveLength(5)

    expect(tokens[0]).toMatchObject({
      tag: 'h2',
      anchorId: 'stream-responses',
      content: 'Stream responses',
      version: 'v1.6.0'
    })
    expect(tokens[0].updated).toBeUndefined()

    expect(tokens[1]).toMatchObject({
      tag: 'h3',
      anchorId: 'renewing-a-lease',
      content: 'Renewing a lease',
      updated: ['v1.4.0', 'v1.6.0']
    })

    expect(tokens[2]).toMatchObject({
      tag: 'h4',
      anchorId: 'combined-attributes',
      content: 'Combined attributes',
      version: 'v1.5.0',
      updated: ['v1.6.0']
    })

    expect(tokens[3]).toMatchObject({
      tag: 'h5',
      anchorId: 'repeated-blocks',
      content: 'Repeated blocks',
      version: 'v1.5.0',
      updated: ['v1.6.0']
    })

    expect(tokens[4]).toMatchObject({
      tag: 'h6',
      anchorId: 'draft-detail',
      content: 'Draft detail',
      status: 'draft'
    })

    const tree = buildPageAnchorTree(tokens)
    expect(tree.anchors).toEqual(['stream-responses', 'renewing-a-lease'])
    expect(tree.nodes[0].children).toEqual([
      {
        id: 'stream-responses',
        label: 'Stream responses',
        children: [
          {
            id: 'renewing-a-lease',
            label: 'Renewing a lease',
            children: []
          }
        ]
      }
    ])
  })

  it('preserves colons in prose, inline code, unknown/invalid attributes, empty-label guards, h1, blockquotes, and non-heading blocks', () => {
    const tokens = tokenizePageSectionSource([
      '## Security: the view whitelist',
      '## Method `foo()` :version="v1.6.0";',
      '## Literal code `foo(:version="v1.6.0";)`',
      '## Note: a; b;',
      '## :version="v1.6.0";',
      '## Heading :unknown="foo";',
      '## Heading :status="bogus";',
      '## Heading :updated="not-a-version";',
      '## Mixed blocks :version="v1.6.0"; :status="bogus";',
      '## Mixed unknown :version="v1.6.0"; :unknown="foo";',
      '# Page H1 :version="v1.6.0";',
      '> ## Quoted heading :version="v1.6.0";',
      '- ## Listed heading :version="v1.6.0";',
      '1. ### Ordered heading :version="v1.6.0";',
      'Paragraph with :version="v1.6.0"; stays text.'
    ].join('\n\n'))

    expect(tokens[0]).toMatchObject({
      tag: 'h2',
      anchorId: 'security-the-view-whitelist',
      content: 'Security: the view whitelist'
    })
    expect(tokens[0].version).toBeUndefined()

    expect(tokens[1]).toMatchObject({
      tag: 'h2',
      version: 'v1.6.0'
    })
    expect(tokens[1].content).toContain('>foo()</code>')
    expect(tokens[1].content).not.toContain(':version=')

    expect(tokens[2].version).toBeUndefined()
    expect(tokens[2].content).toContain('foo(:version=&quot;v1.6.0&quot;;)')

    expect(tokens[3]).toMatchObject({
      tag: 'h2',
      anchorId: 'note-a-b',
      content: 'Note: a; b;'
    })
    expect(tokens[3].version).toBeUndefined()

    // ? Heading with nothing but the attribute is never stripped to empty
    expect(tokens[4].version).toBeUndefined()
    expect(tokens[4].content).toBe(':version=&quot;v1.6.0&quot;;')

    // ? Unknown / invalid attribute blocks stay intact on the heading
    expect(tokens[5].version).toBeUndefined()
    expect(tokens[5].content).toBe('Heading :unknown=&quot;foo&quot;;')

    expect(tokens[6].status).toBeUndefined()
    expect(tokens[6].content).toBe('Heading :status=&quot;bogus&quot;;')

    expect(tokens[7].updated).toBeUndefined()
    expect(tokens[7].content).toBe('Heading :updated=&quot;not-a-version&quot;;')

    // ? Mixed valid + invalid repeated blocks validate before mutating (leave ALL blocks intact)
    expect(tokens[8].version).toBeUndefined()
    expect(tokens[8].status).toBeUndefined()
    expect(tokens[8].content).toBe('Mixed blocks :version=&quot;v1.6.0&quot;; :status=&quot;bogus&quot;;')

    expect(tokens[9].version).toBeUndefined()
    expect(tokens[9].content).toBe('Mixed unknown :version=&quot;v1.6.0&quot;; :unknown=&quot;foo&quot;;')

    // ? H1 uses page-level route.meta, not inline :version
    expect(tokens[10]).toMatchObject({
      tag: 'h1',
      content: 'Page H1 :version=&quot;v1.6.0&quot;;'
    })
    expect(tokens[10].version).toBeUndefined()

    // ? Blockquote and list-nested headings never emit section chips and stay untouched
    expect(tokens[11]).toMatchObject({
      tag: 'blockquote',
      content: '<h2>Quoted heading :version=&quot;v1.6.0&quot;;</h2>'
    })

    expect(tokens[12].tag).toBe('ul')
    expect(tokens[12].content).toContain('Listed heading :version=&quot;v1.6.0&quot;;')

    expect(tokens[13].tag).toBe('ol')
    expect(tokens[13].content).toContain('Ordered heading :version=&quot;v1.6.0&quot;;')

    expect(tokens[14]).toMatchObject({
      tag: 'p',
      content: 'Paragraph with :version=&quot;v1.6.0&quot;; stays text.'
    })
    expect(tokens[14].version).toBeUndefined()
  })

  it('does not strip headings when allowHeadingTokens is false (expandable/assistant) and resists ReDoS', () => {
    const expandableTokens = tokenizePageSectionSource(`
<d-block-expandable title="Details">

## Nested heading :version="v1.6.0";

</d-block-expandable>
`)
    expect(expandableTokens[0].tokens[0]).toMatchObject({
      tag: 'p',
      content: 'Nested heading :version=&quot;v1.6.0&quot;;'
    })
    expect(expandableTokens[0].tokens[0].version).toBeUndefined()

    // ? Linear O(n) check on adversarial unmatched heading input (previously ~4s)
    const hostile = `## Title :${'a'.repeat(50_000)};`
    const started = performance.now()
    const parsed = tokenizePageSectionSource(hostile)
    const elapsedMs = performance.now() - started

    expect(parsed[0].version).toBeUndefined()
    expect(elapsedMs).toBeLessThan(500)
  })

  it('retains heading version metadata through build-time token compilation', async () => {
    const compiled = await compilePageTokens('## Stream responses :version="v1.6.0";\n\nBody.')
    const parsed = JSON.parse(compiled.tokens)

    expect(parsed[0]).toMatchObject({
      tag: 'h2',
      anchorId: 'stream-responses',
      content: 'Stream responses',
      version: 'v1.6.0'
    })
  })
})

describe('in-section heading version chips — useHeadingStatus execution', () => {
  const evalStatus = async (initialProps) => {
    const props = reactive({ version: '', updated: null, status: '', ...initialProps })
    let statusRef = null

    const i18n = createI18n({
      legacy: false,
      locale: 'en-US',
      messages: {
        'en-US': {
          menu: {
            status: {
              new: { _: 'new', tooltip: 'This page is new.', tooltipVersion: 'New in {version}' },
              soon: { _: 'soon', tooltipVersion: 'Coming in {version}' },
              updated: { _: 'updated', tooltipVersion: 'Updated in {version}' },
              updating: { _: 'updating', tooltipVersion: 'Will be updated in {version}' },
              draft: { _: 'draft', tooltip: 'Draft' }
            }
          }
        }
      }
    })

    const Probe = defineComponent({
      setup () {
        statusRef = useHeadingStatus(props)
        return () => h('div', statusRef.value ? `${statusRef.value.kind}:${statusRef.value.tooltip}` : 'none')
      }
    })

    const app = createSSRApp(Probe)
    app.use(i18n)
    await renderToString(app)
    return { props, statusRef }
  }

  it('resolves soon, updating, comma-separated updated strings, draft, older versions, and reactive changes', async () => {
    const { props, statusRef } = await evalStatus({ version: 'v1.6.0' })
    expect(statusRef.value).toMatchObject({
      kind: 'soon',
      color: 'warning',
      textColor: 'dark',
      label: 'soon',
      tooltip: 'Coming in v1.6.0',
      version: 'v1.6.0'
    })

    props.version = 'v1.5.0'
    expect(statusRef.value).toBeNull()

    props.updated = 'v1.5.0, v1.6.0'
    expect(statusRef.value).toMatchObject({
      kind: 'updating',
      color: 'deep-purple',
      textColor: 'white',
      label: 'updating',
      tooltip: 'Will be updated in v1.6.0'
    })

    props.version = ''
    props.updated = null
    props.status = 'draft'
    expect(statusRef.value).toMatchObject({ kind: 'draft', label: 'draft', tooltip: 'Draft' })

    props.status = ''
    expect(statusRef.value).toBeNull()
  })
})

describe('in-section heading version chips — component AST wiring', () => {
  const sfc = (file) => parseSFC(readFileSync(new URL(`../src/components/${file}`, import.meta.url), 'utf-8')).descriptor
  const findAll = (node, pred, acc = []) => {
    if (pred(node)) acc.push(node)
    for (const child of node.children || []) findAll(child, pred, acc)
    return acc
  }
  const bindings = (node) => Object.fromEntries(node.props
    .filter(prop => prop.type === 7 && prop.name === 'bind')
    .map(prop => [prop.arg?.content, prop.exp?.content]))

  it.each([
    ['DH2.vue', 'h2'],
    ['DH3.vue', 'h3'],
    ['DH4.vue', 'h4'],
    ['DH5.vue', 'h5'],
    ['DH6.vue', 'h6']
  ])('%s renders <span v-html> beside conditional <q-badge align="middle"> and <q-tooltip>', (file, tag) => {
    const descriptor = sfc(file)
    const ast = descriptor.template.ast
    const heading = findAll(ast, n => n.tag === tag)[0]
    expect(heading).toBeDefined()
    // ? v-html must stay on the inner <span>, never on <hN> (would wipe out q-badge)
    expect(heading.props.some(p => p.type === 7 && p.name === 'html')).toBe(false)

    const span = findAll(heading, n => n.tag === 'span')[0]
    expect(span.props.some(p => p.type === 7 && p.name === 'html' && p.exp?.content === 'value')).toBe(true)

    const conditional = findAll(heading, n => n.tag === 'template' && n.props.some(p => p.type === 7 && p.name === 'if' && p.exp?.content === 'headingStatus'))[0]
    expect(conditional).toBeDefined()

    const badge = findAll(conditional, n => n.tag === 'q-badge')[0]
    expect(badge).toBeDefined()
    expect(bindings(badge)).toEqual({
      'text-color': 'headingStatus.textColor',
      color: 'headingStatus.color',
      label: 'headingStatus.label'
    })
    expect(badge.props.some(p => p.type === 6 && p.name === 'align' && p.value?.content === 'middle')).toBe(true)

    const tooltip = findAll(badge, n => n.tag === 'q-tooltip')[0]
    expect(tooltip).toBeDefined()
    expect(descriptor.template.content).toContain('{{ headingStatus.tooltip }}')
  })

  it('DPageTokens forwards version, updated, and status to DH2–DH6', () => {
    const ast = sfc('DPageTokens.vue').template.ast

    for (const tag of ['d-h2', 'd-h3', 'd-h4', 'd-h5', 'd-h6']) {
      const nodes = findAll(ast, n => n.tag === tag)
      expect(nodes).toHaveLength(1)
      expect(bindings(nodes[0])).toMatchObject({
        version: 'token.version',
        updated: 'token.updated',
        status: 'token.status'
      })
    }
  })
})
