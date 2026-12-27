import { readFileSync } from 'node:fs'

import Hjson from 'hjson'
import { createRenderer, defineComponent, nextTick, reactive } from 'vue'
import { createI18n } from 'vue-i18n'
import { parse as parseSFC } from 'vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

import { buildMessages } from '../src/i18n/helpers.js'
import { compilePageTokens } from '../src/components/page-tokens-compile.js'
import { tokenizePageSectionSource } from '../src/components/page-section-tokens.js'
import { buildReleasePagesModel, resolveTargetRelease } from '../src/components/release-pages-model.js'
import { useReleasePages } from '../src/composables/useReleasePages.js'

const sampleBooks = [
  { id: 'manual', label: 'Manual', icon: 'menu_book', order: 1 },
  { id: 'guide', label: 'Guide', icon: 'school', order: 2 },
  { id: 'testing', label: 'Testing', icon: 'science', order: 3 }
]

const sampleEntries = [
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'guide',
    pagePath: '/locks',
    page: {
      config: { icon: 'lock', status: 'done', version: 'v1.6.0' },
      data: { 'en-US': { title: 'Locks' }, 'pt-BR': { title: 'Locks (PT)' } }
    }
  },
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'guide',
    pagePath: '/queues',
    page: {
      config: { icon: 'queue', status: 'done', version: 'v1.4.0', updated: ['v1.5.0', 'v1.6.0'] },
      data: { 'en-US': { title: 'Queues' }, 'pt-BR': { title: 'Filas' } }
    }
  },
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'manual',
    pagePath: '/ABI/IO/Archives/Zip',
    page: {
      config: { icon: 'folder_zip', status: 'done', version: 'v1.6.0' },
      data: { 'en-US': { title: 'Zip' }, 'pt-BR': { title: 'Zip' } }
    }
  },
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'manual',
    pagePath: '/WPI/HTTP/HTTP_Server_CLI/HTTP2',
    page: {
      config: { icon: 'http', status: 'done', version: 'v1.3.0', updated: ['v1.6.0'] },
      data: { 'en-US': { title: 'HTTP/2' }, 'pt-BR': { title: 'HTTP/2' } }
    }
  },
  // Excluded entries: draft, empty, hidden, shortcut, archived version, category node
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'guide',
    pagePath: '/draft-page',
    page: {
      config: { status: 'draft', version: 'v1.6.0' },
      data: { 'en-US': { title: 'Draft' } }
    }
  },
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'guide',
    pagePath: '/empty-page',
    page: {
      config: { status: 'empty', version: 'v1.6.0' },
      data: { 'en-US': { title: 'Empty' } }
    }
  },
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'guide',
    pagePath: '/hidden-page',
    page: {
      config: { status: 'done', version: 'v1.6.0', menu: { hidden: true } },
      data: { 'en-US': { title: 'Hidden' } }
    }
  },
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'guide',
    pagePath: '/shortcut-page',
    page: {
      config: { status: 'done', version: 'v1.6.0', link: { to: '/guide/locks/overview/' } },
      data: { 'en-US': { title: 'Shortcut' } }
    }
  },
  {
    version: 'v1.5.9',
    versionCurrent: false,
    book: 'guide',
    pagePath: '/old-page',
    page: {
      config: { status: 'done', version: 'v1.6.0' },
      data: { 'en-US': { title: 'Archived' } }
    }
  },
  {
    version: 'v1.6.0-beta.1',
    versionCurrent: true,
    book: 'manual',
    pagePath: '/ABI',
    page: {
      config: null,
      data: { 'en-US': { title: 'ABI' } }
    }
  }
]

