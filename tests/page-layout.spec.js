import { describe, expect, it } from 'vitest'

import {
  HOME_PAGE_FULLWIDTH_LAYOUT,
  PAGE_LAYOUT_DEFAULT,
  PAGE_LAYOUT_FULLWIDTH,
  resolveHomePageLayout,
  resolvePageLayout,
  resolveRoutePageLayout
} from '../src/page-layout.js'

describe('page layout resolution', () => {
  it('keeps the default documentation chrome enabled', () => {
    expect(resolvePageLayout()).toEqual({
      mode: PAGE_LAYOUT_DEFAULT,
      sidebar: true,
      submenu: true,
      toc: true,
      footer: true,
      contentWidth: 'contained'
    })
  })

  it('resolves fullwidth into explicit chrome flags', () => {
    expect(resolvePageLayout(PAGE_LAYOUT_FULLWIDTH)).toEqual({
      mode: PAGE_LAYOUT_FULLWIDTH,
      sidebar: false,
      submenu: false,
      toc: false,
      footer: true,
      contentWidth: 'fullwidth'
    })
  })

  it('lets explicit layout flags override a preset', () => {
    expect(resolvePageLayout(PAGE_LAYOUT_FULLWIDTH, { footer: false, toc: true })).toEqual({
      mode: PAGE_LAYOUT_FULLWIDTH,
      sidebar: false,
      submenu: false,
      toc: true,
      footer: false,
      contentWidth: 'fullwidth'
    })
  })

  it('keeps the homepage on the default layout unless it opts into fullwidth', () => {
    expect(resolveHomePageLayout()).toEqual({
      mode: PAGE_LAYOUT_DEFAULT,
      sidebar: true,
      submenu: true,
      toc: true,
      footer: true,
      contentWidth: 'contained'
    })

    expect(resolveRoutePageLayout({
      meta: {
        book: 'home'
      }
    })).toEqual({
      mode: PAGE_LAYOUT_DEFAULT,
      sidebar: true,
      submenu: true,
      toc: true,
      footer: true,
      contentWidth: 'contained'
    })
  })

  it('uses fullwidth without footer when the homepage opts in', () => {
    expect(HOME_PAGE_FULLWIDTH_LAYOUT).toEqual({
      mode: PAGE_LAYOUT_FULLWIDTH,
      sidebar: false,
      submenu: false,
      toc: false,
      footer: false,
      contentWidth: 'fullwidth'
    })

    expect(resolveHomePageLayout({ layout: PAGE_LAYOUT_FULLWIDTH })).toEqual(HOME_PAGE_FULLWIDTH_LAYOUT)
  })

  it('falls back to default for unsupported homepage layout values', () => {
    expect(resolveHomePageLayout({ layout: 'wide' })).toEqual(resolvePageLayout(PAGE_LAYOUT_DEFAULT))
  })

  it('lets homepage layout accept explicit chrome flags such as hiding only the left sidebar', () => {
    expect(resolveHomePageLayout({ layout: { sidebar: false } })).toEqual({
      mode: PAGE_LAYOUT_DEFAULT,
      sidebar: false,
      submenu: true,
      toc: true,
      footer: true,
      contentWidth: 'contained'
    })

    expect(resolveHomePageLayout({ layout: { sidebar: false, contentWidth: 'fullwidth' } })).toEqual({
      mode: PAGE_LAYOUT_DEFAULT,
      sidebar: false,
      submenu: true,
      toc: true,
      footer: true,
      contentWidth: 'fullwidth'
    })

    expect(resolveHomePageLayout({ layout: { mode: PAGE_LAYOUT_FULLWIDTH, toc: true } })).toEqual({
      mode: PAGE_LAYOUT_FULLWIDTH,
      sidebar: false,
      submenu: false,
      toc: true,
      footer: false,
      contentWidth: 'fullwidth'
    })

    // Mode aliases and fullwidth footer opt-in
    expect(resolveHomePageLayout({ layout: { preset: PAGE_LAYOUT_FULLWIDTH, footer: true } })).toEqual({
      mode: PAGE_LAYOUT_FULLWIDTH,
      sidebar: false,
      submenu: false,
      toc: false,
      footer: true,
      contentWidth: 'fullwidth'
    })

    // Null/invalid fields in fullwidth override preserve fullwidth defaults instead of inverting them
    expect(resolveHomePageLayout({
      layout: {
        mode: PAGE_LAYOUT_FULLWIDTH,
        sidebar: null,
        footer: null,
        toc: 'invalid',
        contentWidth: null
      }
    })).toEqual(HOME_PAGE_FULLWIDTH_LAYOUT)

    // Non-string/array/empty inputs fall back safely to default layout
    for (const invalid of [{}, null, [], ['fullwidth'], 42]) {
      expect(resolveHomePageLayout({ layout: invalid })).toEqual(resolvePageLayout(PAGE_LAYOUT_DEFAULT))
    }

    // Round-trip through resolveRoutePageLayout
    expect(resolveRoutePageLayout({
      meta: {
        book: 'home',
        layouts: resolveHomePageLayout({ layout: { sidebar: false } })
      }
    })).toEqual({
      mode: PAGE_LAYOUT_DEFAULT,
      sidebar: false,
      submenu: true,
      toc: true,
      footer: true,
      contentWidth: 'contained'
    })
  })

  it('lets route layouts opt the homepage into fullwidth', () => {
    expect(resolveRoutePageLayout({
      meta: {
        book: 'home',
        layouts: HOME_PAGE_FULLWIDTH_LAYOUT
      }
    })).toEqual(HOME_PAGE_FULLWIDTH_LAYOUT)
  })
})
