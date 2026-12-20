import { describe, expect, it } from 'vitest'

import { escapeHtml, resolvePageSeoDescription, resolvePageSeoTitle, sanitizeSsrMeta } from '../src/page-seo.js'

describe('resolvePageSeoTitle', () => {
  const baseRouteMeta = {
    data: {
      'en-US': { title: 'Queues' },
      'pt-BR': { title: 'Filas' }
    },
    meta: {
      description: {
        'en-US': 'Async job queues in Bootgly.',
        'pt-BR': 'Filas assíncronas no Bootgly.'
      }
    }
  }

  it('prefers meta.title (seoTitle) over sidebar data.title without changing sidebar text', () => {
    const routeMeta = {
      ...baseRouteMeta,
      meta: {
        ...baseRouteMeta.meta,
        title: {
          'en-US': 'Async Queues Guide',
          'pt-BR': 'Guia de Filas Assíncronas'
        }
      }
    }

    expect(resolvePageSeoTitle({ routeMeta, locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('Async Queues Guide — Bootgly')
    expect(resolvePageSeoTitle({ routeMeta, locale: 'pt-BR', brandingName: 'Bootgly' }))
      .toBe('Guia de Filas Assíncronas — Bootgly')
  })

  it('auto-qualifies showcase and vs subpage titles when no explicit subpage title exists', () => {
    expect(resolvePageSeoTitle({ routeMeta: baseRouteMeta, subpage: 'overview', locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('Queues — Bootgly')
    expect(resolvePageSeoTitle({ routeMeta: baseRouteMeta, subpage: 'showcase', locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('Queues (Showcase) — Bootgly')
    expect(resolvePageSeoTitle({ routeMeta: baseRouteMeta, subpage: 'showcase', locale: 'pt-BR', brandingName: 'Bootgly' }))
      .toBe('Filas (Demonstração) — Bootgly')
    expect(resolvePageSeoTitle({ routeMeta: baseRouteMeta, subpage: 'vs', locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('Queues (Comparison) — Bootgly')
    expect(resolvePageSeoTitle({ routeMeta: baseRouteMeta, subpage: 'vs', locale: 'pt-BR', brandingName: 'Bootgly' }))
      .toBe('Filas (Comparação) — Bootgly')
  })

  it('prefers explicit subpage frontmatter title/seoTitle over auto-qualification', () => {
    const routeMeta = {
      ...baseRouteMeta,
      subpageMeta: {
        showcase: {
          'en-US': { seoTitle: 'Live Queue Worker Demos' }
        }
      }
    }

    expect(resolvePageSeoTitle({ routeMeta, subpage: 'showcase', locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('Live Queue Worker Demos — Bootgly')
  })

  it('avoids redundant brand suffix when a homepage seoTitle already includes the brand name', () => {
    const homeMeta = {
      data: { 'en-US': { title: 'Home' } },
      meta: {
        title: { 'en-US': 'Bootgly Documentation — High-Performance PHP Framework' }
      }
    }

    expect(resolvePageSeoTitle({ routeMeta: homeMeta, locale: 'en-US', brandingName: 'Bootgly', isHome: true }))
      .toBe('Bootgly Documentation — High-Performance PHP Framework')
  })

  it('does not let a partial en-US meta.title or subpageMeta override clobber localized pt-BR titles', () => {
    const routeMeta = {
      data: {
        'en-US': { title: 'Queues' },
        'pt-BR': { title: 'Filas' }
      },
      meta: {
        title: {
          'en-US': 'Async Queues Guide'
        }
      },
      subpageMeta: {
        showcase: {
          'en-US': { seoTitle: 'Live Queue Worker Demos' }
        }
      }
    }

    expect(resolvePageSeoTitle({ routeMeta, subpage: 'overview', locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('Async Queues Guide — Bootgly')
    expect(resolvePageSeoTitle({ routeMeta, subpage: 'overview', locale: 'pt-BR', brandingName: 'Bootgly' }))
      .toBe('Filas — Bootgly')
    expect(resolvePageSeoTitle({ routeMeta, subpage: 'showcase', locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('Live Queue Worker Demos — Bootgly')
    expect(resolvePageSeoTitle({ routeMeta, subpage: 'showcase', locale: 'pt-BR', brandingName: 'Bootgly' }))
      .toBe('Filas (Demonstração) — Bootgly')
  })
})

describe('resolvePageSeoDescription', () => {
  const baseRouteMeta = {
    data: {
      'en-US': { title: 'Button' },
      'pt-BR': { title: 'Botão' }
    },
    meta: {
      description: {
        'en-US': 'Interactive CLI button component.',
        'pt-BR': 'Componente interativo de botão para CLI.'
      }
    }
  }

  it('auto-qualifies showcase and vs descriptions so they never duplicate overview', () => {
    const overview = resolvePageSeoDescription({ routeMeta: baseRouteMeta, subpage: 'overview', locale: 'en-US', brandingName: 'Bootgly' })
    const showcase = resolvePageSeoDescription({ routeMeta: baseRouteMeta, subpage: 'showcase', locale: 'en-US', brandingName: 'Bootgly' })
    const vs = resolvePageSeoDescription({ routeMeta: baseRouteMeta, subpage: 'vs', locale: 'en-US', brandingName: 'Bootgly' })
    const showcasePt = resolvePageSeoDescription({ routeMeta: baseRouteMeta, subpage: 'showcase', locale: 'pt-BR', brandingName: 'Bootgly' })

    expect(overview).toBe('Interactive CLI button component.')
    expect(showcase).not.toBe(overview)
    expect(showcase).toContain('Interactive showcase')
    expect(vs).not.toBe(overview)
    expect(vs).toContain('Feature comparison')
    expect(showcasePt).toContain('Demonstração interativa')
  })

  it('prefers explicit subpage description over auto-qualification', () => {
    const routeMeta = {
      ...baseRouteMeta,
      subpageMeta: {
        showcase: {
          'en-US': { description: 'Custom button showcase description.' }
        }
      }
    }

    expect(resolvePageSeoDescription({ routeMeta, subpage: 'showcase', locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('Custom button showcase description.')
  })

  it('uses branding.description on homepage instead of "Home — Documentation of Brand"', () => {
    const homeMeta = {
      data: { 'en-US': { title: 'Home' }, 'pt-BR': { title: 'Página inicial' } },
      meta: {}
    }

    expect(resolvePageSeoDescription({
      routeMeta: homeMeta,
      locale: 'en-US',
      brandingName: 'Bootgly',
      brandingDescription: {
        'en-US': 'Official Bootgly PHP Framework documentation.',
        'pt-BR': 'Documentação oficial do Bootgly PHP Framework.'
      },
      isHome: true
    })).toBe('Official Bootgly PHP Framework documentation.')

    expect(resolvePageSeoDescription({
      routeMeta: homeMeta,
      locale: 'en-US',
      brandingName: 'Bootgly',
      isHome: true
    })).toBe('Documentation of Bootgly')
  })

  it('does not let a partial en-US subpageMeta description clobber localized pt-BR descriptions', () => {
    const routeMeta = {
      data: {
        'en-US': { title: 'Button' },
        'pt-BR': { title: 'Botão' }
      },
      meta: {
        description: {
          'en-US': 'Interactive CLI button component.',
          'pt-BR': 'Componente interativo de botão para CLI.'
        }
      },
      subpageMeta: {
        showcase: {
          'en-US': { description: 'English-only showcase override.' }
        }
      }
    }

    expect(resolvePageSeoDescription({ routeMeta, subpage: 'showcase', locale: 'en-US', brandingName: 'Bootgly' }))
      .toBe('English-only showcase override.')
    expect(resolvePageSeoDescription({ routeMeta, subpage: 'showcase', locale: 'pt-BR', brandingName: 'Bootgly' }))
      .toBe('Demonstração interativa e exemplos práticos de Botão. Componente interativo de botão para CLI.')
  })
})

describe('SSR HTML metadata escaping', () => {
  it('escapes HTML/attribute/script breakout characters in escapeHtml and sanitizeSsrMeta', () => {
    const payload = 'Hello </title><script>alert("xss")</script> & \'test\''
    expect(escapeHtml(payload)).toBe('Hello &lt;/title&gt;&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;')

    const sanitized = sanitizeSsrMeta({
      title: payload,
      meta: {
        description: { name: 'description', content: 'A "quoted" </script><img src=x onerror=alert(1)>' }
      },
      link: {
        canonical: { rel: 'canonical', href: 'https://docs.example.com/"onclick="alert(1)' },
        'alternate-en" onload="alert(1)': { rel: 'alternate', hreflang: 'en" onload="alert(1)', href: 'https://docs.example.com/' }
      },
      htmlAttr: {
        lang: 'en-US" onload="alert(1)',
        dir: 'ltr',
        'data-x" onclick="alert(1)': '1'
      }
    })

    expect(sanitized.title).not.toContain('<script>')
    expect(sanitized.title).not.toContain('</title>')
    expect(sanitized.meta.description.content).not.toContain('"')
    expect(sanitized.meta.description.content).not.toContain('</script>')
    expect(sanitized.link.canonical.href).not.toContain('"')
    expect(sanitized.htmlAttr.lang).not.toContain('"')
    expect(Object.keys(sanitized.link).every(k => !/["<> ]/.test(k))).toBe(true)
    expect(Object.keys(sanitized.htmlAttr).every(k => !/["<> ]/.test(k))).toBe(true)

    // Quasar's SSR Meta plugin embeds JSON.stringify(data) inside <script id="qmeta-init">
    const serialized = JSON.stringify(sanitized)
    expect(serialized).not.toContain('</script>')
    expect(serialized).not.toContain('<script>')
  })
})