describe('<d-block-release-pages> tokenization', () => {
  it('tokenizes self-closing, paired, expanded=false, fenced-shielded blocks, compiles cleanly, and resists ReDoS', async () => {
    const tokens = tokenizePageSectionSource([
      '<d-block-release-pages />',
      '<d-block-release-pages version="v1.6.0" title="Upcoming" subtitle="Summary" books="guide, manual" expanded="true"></d-block-release-pages>',
      '<d-block-release-pages expanded="false" />',
      '```html\n<d-block-release-pages />\n```'
    ].join('\n\n'))

    expect(tokens).toHaveLength(4)
    expect(tokens[0]).toMatchObject({
      tag: 'release-pages',
      version: '',
      title: '',
      subtitle: '',
      books: [],
      expanded: null
    })
    expect(tokens[1]).toMatchObject({
      tag: 'release-pages',
      version: 'v1.6.0',
      title: 'Upcoming',
      subtitle: 'Summary',
      books: ['guide', 'manual'],
      expanded: true
    })
    expect(tokens[2]).toMatchObject({
      tag: 'release-pages',
      expanded: false
    })
    expect(tokens[3]).toMatchObject({
      tag: 'code',
      info: 'html'
    })
    expect(tokens[3].content).toContain('<d-block-release-pages />')

    const compiled = await compilePageTokens('<d-block-release-pages version="v1.6.0" expanded="false" />')
    expect(JSON.parse(compiled.tokens)[0]).toMatchObject({
      tag: 'release-pages',
      version: 'v1.6.0',
      expanded: false
    })

    // ? Linear O(n) check on repeated unclosed tags
    const hostile = '<d-block-release-pages '.repeat(5000)
    const started = performance.now()
    tokenizePageSectionSource(hostile)
    expect(performance.now() - started).toBeLessThan(300)
  })

  it('finds the block after characters whose lowercase form is longer', () => {
    // ! `İ` lowercases to two code units: offsets must not shift
    for (const text of ['Istanbul', 'İstanbul', 'İzmir and İstanbul']) {
      const tokens = tokenizePageSectionSource(`${text}\n\n<D-Block-Release-Pages version="v1.6.0" />\n\nAfter.`)
      expect(tokens.map(token => token.tag)).toEqual(['p', 'release-pages', 'p'])
      expect(tokens[0].content).toBe(text)
      expect(tokens[1].version).toBe('v1.6.0')
      expect(tokens[2].content).toBe('After.')
    }
  })
})

