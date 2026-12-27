import { EventEmitter } from 'events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQuasarConfig } from '../src/quasar.factory.js'

let projectRoot
let plugin
let server

const page = (name) => join(projectRoot, 'src', 'pages', 'guide', name)
const body = '## Overview\n\nText.\n'

// @ Vite tells the watcher listeners and the plugins about the same change
const change = (file, event = 'change') => {
  server.watcher.emit(event, file)
  return plugin.hotUpdate.handler({ file, type: { add: 'create', change: 'update', unlink: 'delete' }[event] })
}

beforeEach(() => {
  projectRoot = mkdtempSync(join(tmpdir(), 'docsector-restart-'))
  mkdirSync(join(projectRoot, 'src', 'pages', 'guide'), { recursive: true })
  writeFileSync(join(projectRoot, 'src', 'pages', 'guide.index.js'), 'export default {}\n')
  writeFileSync(page('start.overview.en-US.md'), `---\ntitle: Start\n---\n\n${body}`)

  const { build } = createQuasarConfig({ projectRoot })
  plugin = build.vitePlugins.find((entry) => entry?.name === 'docsector-books')
  server = {
    config: { logger: { info: vi.fn() } },
    moduleGraph: { getModuleById: () => undefined },
    restart: vi.fn(),
    watcher: new EventEmitter()
  }
  plugin.configureServer(server)
})

afterEach(() => {
  delete process.env.__DOCSECTOR_FORCE_OPTIMIZE
  rmSync(projectRoot, { recursive: true, force: true })
})

describe('dev server restart on registry changes', () => {
  it('restarts on a page registry change and sends no hot update before it', () => {
    expect(change(join(projectRoot, 'src', 'pages', 'guide.index.js'))).toEqual([])
    expect(server.restart).toHaveBeenCalledTimes(1)
  })

  it('restarts on a frontmatter change and sends no hot update before it', () => {
    writeFileSync(page('start.overview.en-US.md'), `---\ntitle: Renamed\n---\n\n${body}`)

    expect(change(page('start.overview.en-US.md'))).toEqual([])
    expect(server.restart).toHaveBeenCalledTimes(1)
  })

  it('restarts when a page with frontmatter is created or deleted, with no hot update', () => {
    writeFileSync(page('extra.overview.en-US.md'), `---\ntitle: Extra\n---\n\n${body}`)
    expect(change(page('extra.overview.en-US.md'), 'add')).toEqual([])

    rmSync(page('start.overview.en-US.md'))
    expect(change(page('start.overview.en-US.md'), 'unlink')).toEqual([])
    expect(server.restart).toHaveBeenCalledTimes(2)
    // ! After Vite's own plugins, which add modules for a created or deleted file
    expect(plugin.hotUpdate.order).toBe('post')
  })

  it('leaves a body edit to the hot update', () => {
    writeFileSync(page('start.overview.en-US.md'), `---\ntitle: Start\n---\n\n${body}More.\n`)

    expect(change(page('start.overview.en-US.md'))).toBeUndefined()
    expect(server.restart).not.toHaveBeenCalled()
  })

  it('restarts again after a restart that failed', () => {
    const registry = join(projectRoot, 'src', 'pages', 'guide.index.js')

    change(registry)
    change(registry)
    expect(server.restart).toHaveBeenCalledTimes(2)
  })
})
