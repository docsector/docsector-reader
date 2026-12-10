import { readFileSync } from 'node:fs'

import { babelParse, walk } from 'vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

import { list, merge } from '../src/document-headers.js'

const compact = (value) => String(value ?? '').replace(/\s+/g, '')

// : compacted argument lists of every `<object>.<method>(…)` call in `file`
const callsOf = (file, object, method) => {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf-8')
  const calls = []
  walk(babelParse(source, { sourceType: 'module' }), {
    enter (node) {
      if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression' &&
        node.callee.object?.name === object && node.callee.property?.name === method) {
        calls.push(node.arguments.map(argument => compact(source.slice(argument.start, argument.end))))
      }
    }
  })
  return calls
}

describe('DocumentHeaders.list', () => {
  it('adds an exact rule for a single-segment document next to its wildcard', () => {
    expect(list(['guide/getting-started/overview', 'guide/getting-started', 'sponsors/overview', 'sponsors']))
      .toEqual(['/guide/*', '/sponsors', '/sponsors/*', '/', '/index.html'])
  })

  it('keeps one wildcard per book when every document is nested (the pre-standalone output)', () => {
    expect(list(['manual/a/overview', 'manual/a', 'guide/b/overview', 'guide/b/showcase', 'guide/b']))
      .toEqual(['/guide/*', '/manual/*', '/', '/index.html'])
  })

  it('collapses duplicates, ignores blanks and accepts slashes', () => {
    expect(list(['/sponsors/', 'sponsors', '', null, undefined, '/', 'guide/x/overview/']))
      .toEqual(['/guide/*', '/sponsors', '/', '/index.html'])
    expect(list()).toEqual(['/', '/index.html'])
  })
})

describe('both prerenderers write the header rules for every written document', () => {
  it('the SPA meta prerender collects each subpage path and each bare page path', () => {
    expect(callsOf('src/quasar.factory.js', 'DocumentHeaders', 'list')).toEqual([['documentPaths']])
    expect(callsOf('src/quasar.factory.js', 'documentPaths', 'push')).toEqual([['routePath'], ['basePath']])
  })

  it('the SSR prerender passes the bare page paths along with the routes', () => {
    expect(callsOf('bin/ssr-prerender.mjs', 'DocumentHeaders', 'list')).toEqual([
      ['routes.flatMap((route)=>route.basePath?[route.routePath,route.basePath]:[route.routePath])']
    ])
  })

  it('both prerenderers merge into existing _headers blocks instead of appending duplicate path blocks', () => {
    expect(callsOf('src/quasar.factory.js', 'DocumentHeaders', 'merge')).toHaveLength(1)
    expect(callsOf('bin/ssr-prerender.mjs', 'DocumentHeaders', 'merge')).toHaveLength(1)
  })
})

describe('DocumentHeaders.merge', () => {
  it('stacks Link lines onto an existing path block and replaces Cache-Control', () => {
    const existing = [
      '/',
      '  Link: </>; rel="service-doc"',
      '  Cache-Control: no-store',
      '',
      '/version.json',
      '  Cache-Control: no-cache'
    ].join('\n')

    const merged = merge(existing, [
      ['/', [
        '  Link: <https://search.example/ask>; rel="search"; type="text/plain"; title="Search"',
        '  Cache-Control: public, max-age=0, must-revalidate'
      ]],
      ['/guide/*', [
        '  Link: <https://search.example/ask>; rel="search"; type="text/plain"; title="Search"',
        '  Cache-Control: public, max-age=0, must-revalidate'
      ]]
    ])

    expect(merged).toBe([
      '/',
      '  Link: </>; rel="service-doc"',
      '  Link: <https://search.example/ask>; rel="search"; type="text/plain"; title="Search"',
      '  Cache-Control: public, max-age=0, must-revalidate',
      '',
      '/version.json',
      '  Cache-Control: no-cache',
      '',
      '/guide/*',
      '  Link: <https://search.example/ask>; rel="search"; type="text/plain"; title="Search"',
      '  Cache-Control: public, max-age=0, must-revalidate',
      ''
    ].join('\n'))
  })
})