describe('release-pages-model', () => {
  const page = (pagePath, config) => ({
    versionCurrent: true,
    book: 'guide',
    pagePath,
    page: { config: { status: 'done', ...config }, data: { 'en-US': { title: pagePath } } }
  })

  it('counts every version as released when the current docs id is not SemVer', () => {
    const pageEntries = [page('/old', { version: 'v1.0.0' }), page('/fresh', { version: 'v1.4.0' })]

    for (const versions of [
      [{ id: 'latest', current: true, released: true }],
      [{ id: 'v1.x', current: true, released: true }],
      []
    ]) {
      const model = buildReleasePagesModel({ pageEntries, allBooks: sampleBooks, versions })
      expect(model).toMatchObject({ version: 'v1.4.0', isUpcoming: false, totalCount: 1 })
      expect(model.newPages[0].chip.kind).toBe('new')
    }
  })

  it('keeps an older patch released while the current patch is in development', () => {
    const versions = [{ id: 'v1.6.2-dev', current: true, released: false }]

    expect(resolveTargetRelease({ version: 'v1.6.1', versions }).isUpcoming).toBe(false)
    expect(resolveTargetRelease({ version: 'v1.6.2', versions }).isUpcoming).toBe(true)
  })

  it('lists the pending prereleases of the upcoming target, never the ones already out', () => {
    const pageEntries = [
      page('/beta-1', { version: 'v1.6.0-beta.1' }),
      page('/beta-2', { version: 'v1.6.0-beta.2' }),
      page('/beta-2-update', { version: 'v1.0.0', updated: ['v1.6.0-beta.2'] }),
      page('/final', { version: 'v1.6.0' }),
      page('/other-patch', { version: 'v1.6.1-beta.1' })
    ]
    const summarize = (versions) => {
      const model = buildReleasePagesModel({ pageEntries, allBooks: sampleBooks, versions, version: 'v1.6.0' })
      expect(model.isUpcoming).toBe(true)
      return [...model.newPages, ...model.updatedPages].map(item => [item.title, item.chip.kind, item.chip.version])
    }

    expect(summarize([{ id: 'v1.6.0-dev', current: true, released: false }])).toEqual([
      ['/beta-1', 'soon', 'v1.6.0-beta.1'],
      ['/beta-2', 'soon', 'v1.6.0-beta.2'],
      ['/final', 'soon', 'v1.6.0'],
      ['/beta-2-update', 'updating', 'v1.6.0-beta.2']
    ])
    expect(summarize([{ id: 'v1.6.0-beta.1', current: true, released: true }])).toEqual([
      ['/beta-2', 'soon', 'v1.6.0-beta.2'],
      ['/final', 'soon', 'v1.6.0'],
      ['/beta-2-update', 'updating', 'v1.6.0-beta.2']
    ])
  })

  it('leaves out a prerelease of another version, or one newer than the target', () => {
    const list = (released, version, config) => buildReleasePagesModel({
      pageEntries: [page('/page', config), page('/target', { version })],
      allBooks: sampleBooks,
      versions: [{ id: released, current: true, released: true }],
      version
    }).newPages.map(item => item.title)

    expect(list('v1.5.0', 'v1.6.0-beta.1', { version: 'v1.6.0-beta.2' })).toEqual(['/target'])
    expect(list('v1.6.0', 'v1.6.2', { version: 'v1.6.1-beta.1' })).toEqual(['/target'])
    expect(list('v1.5.0', 'v1.7.0', { version: 'v1.6.0-beta.1' })).toEqual(['/target'])
  })

  it('reads the version in development from the selector when the current docs id is a name', () => {
    const versions = [
      { id: 'latest', current: true, released: true },
      { id: 'v3.0.0-dev', released: false },
      { id: 'v2.0.0-dev', released: false }
    ]
    const pageEntries = [page('/old', { version: 'v1.0.0' }), page('/coming', { version: 'v2.0.0' })]

    const model = buildReleasePagesModel({ pageEntries, allBooks: sampleBooks, versions })
    expect(model).toMatchObject({ version: 'v2.0.0', isUpcoming: true, totalCount: 1 })
    expect(model.newPages[0].chip.kind).toBe('soon')
    expect(resolveTargetRelease({ version: 'v1.0.0', versions }).isUpcoming).toBe(false)

    // ? A beta of the target counts as still to come by the same rule
    const beta = buildReleasePagesModel({ pageEntries: [page('/beta', { version: 'v2.0.0-beta.1' })], allBooks: sampleBooks, versions, version: 'v2.0.0' })
    expect(beta.newPages.map(item => item.title)).toEqual(['/beta'])
  })

  it('auto-selects the highest upcoming release and resolves soon/updating chips', () => {
    const versions = [
      { id: 'v1.6.0-beta.1', current: true, released: true },
      { id: 'v1.5.9', released: true }
    ]

    const model = buildReleasePagesModel({
      pageEntries: sampleEntries,
      allBooks: sampleBooks,
      versions,
      locale: 'pt-BR'
    })

    expect(model.version).toBe('v1.6.0')
    expect(model.isUpcoming).toBe(true)
    expect(model.totalCount).toBe(4)
    expect(model.newCount).toBe(2)
    expect(model.updatedCount).toBe(2)
    expect(model.newChipKind).toBe('soon')
    expect(model.updatedChipKind).toBe('updating')

    expect(model.newPages.map(p => [p.title, p.context, p.chip.kind])).toEqual([
      ['Zip', 'ABI / IO / Archives', 'soon'],
      ['Locks (PT)', '', 'soon']
    ])

    expect(model.bookGroups.map(g => [g.id, g.count])).toEqual([
      ['manual', 1],
      ['guide', 1]
    ])
    expect(model.bookGroups[1].items[0]).toMatchObject({
      title: 'Filas',
      to: '/guide/queues/overview/',
      chip: { kind: 'updating', version: 'v1.6.0' }
    })
  })

  it('still picks upcoming releases when branding.versions has a released:false entry of the same minor or no released version at all', () => {
    const devVersions = [
      { id: 'v1.6.0-dev', current: true, released: false },
      { id: 'v1.5.9', released: true }
    ]
    const devEntries = sampleEntries.map(e => ({ ...e, version: e.versionCurrent ? 'v1.6.0-dev' : e.version }))
    const devModel = buildReleasePagesModel({ pageEntries: devEntries, allBooks: sampleBooks, versions: devVersions })

    expect(devModel.version).toBe('v1.6.0')
    expect(devModel.isUpcoming).toBe(true)
    expect(devModel.totalCount).toBe(4)

    // ? No released version at all (brand-new site): still summarizes upcoming pages with soon/updating chips
    const unreleasedOnly = [{ id: 'v1.6.0-dev', current: true, released: false }]
    const firstSiteModel = buildReleasePagesModel({ pageEntries: devEntries, allBooks: sampleBooks, versions: unreleasedOnly })
    expect(firstSiteModel.version).toBe('v1.6.0')
    expect(firstSiteModel.isUpcoming).toBe(true)
    expect(firstSiteModel.newPages[0].chip.kind).toBe('soon')
    expect(firstSiteModel.updatedPages[0].chip.kind).toBe('updating')

    // ? When released === null and currentDocs is ahead of historical pages (e.g.
    //   docsector-reader's own v4.36.0 released:false + v0.x deprecated config),
    //   older explicit/auto versions stay released (new/updated), NOT soon/in development
    const docsectorLikeVersions = [
      { id: 'v4.36.0', current: true, released: false },
      { id: 'v0.x', released: true, status: 'deprecated' }
    ]
    const historicalEntries = [
      {
        version: 'v4.36.0',
        versionCurrent: true,
        book: 'guide',
        pagePath: '/theme',
        page: {
          config: { icon: 'contrast', status: 'done', version: 'v4.16.0' },
          data: { 'en-US': { title: 'Theme' } }
        }
      },
      {
        version: 'v4.36.0',
        versionCurrent: true,
        book: 'guide',
        pagePath: '/routing',
        page: {
          config: { icon: 'route', status: 'done', version: 'v4.5.0', updated: ['v4.16.0'] },
          data: { 'en-US': { title: 'Routing' } }
        }
      }
    ]

    const historicalPinned = buildReleasePagesModel({
      pageEntries: historicalEntries,
      allBooks: sampleBooks,
      versions: docsectorLikeVersions,
      version: 'v4.16.0'
    })
    expect(historicalPinned.version).toBe('v4.16.0')
    expect(historicalPinned.isUpcoming).toBe(false)
    expect(historicalPinned.newChipKind).toBe('new')
    expect(historicalPinned.updatedChipKind).toBe('updated')
    expect(historicalPinned.newPages[0].chip).toMatchObject({ kind: 'new', version: 'v4.16.0' })
    expect(historicalPinned.updatedPages[0].chip).toMatchObject({ kind: 'updated', version: 'v4.16.0' })

    const historicalAuto = buildReleasePagesModel({
      pageEntries: historicalEntries,
      allBooks: sampleBooks,
      versions: docsectorLikeVersions
    })
    expect(historicalAuto.version).toBe('v4.16.0')
    expect(historicalAuto.isUpcoming).toBe(false)

    // Current/future explicit version and prereleases of the same unreleased minor stay upcoming
    expect(resolveTargetRelease({
      version: 'v4.36.0',
      pageEntries: historicalEntries,
      versions: docsectorLikeVersions
    })).toMatchObject({ version: 'v4.36.0', isUpcoming: true })

    const betaUnderDev = buildReleasePagesModel({
      pageEntries: [{
        version: 'v1.6.0-dev',
        versionCurrent: true,
        book: 'guide',
        pagePath: '/beta-page',
        page: {
          config: { status: 'done', version: 'v1.6.0-beta.1' },
          data: { 'en-US': { title: 'Beta Page' } }
        }
      }],
      allBooks: sampleBooks,
      versions: unreleasedOnly
    })
    expect(betaUnderDev.version).toBe('v1.6.0-beta.1')
    expect(betaUnderDev.isUpcoming).toBe(true)
    expect(betaUnderDev.newPages[0].chip).toMatchObject({ kind: 'soon', version: 'v1.6.0-beta.1' })

    // Legacy `status: 'new'` alongside older `version` + newer `updated` must render
    // `updating`/`updated` (never green `new` with version: null) inside Updated groups
    const legacyNewUpdatedEntries = [{
      version: 'v1.6.0-beta.1',
      versionCurrent: true,
      book: 'guide',
      pagePath: '/legacy-new',
      page: {
        config: { status: 'new', version: 'v1.4.0', updated: ['v1.6.0'] },
        data: { 'en-US': { title: 'Legacy New' } }
      }
    }]
    const legacyUpcoming = buildReleasePagesModel({
      pageEntries: legacyNewUpdatedEntries,
      allBooks: sampleBooks,
      versions: [{ id: 'v1.6.0-beta.1', current: true, released: true }]
    })
    expect(legacyUpcoming.updatedPages[0].chip).toMatchObject({ kind: 'updating', version: 'v1.6.0' })

    const legacyReleased = buildReleasePagesModel({
      pageEntries: legacyNewUpdatedEntries.map(e => ({ ...e, version: 'v1.6.0' })),
      allBooks: sampleBooks,
      versions: [{ id: 'v1.6.0', current: true, released: true }]
    })
    expect(legacyReleased.updatedPages[0].chip).toMatchObject({ kind: 'updated', version: 'v1.6.0' })
  })

  it('resolves exact matched chips for pinned older releases, pinned patches, and prerelease-to-final updates', () => {
    const versions = [
      { id: 'v1.6.0-beta.1', current: true, released: true },
      { id: 'v1.5.9', released: true }
    ]

    // 1. Pinned older release v1.5.0: page with updated: ['v1.5.0', 'v1.6.0'] must show updated (v1.5.0), NOT updating (v1.6.0)
    const olderPinned = buildReleasePagesModel({
      pageEntries: sampleEntries,
      allBooks: sampleBooks,
      versions,
      version: 'v1.5.0'
    })
    expect(olderPinned.isUpcoming).toBe(false)
    expect(olderPinned.updatedPages).toHaveLength(1)
    expect(olderPinned.updatedPages[0].chip).toMatchObject({ kind: 'updated', version: 'v1.5.0' })

    // 2. Pinned released patch v1.5.1: must preserve the page's real v1.5.0 update version (not fabricate v1.5.1)
    const patchPinned = buildReleasePagesModel({
      pageEntries: sampleEntries,
      allBooks: sampleBooks,
      versions: [{ id: 'v1.6.0', current: true, released: true }],
      version: 'v1.5.1'
    })
    expect(patchPinned.updatedPages[0].chip).toMatchObject({ kind: 'updated', version: 'v1.5.0' })

    // 3. Prerelease-to-final update: page shipped in v1.6.0-beta.1 and updated in v1.6.0 must show updating (v1.6.0)
    const preToFinalEntries = [{
      version: 'v1.6.0-beta.1',
      versionCurrent: true,
      book: 'guide',
      pagePath: '/beta-feature',
      page: {
        config: { status: 'done', version: 'v1.6.0-beta.1', updated: ['v1.6.0-beta.1', 'v1.6.0'] },
        data: { 'en-US': { title: 'Beta Feature' } }
      }
    }]
    const preToFinal = buildReleasePagesModel({
      pageEntries: preToFinalEntries,
      allBooks: sampleBooks,
      versions
    })
    expect(preToFinal.version).toBe('v1.6.0')
    expect(preToFinal.updatedPages[0].chip).toMatchObject({ kind: 'updating', version: 'v1.6.0' })

    // 4. Unparseable explicit version returns empty instead of silently falling back to auto-detection
    expect(resolveTargetRelease({ version: 'v1.x', pageEntries: sampleEntries, versions })).toMatchObject({
      version: null,
      explicit: true
    })
  })

  it('automatically transitions chips to new/updated once the version is released', () => {
    const versions = [
      { id: 'v1.6.0', current: true, released: true },
      { id: 'v1.5.9', released: true }
    ]

    const releasedEntries = sampleEntries.map(entry => ({
      ...entry,
      version: entry.versionCurrent ? 'v1.6.0' : entry.version
    }))

    const model = buildReleasePagesModel({
      pageEntries: releasedEntries,
      allBooks: sampleBooks,
      versions,
      locale: 'en-US'
    })

    expect(model.version).toBe('v1.6.0')
    expect(model.isUpcoming).toBe(false)
    expect(model.newChipKind).toBe('new')
    expect(model.updatedChipKind).toBe('updated')
    expect(model.newPages.every(p => p.chip.kind === 'new')).toBe(true)
    expect(model.updatedPages.every(p => p.chip.kind === 'updated')).toBe(true)
  })

  it('filters by books attribute and honors explicit pinned version', () => {
    const versions = [{ id: 'v1.6.0-beta.1', current: true, released: true }]
    const target = resolveTargetRelease({ version: 'v1.6.0', pageEntries: sampleEntries, versions })
    expect(target).toMatchObject({ version: 'v1.6.0', isUpcoming: true, explicit: true })

    const model = buildReleasePagesModel({
      pageEntries: sampleEntries,
      allBooks: sampleBooks,
      versions,
      version: 'v1.6.0',
      books: ['guide']
    })

    expect(model.totalCount).toBe(2)
    expect(model.newPages.map(p => p.id)).toEqual(['/guide/locks'])
    expect(model.bookGroups.map(g => g.id)).toEqual(['guide'])
  })
})

