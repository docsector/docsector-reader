import { readFileSync } from 'node:fs'
import { compileString } from 'sass'
import { babelParse, parse, walk } from 'vue/compiler-sfc'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createQuasarConfig } from '../src/quasar.factory.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf-8')
const compact = (value) => String(value ?? '').replace(/\s+/g, '')

const findAll = (node, predicate, found = []) => {
  if (node.type === 1 && predicate(node)) found.push(node)
  for (const child of node.children || []) findAll(child, predicate, found)
  return found
}

const bindExp = (node, name) => {
  const prop = (node.props || []).find(p => p.type === 7 && p.name === 'bind' && p.arg?.content === name)
  return prop?.exp?.content?.replace(/\s+/g, '')
}

const onExp = (node, name) => {
  const prop = (node.props || []).find(p => p.type === 7 && p.name === 'on' && p.arg?.content === name)
  return prop?.exp?.content?.replace(/\s+/g, '')
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Phase 4 — native document scroll & SSR payload reduction', () => {
  it('uses native document scroll in DPage <q-page> (no 100vh QScrollArea trapping article height), overlay QScrollArea for the right ToC rail, initializes submenuHeight from showSubmenu, and keeps #submenu sticky', () => {
    const { descriptor } = parse(read('../src/components/DPage.vue'))
    const pages = findAll(descriptor.template.ast, n => n.tag === 'q-page')
    expect(pages).toHaveLength(1)
    expect(findAll(pages[0], n => n.tag === 'q-scroll-area')).toEqual([])

    // Right ToC rail uses an overlay <q-scroll-area> so no second native OS scrollbar sits flush beside window scroll
    const tocScrollAreas = findAll(descriptor.template.ast, n => n.tag === 'q-scroll-area' && (n.props || []).some(p => p.name === 'class' && p.value?.content?.includes('d-right-rail__toc-scroll')))
    expect(tocScrollAreas).toHaveLength(1)

    const contentDivs = findAll(descriptor.template.ast, n => n.tag === 'div' && (n.props || []).some(p => p.name === 'class' && p.value?.content?.includes('d-page-content')))
    expect(contentDivs).toHaveLength(1)

    const script = descriptor.scriptSetup.content
    const showSubmenuIdx = script.indexOf('const showSubmenu =')
    const submenuHeightIdx = script.indexOf("const submenuHeight = ref(showSubmenu.value ? '36px' : '0px')")
    expect(showSubmenuIdx).toBeGreaterThan(-1)
    expect(submenuHeightIdx).toBeGreaterThan(showSubmenuIdx)

    const css = compileString(descriptor.styles[0].content, { syntax: 'indented', style: 'compressed' }).css
    expect(css).toMatch(/#submenu\{[^}]*position:sticky/)
  })

  it('keeps raw <pre> and nested blockquote code blocks horizontally scrollable without expanding mobile viewport width', () => {
    const appCss = compileString(read('../src/css/app.sass'), { syntax: 'indented', style: 'compressed' }).css
    expect(appCss).toMatch(/\.content pre\{[^}]*max-width:100%[^}]*overflow-x:auto/)
    expect(appCss).toMatch(/\.content\.overview blockquote[^{]*\{[^}]*max-width:100%[^}]*min-width:0/)
    expect(appCss).toMatch(/\.content\.overview blockquote pre>code[^{]*\{[^}]*display:block[^}]*min-width:100%/)
  })

  it('avoids repeating <q-icon name="link"> SVGs on every rendered source code line', () => {
    const { descriptor } = parse(read('../src/components/DBlockSourceCode.vue'))
    const lineAnchors = findAll(descriptor.template.ast, n => n.tag === 'a' && (n.props || []).some(p => p.name === 'class' && p.value?.content === 'line'))
    expect(lineAnchors).toHaveLength(1)
    expect(findAll(lineAnchors[0], n => n.tag === 'q-icon')).toEqual([])

    const css = compileString(descriptor.styles[0].content, { syntax: 'indented', style: 'compressed' }).css
    expect(css).toContain('.source-code .code .lines a::before')
  })

  it('uses custom <router-link> + lean <a :href="href" class="d-menu-item"> and native <hr> separators in DMenuItem with modifier-key pass-through, dark-mode CSS, and active click interception before navigate', () => {
    const { descriptor } = parse(read('../src/components/DMenuItem.vue'))
    expect(findAll(descriptor.template.ast, n => n.tag === 'q-item')).toEqual([])
    expect(findAll(descriptor.template.ast, n => n.tag === 'q-separator')).toEqual([])

    const topLevelElements = (descriptor.template.ast.children || []).filter(n => n.type === 1)
    const hrIndices = topLevelElements.map((n, idx) => (n.tag === 'hr' ? idx : -1)).filter(idx => idx !== -1)
    const linkIdx = topLevelElements.findIndex(n => n.tag === 'router-link')
    expect(hrIndices).toHaveLength(2)
    expect(hrIndices[0]).toBeLessThan(linkIdx)
    expect(hrIndices[1]).toBeGreaterThan(linkIdx)

    const [topHr, bottomHr] = hrIndices.map(idx => topLevelElements[idx])
    const staticAttr = (node, name) => (node.props || []).find(p => p.type === 6 && p.name === name)?.value?.content
    const dirExp = (node, name) => (node.props || []).find(p => p.type === 7 && p.name === name)?.exp?.content?.replace(/\s+/g, '')

    expect(dirExp(topHr, 'if')).toBe('separators.lineTop')
    expect(bindExp(topHr, 'class')).toBe('menuSeparatorClass(separators.lineTop)')
    expect(dirExp(bottomHr, 'if')).toBe('separators.lineBottom')
    expect(bindExp(bottomHr, 'class')).toBe('menuSeparatorClass(separators.lineBottom)')

    for (const hr of [topHr, bottomHr]) {
      const classes = (staticAttr(hr, 'class') || '').split(/\s+/)
      expect(classes).toEqual(expect.arrayContaining(['q-separator', 'q-separator--horizontal', 'd-menu-separator']))
      expect(staticAttr(hr, 'aria-orientation')).toBe('horizontal')
    }

    const menuItemCss = compileString(descriptor.styles[0].content, { syntax: 'indented', style: 'compressed' }).css
    expect(menuItemCss).toMatch(/body\.body--dark\s+\.d-menu-separator\{[^}]*background:(?:rgba\(255,\s*255,\s*255,\s*0?\.28\)|hsla\(0,\s*0%,\s*100%,\s*0?\.28\))/)

    // Keep header toolbar padding flush on sidebar-less homepages too
    const layoutCss = compileString(parse(read('../src/layouts/DefaultLayout.vue')).descriptor.styles[0].content, { syntax: 'indented', style: 'compressed' }).css
    expect(layoutCss).toMatch(/\.d-header\.d-header--no-sidebar\s+\.q-toolbar\{[^}]*padding:0/)

    const links = findAll(descriptor.template.ast, n => n.tag === 'router-link')
    expect(links).toHaveLength(1)
    expect((links[0].props || []).some(p => p.name === 'custom')).toBe(true)
    const slotProp = (links[0].props || []).find(p => p.type === 7 && p.name === 'slot')
    expect(compact(slotProp?.exp?.content)).toBe('{href,navigate}')

    const anchors = findAll(links[0], n => n.tag === 'a')
    expect(anchors).toHaveLength(1)
    expect(bindExp(anchors[0], 'href')).toBe('href')
    expect(bindExp(anchors[0], 'class')).toContain('q-router-link--active')
    expect(onExp(anchors[0], 'click')).toBe('onMenuItemClick($event,navigate,subitem.path,subpage)')

    // Pin onMenuItemClick body via AST
    const script = descriptor.scriptSetup.content
    const ast = babelParse(script, { sourceType: 'module' })
    let handlerCode = ''
    walk(ast, {
      enter (node) {
        if (node.type === 'VariableDeclarator' && node.id?.name === 'onMenuItemClick') {
          handlerCode = compact(script.slice(node.start, node.end))
        }
      }
    })
    expect(handlerCode).toContain('event.metaKey||event.ctrlKey||event.shiftKey||event.altKey')
    expect(handlerCode).toContain('if(isMenuItemActive(currentPath))')
    expect(handlerCode).toContain('event?.preventDefault?.()')
    expect(handlerCode).toContain('event?.stopPropagation?.()')
    expect(handlerCode).toContain('returnnavigate(event)')
  })

  it('extendViteConf coalesces Vue/Quasar vendor chunks on client builds and skips manualChunks on SSR builds', () => {
    const projectRoot = new URL('..', import.meta.url).pathname
    const userChunks = vi.fn((id) => (id.includes('custom-lib') ? 'vendor-custom' : undefined))
    const cfg = createQuasarConfig({
      projectRoot,
      extendViteConf: (viteConf) => {
        viteConf.build = viteConf.build || {}
        viteConf.build.rollupOptions = { output: { manualChunks: userChunks } }
      }
    })

    // 1. Client build: maps vue/quasar to vendor chunks, leaves lazy libs ungrouped, chains userChunks
    const clientConf = { build: { rollupOptions: { output: {} } } }
    cfg.build.extendViteConf(clientConf, { isClient: true, isServer: false })
    const manualChunks = clientConf.build.rollupOptions.output.manualChunks
    expect(typeof manualChunks).toBe('function')

    expect(manualChunks('/app/node_modules/vue/dist/vue.esm.js')).toBe('vendor-vue')
    expect(manualChunks('/app/node_modules/@vue/runtime-core/index.js')).toBe('vendor-vue')
    expect(manualChunks('/app/node_modules/vue-router/dist/vue-router.mjs')).toBe('vendor-vue')
    expect(manualChunks('/app/node_modules/vuex/dist/vuex.esm.js')).toBe('vendor-vue')
    expect(manualChunks('/app/node_modules/vue-i18n/dist/vue-i18n.mjs')).toBe('vendor-vue')
    expect(manualChunks('/app/node_modules/@intlify/core-base/index.mjs')).toBe('vendor-vue')
    expect(manualChunks('/app/node_modules/quasar/src/components/btn/QBtn.js')).toBe('vendor-quasar')
    expect(manualChunks('/app/node_modules/mermaid/dist/mermaid.mjs')).toBeUndefined()
    expect(manualChunks('/app/node_modules/katex/dist/katex.mjs')).toBeUndefined()
    expect(manualChunks('/app/node_modules/xterm/lib/xterm.js')).toBeUndefined()
    expect(manualChunks('/app/node_modules/prismjs/prism.js')).toBeUndefined()
    expect(manualChunks('/app/node_modules/custom-lib/index.js')).toBe('vendor-custom')

    // 2. SSR build via invoke.isServer: must NOT inject vendor manualChunks
    const ssrConf1 = { build: { rollupOptions: { output: {} } } }
    cfg.build.extendViteConf(ssrConf1, { isClient: false, isServer: true })
    expect(ssrConf1.build.rollupOptions.output.manualChunks).toBe(userChunks)

    // 3. SSR build via viteConf.build.ssr: must NOT inject vendor manualChunks
    const ssrConf2 = { build: { ssr: true, rollupOptions: { output: {} } } }
    cfg.build.extendViteConf(ssrConf2, { isClient: true, isServer: false })
    expect(ssrConf2.build.rollupOptions.output.manualChunks).toBe(userChunks)

    // 4. Consumer object-form manualChunks must be preserved untouched
    const objectChunks = { 'vendor-charts': ['echarts'] }
    const objCfg = createQuasarConfig({
      projectRoot,
      extendViteConf: (viteConf) => {
        viteConf.build = viteConf.build || {}
        viteConf.build.rollupOptions = { output: { manualChunks: objectChunks } }
      }
    })
    const objConf = { build: { rollupOptions: { output: {} } } }
    objCfg.build.extendViteConf(objConf, { isClient: true, isServer: false })
    expect(objConf.build.rollupOptions.output.manualChunks).toBe(objectChunks)
  })

  it('useNavigator subtracts sticky header+submenu height on window scroll and writes extra bottom to document.documentElement', async () => {
    vi.resetModules()
    const setScrollSpy = vi.fn()
    const styleProps = new Map()

    class FakeHTMLElement {
      constructor ({ top = 0, height = 0, dataset = {} } = {}) {
        this._top = top
        this._height = height
        this.dataset = dataset
        this.scrollHeight = 1000
        this.clientHeight = 800
        this.style = {
          setProperty: (k, v) => styleProps.set(k, v),
          removeProperty: (k) => styleProps.delete(k),
          getPropertyValue: (k) => styleProps.get(k) || ''
        }
      }

      closest () { return null }
      getBoundingClientRect () { return { top: this._top, height: this._height } }
    }

    const headerEl = new FakeHTMLElement({ height: 111 })
    const submenuEl = new FakeHTMLElement({ height: 36 })
    const targetEl = new FakeHTMLElement({ top: 647 })
    const docEl = new FakeHTMLElement()
    docEl.scrollHeight = 1000
    docEl.clientHeight = 800

    const fakeWindow = { pageYOffset: 200, innerHeight: 800 }
    const fakeDocument = {
      documentElement: docEl,
      body: { scrollTop: 0, scrollHeight: 1000 },
      createElement: () => ({}),
      querySelector: (sel) => (sel === 'header.q-header' ? headerEl : null),
      getElementById: (id) => {
        if (id === 'submenu') return submenuEl
        if (id === 'install') return targetEl
        return null
      }
    }

    vi.stubGlobal('HTMLElement', FakeHTMLElement)
    vi.stubGlobal('window', fakeWindow)
    vi.stubGlobal('document', fakeDocument)
    vi.doMock('quasar', () => ({
      Platform: { is: { desktop: true } },
      scroll: {
        getScrollTarget: () => fakeDocument.documentElement,
        setVerticalScrollPosition: setScrollSpy
      }
    }))
    vi.doMock('vuex', () => ({
      useStore: () => ({
        state: { page: { anchor: 0, anchors: [], scrolling: true } },
        commit: vi.fn()
      })
    }))
    vi.doMock('vue-router', () => ({
      useRouter: () => ({ push: vi.fn() }),
      useRoute: () => ({ path: '/guide/queues/overview/', hash: '' })
    }))

    try {
      const { default: useNavigator } = await import('../src/composables/useNavigator.js')
      const nav = useNavigator()
      nav.anchor('install', false)

      // offsetTop = (anchorRect.top(647) - stickyOffset(111+36=147)) + scrollTop(200) = 700
      expect(setScrollSpy).toHaveBeenCalledWith(fakeWindow, 700, 300)
      // Extra bottom = offsetTop(700) - (scrollHeight(1000) - clientHeight(800)) = 500px on documentElement
      expect(styleProps.get('--d-anchor-scroll-extra-bottom')).toBe('500px')
    } finally {
      vi.unstubAllGlobals()
      vi.resetModules()
      vi.doUnmock('quasar')
      vi.doUnmock('vuex')
      vi.doUnmock('vue-router')
    }
  })
})
