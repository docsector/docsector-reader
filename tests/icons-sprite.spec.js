import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import {
  DEFAULT_ICON_VIEWBOX,
  buildIconsInlineModule,
  buildIconsSprite,
  buildIconsVirtualModule,
  parseQuasarSvg,
  toSpriteSymbolId
} from '../src/icons-sprite.js'
import { createQuasarConfig } from '../src/quasar.factory.js'

describe('icons-sprite builder', () => {
  it('parses Quasar SVG strings, drops only redundant 24x24 fill:none bounding boxes, and preserves styles/transforms/viewBox', () => {
    const simple = parseQuasarSvg('M0 0h24v24H0z@@fill:none;&&M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6z')
    expect(simple).toEqual({
      viewBox: DEFAULT_ICON_VIEWBOX,
      paths: [
        { d: 'M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6z', style: '', transform: '' }
      ]
    })

    const styled = parseQuasarSvg(
      'M0 0 H24 V24 H0 V0 z@@fill:none;fill-rule:evenodd;&&M13,9.5h5v-2h-5V9.5z@@fill-rule:evenodd;@@rotate(45 12 12)|0 0 32 32'
    )
    expect(styled).toEqual({
      viewBox: '0 0 32 32',
      paths: [
        { d: 'M13,9.5h5v-2h-5V9.5z', style: 'fill-rule:evenodd;', transform: 'rotate(45 12 12)' }
      ]
    })

    // Bounding-box guards: stroked, opacity, transformed, and unstyled 24x24 paths stay intact
    expect(parseQuasarSvg('M0 0h24v24H0z@@fill:none;stroke:currentColor;')?.paths).toHaveLength(1)
    expect(parseQuasarSvg('M0 0h24v24H0z@@fill:none;opacity:.1;')?.paths).toHaveLength(1)
    expect(parseQuasarSvg('M0 0h24v24H0z@@fill:none;@@translate(2,2)')?.paths).toHaveLength(1)
    expect(parseQuasarSvg('M0 0h24v24H0z')?.paths).toHaveLength(1)

    // Bounding-box-only or empty input returns null
    expect(parseQuasarSvg('M0 0h24v24H0z@@fill:none;')).toBeNull()
    expect(parseQuasarSvg('')).toBeNull()
    expect(parseQuasarSvg(null)).toBeNull()

    // Linear-time style parsing (no catastrophic regex backtracking / ReDoS)
    const start = performance.now()
    const pathological = parseQuasarSvg(`M0 0h24v24H0z@@${'fill:none  '.repeat(30)}x`)
    const elapsedMs = performance.now() - start
    expect(pathological?.paths).toHaveLength(1)
    expect(elapsedMs).toBeLessThan(100)
  })

  it('derives valid XML NCName and fragment-safe symbol IDs', () => {
    expect(toSpriteSymbolId('home')).toBe('home')
    expect(toSpriteSymbolId('arrow_forward')).toBe('arrow_forward')
    expect(toSpriteSymbolId('3d_rotation')).toBe('i-3d_rotation')
    expect(toSpriteSymbolId('10k')).toBe('i-10k')
    expect(toSpriteSymbolId('bad|id')).toBeNull()
    expect(toSpriteSymbolId('bad#id')).toBeNull()
    expect(toSpriteSymbolId('bad id')).toBeNull()
    expect(toSpriteSymbolId('')).toBeNull()
  })

  it('builds deterministic SVG sprites with XML escaping, multi-path styles/transforms, and empty-map handling', () => {
    expect(buildIconsSprite({})).toEqual({
      svg: '',
      hash: '',
      viewBoxes: {},
      symbolIds: {},
      count: 0
    })

    const defs = {
      home: 'M0 0h24v24H0z@@fill:none;&&M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
      '3d_rotation': 'M1 1h2v2H1z@@fill-rule:evenodd;@@rotate(15)&&M4 4h2v2H4z|0 0 20 20',
      'bad|name': 'M0 0h10v10z',
      escaped: 'M0 0h1"2&3<4>5\x00z@@opacity:.5;'
    }
    const a = buildIconsSprite(defs)
    const b = buildIconsSprite({
      escaped: defs.escaped,
      '3d_rotation': defs['3d_rotation'],
      home: defs.home,
      'bad|name': defs['bad|name']
    })

    expect(a.hash).toMatch(/^[a-f0-9]{8}$/)
    expect(a.hash).toBe(b.hash)
    expect(a.svg).toBe(b.svg)
    expect(a.count).toBe(3)
    expect(a.symbolIds).toEqual({
      '3d_rotation': 'i-3d_rotation',
      escaped: 'escaped',
      home: 'home'
    })
    expect(a.svg).toContain('<symbol id="i-3d_rotation" viewBox="0 0 20 20"><path d="M1 1h2v2H1z" style="fill-rule:evenodd;" transform="rotate(15)"/><path d="M4 4h2v2H4z"/></symbol>')
    expect(a.svg).toContain('<symbol id="escaped" viewBox="0 0 24 24"><path d="M0 0h1&quot;2&amp;3&lt;4&gt;5z" style="opacity:.5;"/></symbol>')
    expect(a.svg).not.toContain('M0 0h24v24H0z')
    expect(a.svg).not.toContain('bad|name')
  })

  it('emits Quasar svguse and inline fallback virtual modules cleanly', () => {
    expect(buildIconsVirtualModule({ spriteUrl: '', viewBoxes: { home: '0 0 24 24' } }))
      .toContain('export default Object.create(null)')
    expect(buildIconsVirtualModule({ spriteUrl: '/assets/icons.1234abcd.svg', viewBoxes: {} }))
      .toContain('export default Object.create(null)')

    const src = buildIconsVirtualModule({
      spriteUrl: '/assets/icons.1234abcd.svg',
      viewBoxes: {
        home: '0 0 24 24',
        '3d_rotation': '0 0 32 32'
      },
      symbolIds: {
        home: 'home',
        '3d_rotation': 'i-3d_rotation'
      }
    })

    expect(src).toContain('export const iconsSpriteUrl = "/assets/icons.1234abcd.svg"')
    expect(src).toContain('Object.assign(Object.create(null), {')
    expect(src).toContain('"home": "svguse:/assets/icons.1234abcd.svg#home"')
    expect(src).toContain('"3d_rotation": "svguse:/assets/icons.1234abcd.svg#i-3d_rotation|0 0 32 32"')

    const inlineSrc = buildIconsInlineModule({ home: 'M10 20v-6h4v6z' })
    expect(inlineSrc).toContain("export const iconsSpriteUrl = ''")
    expect(inlineSrc).toContain('"home": "M10 20v-6h4v6z"')
    expect(buildIconsInlineModule({})).toContain('export default Object.create(null)')
  })

  it('docsector-icons Vite plugin handles client/SSR parity, multi-word icons, custom base/assetsDir, cross-origin fallback, and dev middleware guards', async () => {
    const projectRoot = new URL('..', import.meta.url).pathname
    const cfg = createQuasarConfig({ projectRoot })
    const plugin = cfg.build.vitePlugins.find(p => p?.name === 'docsector-icons')
    expect(plugin).toBeTruthy()

    const resolvedId = plugin.resolveId('virtual:docsector-icons')
    expect(resolvedId).toBe('\0virtual:docsector-icons')

    // 1. Client build: emits single sprite asset, includes multi-word icons
    plugin.configResolved({ command: 'build', base: '/', build: { ssr: false } })
    const clientMod = await plugin.load(resolvedId)
    const urlMatch = clientMod.match(/export const iconsSpriteUrl = "(\/assets\/icons\.[a-f0-9]{8}\.svg)"/)
    expect(urlMatch).toBeTruthy()
    const spriteUrl = urlMatch[1]
    expect(clientMod).toContain(`"home": "svguse:${spriteUrl}#home"`)
    expect(clientMod).toContain(`"arrow_forward": "svguse:${spriteUrl}#arrow_forward"`)
    expect(clientMod).toContain(`"history": "svguse:${spriteUrl}#history"`)
    expect(clientMod).toContain(`"new_releases": "svguse:${spriteUrl}#new_releases"`)
    expect(clientMod).toContain(`"expand_more": "svguse:${spriteUrl}#expand_more"`)
    expect(clientMod).toContain(`"open_in_new": "svguse:${spriteUrl}#open_in_new"`)

    const emitFile = vi.fn()
    await plugin.generateBundle.call({ emitFile })
    expect(emitFile).toHaveBeenCalledTimes(1)
    const emitted = emitFile.mock.calls[0][0]
    expect(emitted.type).toBe('asset')
    expect(`/${emitted.fileName}`).toBe(spriteUrl)
    expect(emitted.source).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg">/)
    expect(emitted.source).toContain('<symbol id="home"')
    expect(emitted.source).toContain('<symbol id="arrow_forward"')
    expect(emitted.source).toContain('<symbol id="history"')
    expect(emitted.source).toContain('<symbol id="new_releases"')
    expect(emitted.source).toContain('<symbol id="expand_more"')
    expect(emitted.source).toContain('<symbol id="open_in_new"')

    // 2. Fresh SSR plugin instance produces identical virtual module URL and skips asset emission
    const ssrPlugin = createQuasarConfig({ projectRoot }).build.vitePlugins.find(p => p?.name === 'docsector-icons')
    ssrPlugin.configResolved({ command: 'build', base: '/', build: { ssr: true } })
    const ssrMod = await ssrPlugin.load(resolvedId)
    expect(ssrMod).toBe(clientMod)

    const ssrEmitFile = vi.fn()
    await ssrPlugin.generateBundle.call({ emitFile: ssrEmitFile })
    expect(ssrEmitFile).not.toHaveBeenCalled()

    // 3. Relative base ('./') normalizes to root-relative '/', trailing-slash base ('/docs/') avoids '//'
    plugin.configResolved({ command: 'build', base: './', build: { ssr: false } })
    const relMod = await plugin.load(resolvedId)
    expect(relMod).toContain(`export const iconsSpriteUrl = "${spriteUrl}"`)

    plugin.configResolved({ command: 'build', base: '/docs/', build: { ssr: false } })
    const subBaseMod = await plugin.load(resolvedId)
    expect(subBaseMod).toContain(`export const iconsSpriteUrl = "/docs${spriteUrl}"`)
    expect(subBaseMod).toContain(`"home": "svguse:/docs${spriteUrl}#home"`)

    // 4. Custom build.assetsDir is respected
    plugin.configResolved({ command: 'build', base: '/', build: { ssr: false, assetsDir: 'static' } })
    const staticMod = await plugin.load(resolvedId)
    expect(staticMod).toMatch(/export const iconsSpriteUrl = "\/static\/icons\.[a-f0-9]{8}\.svg"/)
    const staticEmit = vi.fn()
    await plugin.generateBundle.call({ emitFile: staticEmit })
    expect(staticEmit.mock.calls[0][0].fileName).toMatch(/^static\/icons\.[a-f0-9]{8}\.svg$/)

    // 5. Cross-origin CDN base falls back to inline SVG definitions and skips sprite emission
    plugin.configResolved({ command: 'build', base: 'https://cdn.example.com/docs/', build: { ssr: false } })
    const cdnMod = await plugin.load(resolvedId)
    expect(cdnMod).toContain("export const iconsSpriteUrl = ''")
    expect(cdnMod).not.toContain('svguse:')
    expect(cdnMod).toContain('"home": "M')
    const cdnEmit = vi.fn()
    await plugin.generateBundle.call({ emitFile: cdnEmit })
    expect(cdnEmit).not.toHaveBeenCalled()

    // 6. Dev server middleware: pass-through non-matching URLs, serve under custom base, HEAD, headers, and no serve emit
    plugin.configResolved({ command: 'serve', base: '/docs/', build: { ssr: false } })
    const serveEmit = vi.fn()
    await plugin.generateBundle.call({ emitFile: serveEmit })
    expect(serveEmit).not.toHaveBeenCalled()

    let middleware = null
    plugin.configureServer({
      middlewares: { use: (fn) => { middleware = fn } }
    })
    expect(typeof middleware).toBe('function')

    const makeRes = () => {
      const headers = {}
      return {
        headers,
        statusCode: 0,
        ended: false,
        body: '',
        setHeader (k, v) { headers[k.toLowerCase()] = v },
        end (body = '') { this.ended = true; this.body = body }
      }
    }

    // Non-matching requests pass straight to next() without touching res
    for (const req of [
      { method: 'GET', url: '/' },
      { method: 'GET', url: '/assets/app.js' },
      { method: 'GET', url: '/assets/icons.00000000.svg' },
      { method: 'POST', url: spriteUrl },
      {}
    ]) {
      const res = makeRes()
      const next = vi.fn()
      await middleware(req, res, next)
      expect(next).toHaveBeenCalledTimes(1)
      expect(res.ended).toBe(false)
    }

    // Matching prefixed path in dev
    const hitRes = makeRes()
    const hitNext = vi.fn()
    await middleware({ method: 'GET', url: `/docs${spriteUrl}?t=123` }, hitRes, hitNext)
    expect(hitNext).not.toHaveBeenCalled()
    expect(hitRes.statusCode).toBe(200)
    expect(hitRes.headers['content-type']).toBe('image/svg+xml; charset=utf-8')
    expect(hitRes.headers['cache-control']).toBe('no-cache')
    expect(hitRes.headers['x-content-type-options']).toBe('nosniff')
    expect(hitRes.body).toBe(emitted.source)

    // HEAD request returns 200 with empty body
    const headRes = makeRes()
    await middleware({ method: 'HEAD', url: spriteUrl }, headRes, vi.fn())
    expect(headRes.statusCode).toBe(200)
    expect(headRes.body).toBe('')
  })

  it('resolves icons.include via fallback loader on a consumer project and refreshes sprite after dev restart', async () => {
    const tmpConsumer = mkdtempSync(join(tmpdir(), 'docsector-icons-consumer-'))
    try {
      mkdirSync(join(tmpConsumer, 'src', 'pages'), { recursive: true })
      writeFileSync(join(tmpConsumer, 'package.json'), JSON.stringify({ name: 'consumer-fixture' }))
      writeFileSync(
        join(tmpConsumer, 'docsector.config.js'),
        'export default { icons: { include: ["rocket_launch"] } }\n'
      )

      const plugin = createQuasarConfig({ projectRoot: tmpConsumer }).build.vitePlugins.find(p => p?.name === 'docsector-icons')
      const resolvedId = plugin.resolveId('virtual:docsector-icons')

      plugin.configResolved({ command: 'serve', base: '/', build: { ssr: false } })
      const firstMod = await plugin.load(resolvedId)
      expect(firstMod).toContain('"rocket_launch": "svguse:')
      expect(firstMod).not.toContain('"sailing":')

      // Simulate adding a new page icon and Vite server.restart() re-running configResolved
      writeFileSync(join(tmpConsumer, 'src', 'pages', 'extra.index.js'), "export default { icon: 'sailing' }\n")
      plugin.configResolved({ command: 'serve', base: '/', build: { ssr: false } })
      const secondMod = await plugin.load(resolvedId)
      expect(secondMod).toContain('"sailing": "svguse:')
      expect(secondMod).not.toBe(firstMod)
    } finally {
      rmSync(tmpConsumer, { recursive: true, force: true })
    }
  })

  it('boot/icons registers $q.iconMapFn returning svguse values and ignores Object.prototype keys', async () => {
    vi.doMock('virtual:docsector-icons', () => ({
      default: {
        home: 'svguse:/assets/icons.1234abcd.svg#home'
      }
    }))
    try {
      const { default: iconsBoot } = await import('../src/boot/icons.js')
      const $q = {}
      iconsBoot({ app: { config: { globalProperties: { $q } } } })
      expect(typeof $q.iconMapFn).toBe('function')
      expect($q.iconMapFn('home')).toEqual({ icon: 'svguse:/assets/icons.1234abcd.svg#home' })
      expect($q.iconMapFn('unknown_icon')).toBeUndefined()
      expect($q.iconMapFn('toString')).toBeUndefined()
      expect($q.iconMapFn('constructor')).toBeUndefined()
      expect($q.iconMapFn('__proto__')).toBeUndefined()
    } finally {
      vi.doUnmock('virtual:docsector-icons')
      vi.resetModules()
    }
  })

  it('boot/icons warns about a missing name in dev, never about an icon Quasar draws itself', async () => {
    vi.doMock('virtual:docsector-icons', () => ({ default: {} }))
    vi.stubEnv('QUASAR_DEV', '1')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { default: iconsBoot } = await import('../src/boot/icons.js')
      const $q = {}
      iconsBoot({ app: { config: { globalProperties: { $q } } } })
      $q.iconMapFn('M0 0h24v24H0z@@fill:none;&&M7 10l5 5 5-5z')
      $q.iconMapFn('img:/images/logo.png')
      expect(warn).not.toHaveBeenCalled()
      $q.iconMapFn('unknown_icon')
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
      vi.unstubAllEnvs()
      vi.doUnmock('virtual:docsector-icons')
      vi.resetModules()
    }
  })
})