describe('useReleasePages reactive runtime & DBlockReleasePages / DPageTokens AST wiring', () => {
  const sfc = (file) => parseSFC(readFileSync(new URL(`../src/components/${file}`, import.meta.url), 'utf-8')).descriptor
  const findAll = (node, pred, acc = []) => {
    if (pred(node)) acc.push(node)
    for (const child of node.children || []) findAll(child, pred, acc)
    return acc
  }
  const bindings = (node) => Object.fromEntries(node.props
    .filter(p => p.type === 7 && p.name === 'bind')
    .map(p => [p.arg?.content, p.exp?.content]))

  const { createApp } = createRenderer({
    insert: (child, parent) => { child.parent = parent; parent.children.push(child) },
    remove: () => {},
    createElement: (tag) => ({ tag, children: [], props: {} }),
    createText: (text) => ({ text }),
    createComment: (text) => ({ comment: text }),
    setText: (node, text) => { node.text = text },
    setElementText: (el, text) => { el.children = [{ text }] },
    parentNode: (node) => node.parent || null,
    nextSibling: () => null,
    patchProp: (el, key, _, next) => { el.props[key] = next }
  })

  const mountReleasePages = ({ initialProps = {}, pageEntries = sampleEntries, versions }) => {
    const props = reactive({ version: '', title: '', subtitle: '', books: [], expanded: null, ...initialProps })
    let api = null

    const i18n = createI18n({
      legacy: false,
      locale: 'en-US',
      messages: {
        'en-US': Hjson.parse(readFileSync(new URL('../src/i18n/languages/en-US.hjson', import.meta.url), 'utf-8'))
      }
    })

    const Probe = defineComponent({
      setup () {
        api = useReleasePages(props, {
          pageEntries,
          allBooks: sampleBooks,
          versions,
          config: { defaultLanguage: 'en-US', languages: [{ code: 'en', value: 'en-US' }, { code: 'pt', value: 'pt-BR' }] }
        })
        return () => null
      }
    })

    const app = createApp(Probe)
    app.use(i18n)
    app.mount({ tag: 'root', children: [], props: {} })
    return { props, api, app }
  }

  it('auto-expands <= 12 updated pages, collapses > 12, honors expanded override, toggles groups, and uses singular/plural subtitles', async () => {
    const versions = [{ id: 'v1.6.0-beta.1', current: true, released: true }]

    // 1. Small release (2 updated <= 12): auto-expanded + plural subtitle
    const small = mountReleasePages({ versions })
    expect(small.api.defaultGroupOpen.value).toBe(true)
    expect(small.api.allGroupsExpanded.value).toBe(true)
    expect(small.api.openGroups.value).toEqual({ manual: true, guide: true })
    expect(small.api.subtitleText.value).toBe('4 documentation pages added or updated for this upcoming release.')

    small.api.toggleGroup('manual')
    expect(small.api.openGroups.value).toEqual({ manual: false, guide: true })
    expect(small.api.allGroupsExpanded.value).toBe(false)

    small.api.toggleAllGroups()
    expect(small.api.openGroups.value).toEqual({ manual: true, guide: true })
    expect(small.api.allGroupsExpanded.value).toBe(true)

    small.api.toggleAllGroups()
    expect(small.api.openGroups.value).toEqual({ manual: false, guide: false })

    // Explicit expanded=false forces collapse even when <= 12
    small.props.expanded = false
    await nextTick()
    expect(small.api.defaultGroupOpen.value).toBe(false)
    expect(small.api.openGroups.value).toEqual({ manual: false, guide: false })

    // 2. Large release (13 updated > 12): auto-collapsed, explicit expanded=true opens all
    const largeEntries = Array.from({ length: 13 }, (_, idx) => ({
      version: 'v1.6.0-beta.1',
      versionCurrent: true,
      book: idx < 7 ? 'manual' : 'guide',
      pagePath: `/p${idx}`,
      page: {
        config: { status: 'done', version: 'v1.0.0', updated: ['v1.6.0'] },
        data: { 'en-US': { title: `Page ${idx}` } }
      }
    }))
    const large = mountReleasePages({ pageEntries: largeEntries, versions })
    expect(large.api.defaultGroupOpen.value).toBe(false)
    expect(large.api.allGroupsExpanded.value).toBe(false)
    expect(large.api.openGroups.value).toEqual({ manual: false, guide: false })

    large.props.expanded = true
    await nextTick()
    expect(large.api.defaultGroupOpen.value).toBe(true)
    expect(large.api.openGroups.value).toEqual({ manual: true, guide: true })

    // 3. Single-page release uses singular subtitle in both upcoming and released modes
    const singleEntry = [sampleEntries[0]]
    const singleUpcoming = mountReleasePages({ pageEntries: singleEntry, versions })
    expect(singleUpcoming.api.subtitleText.value).toBe('1 documentation page added or updated for this upcoming release.')

    const singleReleased = mountReleasePages({
      pageEntries: singleEntry.map(e => ({ ...e, version: 'v1.6.0' })),
      versions: [{ id: 'v1.6.0', current: true, released: true }]
    })
    expect(singleReleased.api.subtitleText.value).toBe('1 documentation page added or updated in this release.')
  })

  it('DBlockReleasePages delegates to useReleasePages, gates on hasPages, and localizes router-links', () => {
    const descriptor = sfc('DBlockReleasePages.vue')
    const script = descriptor.scriptSetup.content
    const ast = descriptor.template.ast

    expect(script).toContain('useReleasePages(props, { pageEntries, allBooks, versions })')

    const card = findAll(ast, n => n.tag === 'q-card')[0]
    expect(card).toBeDefined()
    expect(card.props.some(p => p.type === 7 && p.name === 'if' && p.exp?.content === 'hasPages')).toBe(true)

    const links = findAll(card, n => n.tag === 'router-link')
    expect(links).toHaveLength(2)
    for (const link of links) {
      expect(bindings(link).to).toBe('localizedTo(item.to)')
    }

    const groupBtn = findAll(card, n => n.tag === 'button')[0]
    expect(groupBtn).toBeDefined()
    expect(bindings(groupBtn)['aria-expanded']).toBe("openGroups[group.id] ? 'true' : 'false'")
  })

  it('DPageTokens forwards release-pages props cleanly', () => {
    const ast = sfc('DPageTokens.vue').template.ast
    const block = findAll(ast, n => n.tag === 'd-block-release-pages')[0]
    expect(block).toBeDefined()
    expect(bindings(block)).toEqual({
      version: 'token.version',
      title: 'token.title',
      subtitle: 'token.subtitle',
      books: 'token.books',
      expanded: 'token.expanded'
    })
  })
})

