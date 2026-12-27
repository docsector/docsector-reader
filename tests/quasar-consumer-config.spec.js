import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { fileURLToPath } from 'url'

import { describe, expect, it, vi } from 'vitest'

import { createQuasarConfig, resolveAliases } from '../src/quasar.factory.js'

const createConsumerProject = () => {
  const projectRoot = mkdtempSync(join(tmpdir(), 'docsector-consumer-config-'))
  const packageDir = join(projectRoot, 'node_modules', '@docsector', 'docsector-reader')

  mkdirSync(packageDir, { recursive: true })
  writeFileSync(join(packageDir, 'package.json'), '{"name":"@docsector/docsector-reader"}')

  return projectRoot
}

describe('consumer Quasar config', () => {
  it('keeps Docsector virtual registry imports out of dependency optimization', () => {
    const projectRoot = createConsumerProject()

    try {
      const config = createQuasarConfig({ projectRoot })
      const viteConf = {}

      config.build.extendViteConf(viteConf)

      expect(viteConf.optimizeDeps.exclude).toEqual(expect.arrayContaining([
        '@docsector/docsector-reader',
        '@docsector/docsector-reader/src/router/index',
        '@docsector/docsector-reader/src/router/routes',
        'node_modules/@docsector/docsector-reader/src/router/index',
        'node_modules/@docsector/docsector-reader/src/router/routes',
        '@/../node_modules/@docsector/docsector-reader/src/router/index',
        '@/../node_modules/@docsector/docsector-reader/src/router/routes',
        '@/../node_modules/@docsector/docsector-reader/src/App.vue',
        'virtual:docsector-books',
        'virtual:docsector-homepage-override',
        'virtual:docsector-code-examples',
        'virtual:docsector-git-dates',
        '@/boot/i18n',
        '@/boot/icons',
        '@/boot/store',
        '@/boot/QZoom',
        '@/boot/hydration'
      ]))
    } finally {
      rmSync(projectRoot, { recursive: true, force: true })
    }
  })

  it('pre-bundles markdown CommonJS plugins used by engine source files', () => {
    const projectRoot = createConsumerProject()

    try {
      const config = createQuasarConfig({ projectRoot })
      const viteConf = {}

      config.build.extendViteConf(viteConf)

      expect(viteConf.optimizeDeps.include).toEqual(expect.arrayContaining([
        'markdown-it',
        'markdown-it-attrs',
        'markdown-it-task-lists',
        'markdown-it-texmath'
      ]))
    } finally {
      rmSync(projectRoot, { recursive: true, force: true })
    }
  })

  it('lets the Dark plugin fall back to the OS theme', () => {
    const projectRoot = createConsumerProject()

    try {
      const config = createQuasarConfig({ projectRoot })

      // ? the fail-safe for when theme-init.js cannot apply the stored preference
      expect(config.framework.config.dark).toBe('auto')
      // ? Dark is auto-installed by Quasar — listing it would be a no-op at best
      expect(config.framework.plugins).not.toContain('Dark')
    } finally {
      rmSync(projectRoot, { recursive: true, force: true })
    }
  })

  it('keeps the theme out of the boot files', () => {
    const projectRoot = createConsumerProject()

    try {
      const config = createQuasarConfig({ projectRoot })

      // ? boot files run after ALL boot chunks load, far too late to beat the
      //   first paint — theme-init.js owns the theme; no theme boot here
      //   (no axios boot either: the engine fetches with the native Fetch API)
      //   `hydration` runs first: it must flag SSR hydration before mount
      expect(config.boot).toEqual(['hydration', 'icons', 'store', 'QZoom', 'i18n'])
    } finally {
      rmSync(projectRoot, { recursive: true, force: true })
    }
  })

  it('injects the pre-paint theme script into index.html', () => {
    const projectRoot = createConsumerProject()

    try {
      const config = createQuasarConfig({ projectRoot })
      const plugin = config.build.vitePlugins.find((entry) => entry?.name === 'docsector-theme-boot')

      expect(plugin).toBeDefined()
      // ? no `apply` key: the script is needed in dev and in build alike
      expect(plugin.apply).toBeUndefined()

      const [tag] = plugin.transformIndexHtml()

      expect(tag.tag).toBe('script')
      expect(tag.injectTo).toBe('body-prepend')
      expect(tag.children).toContain('prefers-color-scheme: dark')
      expect(tag.children).toContain('setting.theme')
    } finally {
      rmSync(projectRoot, { recursive: true, force: true })
    }
  })

  it('points engine imports at the package and content imports at the project', () => {
    const alias = resolveAliases({ projectRoot: '/site', packageRoot: '/pkg', boot: ['analytics', { path: 'x' }] })

    expect(alias).toMatchObject({
      '@/boot': '/pkg/src/boot',
      boot: '/pkg/src/boot',
      components: '/pkg/src/components',
      composables: '/pkg/src/composables',
      css: '/pkg/src/css',
      layouts: '/pkg/src/layouts',
      stores: '/pkg/src/store',
      app: '/site',
      assets: '/site/src/assets',
      pages: '/site/src/pages',
      src: '/site/src',
      '@/boot/analytics': '/site/src/boot/analytics',
      'boot/analytics': '/site/src/boot/analytics'
    })

    // ! Vite takes the first alias that matches: the project's own boot files
    //   come before the engine's folder, and `@` is left for Quasar to append
    const keys = Object.keys(alias)
    expect(keys.indexOf('@/boot/analytics')).toBeLessThan(keys.indexOf('@/boot'))
    expect(keys.indexOf('boot/analytics')).toBeLessThan(keys.indexOf('boot'))
    expect(keys).not.toContain('@')
  })

  it('hands the aliases to Quasar for a site and for the engine itself', () => {
    const projectRoot = createConsumerProject()

    try {
      const packageRoot = join(projectRoot, 'node_modules', '@docsector', 'docsector-reader')
      expect(createQuasarConfig({ projectRoot, boot: ['analytics'] }).build.alias)
        .toEqual(resolveAliases({ projectRoot, packageRoot, boot: ['analytics'] }))
      expect(createQuasarConfig({ projectRoot: '/engine' }).build.alias)
        .toEqual(resolveAliases({ projectRoot: '/engine', packageRoot: '/engine' }))
    } finally {
      rmSync(projectRoot, { recursive: true, force: true })
    }
  })

  it('empties process.env in dev, however the site reads it, and warns about docsector.config.js', () => {
    const projectRoot = createConsumerProject()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dev = { command: 'serve', isSsrBuild: false }
    const build = { command: 'build', isSsrBuild: false }
    const empty = { define: { 'process.env': {} } }

    try {
      const plugin = createQuasarConfig({ projectRoot }).build.vitePlugins.find(entry => entry?.name === 'docsector-process-env')
      const run = (source, context, viteConf = {}) => {
        writeFileSync(join(projectRoot, 'docsector.config.js'), source)
        warn.mockClear()
        return [plugin.config(viteConf, context), warn.mock.calls.length]
      }

      // ? No read in the file itself: it may still sit in a module it imports, or in a page registry
      expect(run("import site from './site.js'", dev)).toEqual([empty, 0])
      expect(run('const environment = process.environment', dev)).toEqual([empty, 0])
      for (const source of [
        'export default { name: process.env.SITE_NAME }',
        'const { SITE_NAME } = process.env',
        'const name = process.env[key]',
        'const name = process?.env?.SITE_NAME'
      ]) {
        expect(run(source, dev)).toEqual([empty, 1])
        // ? Vite empties it in client builds, and the server bundle has the real one
        expect(run(source, build)).toEqual([undefined, 1])
        expect(run(source, { command: 'build', isSsrBuild: true })).toEqual([undefined, 0])
      }

      // ? The site's own values win, with nothing to warn about
      expect(run('const name = process.env.A', dev, { define: { 'process.env': { A: '1' } } })).toEqual([undefined, 0])
      expect(run('const name = process.env.A', dev, { define: { 'process.env.A': '"1"' } })).toEqual([empty, 0])
    } finally {
      warn.mockRestore()
      rmSync(projectRoot, { recursive: true, force: true })
    }
  })

  it('reads no process.env in the engine code the browser runs', () => {
    const engine = fileURLToPath(new URL('../src/', import.meta.url))
    const files = readdirSync(engine, { recursive: true })
      .filter(file => /\.(?:js|vue)$/.test(file))
      // ! These run in Node.js, at build time
      .filter(file => !/^(?:quasar\.factory\.js|page-history[\\/]collect\.js)$/.test(file))

    expect(files.length).toBeGreaterThan(50)
    expect(files.filter(file => /\bprocess\.env\b/.test(readFileSync(join(engine, file), 'utf-8')))).toEqual([])
  })

  it('moves the optimizer hash when a page registry changes, keeping other options', () => {
    const projectRoot = createConsumerProject()
    const pagesDir = join(projectRoot, 'src', 'pages')

    try {
      mkdirSync(pagesDir, { recursive: true })
      const read = (content) => {
        writeFileSync(join(pagesDir, 'guide.index.js'), content)
        const viteConf = { optimizeDeps: { rolldownOptions: { transform: { jsx: 'react', define: { A: '1' } } } } }
        createQuasarConfig({ projectRoot }).build.extendViteConf(viteConf)
        expect(viteConf.optimizeDeps.esbuildOptions).toBeUndefined()
        expect(viteConf.optimizeDeps.rolldownOptions.transform).toMatchObject({ jsx: 'react', define: { A: '1' } })
        return viteConf.optimizeDeps.rolldownOptions.transform.define.__DOCSECTOR_PAGES_HASH__
      }

      const first = read('export default {}')
      expect(first).toMatch(/^"[0-9a-f]{8}"$/)
      expect(read('export default {}')).toBe(first)
      expect(read("export default { '/a': {} }")).not.toBe(first)
    } finally {
      rmSync(projectRoot, { recursive: true, force: true })
    }
  })
})
