import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ensureSsrScaffold } from '../bin/ssr-scaffold.mjs'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (root, file) => readFileSync(join(root, 'src-ssr', file), 'utf-8')

describe('src-ssr scaffold', () => {
  let projectRoot

  const write = (file, content) => {
    const target = join(projectRoot, 'src-ssr', file)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }

  beforeEach(() => {
    projectRoot = mkdtempSync(join(tmpdir(), 'docsector-ssr-'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(projectRoot, { recursive: true, force: true })
  })

  it('gives a new site a folder that makes Quasar install nothing', () => {
    // ! a package as published, never the working copy with its own node_modules
    const packed = join(projectRoot, 'package')
    for (const file of ['server.js', 'middlewares/render.js', 'package.json']) {
      cpSync(join(packageRoot, 'src-ssr', file), join(packed, 'src-ssr', file))
    }
    ensureSsrScaffold({ projectRoot, packageRoot: packed })

    expect(read(projectRoot, 'server.js')).toBe(read(packageRoot, 'server.js'))
    expect(read(projectRoot, 'middlewares/render.js')).toBe(read(packageRoot, 'middlewares/render.js'))
    // ? Quasar installs when node_modules is missing, and adds a webserver when package.json is
    expect(JSON.parse(read(projectRoot, 'package.json')).dependencies).toEqual({})
    expect(readdirSync(join(projectRoot, 'src-ssr', 'node_modules'))).toEqual([])
  })

  // ! the exact v4 text: today's file with the import path v4 used
  const v4 = (file) => {
    const today = read(packageRoot, file)
    expect(today).toContain("from '#q-app'")
    return today.replace("'#q-app'", "'#q-app/wrappers'")
  }

  it('renews both files v4 wrote and makes Quasar install nothing', () => {
    for (const file of ['server.js', 'middlewares/render.js']) write(file, v4(file))

    ensureSsrScaffold({ projectRoot, packageRoot })

    for (const file of ['server.js', 'middlewares/render.js']) expect(read(projectRoot, file)).toBe(read(packageRoot, file))
    expect(readdirSync(join(projectRoot, 'src-ssr', 'node_modules'))).toEqual([])
  })

  it('renews what v4 wrote and keeps what the site changed', () => {
    write('server.js', v4('server.js'))
    write('middlewares/render.js', `${v4('middlewares/render.js')}// site change\n`)

    ensureSsrScaffold({ projectRoot, packageRoot })

    expect(read(projectRoot, 'server.js')).toBe(read(packageRoot, 'server.js'))
    expect(read(projectRoot, 'middlewares/render.js')).toContain('// site change')
    expect(JSON.parse(read(projectRoot, 'package.json')).dependencies).toEqual({})
  })

  it('keeps the package.json of a site with its own webserver', () => {
    write('package.json', '{"dependencies":{"hono":"4.0.0"}}')
    ensureSsrScaffold({ projectRoot, packageRoot })
    expect(read(projectRoot, 'package.json')).toBe('{"dependencies":{"hono":"4.0.0"}}')
  })

  it('never edits the engine\'s own folder', () => {
    for (const file of ['server.js', 'middlewares/render.js']) write(file, v4(file))
    ensureSsrScaffold({ projectRoot, packageRoot: projectRoot })

    for (const file of ['server.js', 'middlewares/render.js']) expect(read(projectRoot, file)).toBe(v4(file))
    expect(readdirSync(join(projectRoot, 'src-ssr', 'node_modules'))).toEqual([])
  })
})