describe('releasePages i18n keys & fallback', () => {
  it.each(['en-US', 'pt-BR'])('ships all releasePages keys and interpolation placeholders for %s', (locale) => {
    const messages = Hjson.parse(readFileSync(new URL(`../src/i18n/languages/${locale}.hjson`, import.meta.url), 'utf-8'))

    expect(messages.releasePages.titleUpcoming).toContain('{version}')
    expect(messages.releasePages.titleReleased).toContain('{version}')
    expect(messages.releasePages.subtitleUpcomingSingle).toContain('{count}')
    expect(messages.releasePages.subtitleUpcoming).toContain('{count}')
    expect(messages.releasePages.subtitleReleasedSingle).toContain('{count}')
    expect(messages.releasePages.subtitleReleased).toContain('{count}')
    for (const key of ['newSectionUpcoming', 'newSectionReleased', 'updatedSectionUpcoming', 'updatedSectionReleased', 'expandAll', 'collapseAll']) {
      expect(typeof messages.releasePages[key]).toBe('string')
      expect(messages.releasePages[key].length).toBeGreaterThan(0)
    }
  })

  it('merges releasePages engine defaults into consumer locales and falls back for third locales', () => {
    const messages = buildMessages({
      langModules: {
        './languages/en-US.hjson': { releasePages: { expandAll: 'Open all' } },
        './languages/es-ES.hjson': {}
      },
      mdModules: {},
      books: {},
      boot: { meta: { 'en-US': {}, 'es-ES': {} } },
      langs: ['en-US', 'es-ES']
    })

    expect(messages['en-US'].releasePages.expandAll).toBe('Open all')
    expect(messages['en-US'].releasePages.titleUpcoming).toContain('{version}')
    expect(messages['es-ES'].releasePages.expandAll).toBe('Expand all')
    expect(messages['es-ES'].releasePages).not.toBe(messages['en-US'].releasePages)
  })
})
