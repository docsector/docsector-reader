function escapeXml (value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function normalizeBaseUrl (siteUrl) {
  return String(siteUrl || '').replace(/\/+$/g, '')
}

function normalizeLocalUrl (value) {
  const path = String(value || '').trim()
  if (!path || path === '/') return '/'
  if (/^https?:\/\//i.test(path)) return path
  return `/${path.replace(/^\/+/, '')}`
}

function resolveSitemapUrl (path, siteUrl) {
  const localUrl = normalizeLocalUrl(path)
  if (/^https?:\/\//i.test(localUrl)) return localUrl

  const baseUrl = normalizeBaseUrl(siteUrl)
  return baseUrl ? `${baseUrl}${localUrl}` : localUrl
}

// The router and prerender treat `<route>/` as the canonical URL (the bare path
// redirects to `<route>/overview/`), so the sitemap must list that same form —
// a no-slash entry points at a URL the host redirects, which Search Console
// reports as "Page with redirect" and refuses to index. The root, query/hash
// URLs and file-like paths (a dot in the last segment, e.g. `sitemap.xml`) are
// left untouched.
function ensureTrailingSlash (path) {
  const raw = String(path || '').trim()
  if (!raw || raw === '/' || /[?#]/.test(raw) || raw.endsWith('/')) return raw

  const lastSegment = raw.split('/').pop() || ''
  if (lastSegment.includes('.')) return raw

  return `${raw}/`
}

function normalizeSitemapIdentity (value) {
  const normalized = normalizeLocalUrl(String(value || '').trim())
  if (!/^https?:\/\//i.test(normalized)) return normalized.toLowerCase()

  try {
    const url = new URL(normalized)
    return `${url.pathname}${url.search}`.toLowerCase()
  } catch {
    return normalized.toLowerCase()
  }
}

function normalizeSitemapEntry (entry) {
  if (typeof entry === 'string') return { path: entry }
  return entry && typeof entry === 'object' ? entry : null
}

function normalizeAlternates (alternates, siteUrl) {
  if (!Array.isArray(alternates) || alternates.length === 0) return []

  return alternates
    .filter(item => item && typeof item.hreflang === 'string' && item.hreflang.trim() !== '' && (item.href || item.path))
    .map(item => ({
      hreflang: item.hreflang.trim(),
      href: item.href
        ? String(item.href).trim()
        : resolveSitemapUrl(ensureTrailingSlash(item.path), siteUrl)
    }))
}

export function createSitemap ({ entries = [], siteUrl = '', generatedAt = new Date().toISOString() } = {}) {
  const fallbackLastmod = generatedAt ? String(generatedAt).slice(0, 10) : ''
  const normalizedEntries = (Array.isArray(entries) ? entries : [])
    .map(normalizeSitemapEntry)
    .filter(entry => entry?.path)
    .map(entry => ({
      ...entry,
      _alternates: normalizeAlternates(entry.alternates, siteUrl)
    }))

  const hasAlternates = normalizedEntries.some(entry => entry._alternates.length > 0)
  const urlsetOpen = hasAlternates
    ? '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'
    : '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'

  const urls = normalizedEntries
    .map(entry => {
      const lastmod = entry.lastmod ? String(entry.lastmod).slice(0, 10) : fallbackLastmod
      const lines = [
        '  <url>',
        `    <loc>${escapeXml(resolveSitemapUrl(ensureTrailingSlash(entry.path), siteUrl))}</loc>`
      ]

      if (lastmod) {
        lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`)
      }

      for (const alt of entry._alternates) {
        lines.push(`    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.hreflang)}" href="${escapeXml(alt.href)}"/>`)
      }

      if (entry.changefreq) {
        lines.push(`    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`)
      }

      if (entry.priority !== undefined && entry.priority !== null) {
        lines.push(`    <priority>${escapeXml(entry.priority)}</priority>`)
      }

      lines.push('  </url>')
      return lines.join('\n')
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n${urlsetOpen}\n${urls ? `${urls}\n` : ''}</urlset>\n`
}

export function appendSitemapsToRobots (robotsContent, { sitemaps = [], siteUrl = '' } = {}) {
  const input = typeof robotsContent === 'string' && robotsContent.trim()
    ? robotsContent
    : 'User-agent: *\nAllow: /\n'

  const bodyLines = []
  const existingSitemaps = []

  for (const line of input.replace(/\r\n/g, '\n').split('\n')) {
    const sitemap = line.match(/^\s*Sitemap\s*:\s*(.+?)\s*$/i)?.[1]
    if (sitemap) {
      existingSitemaps.push(sitemap)
      continue
    }

    bodyLines.push(line)
  }

  const seenIdentities = new Set()
  const normalizedSitemaps = [
    ...(Array.isArray(sitemaps) ? sitemaps : [sitemaps]),
    ...existingSitemaps
  ]
    .filter(Boolean)
    .map(sitemap => resolveSitemapUrl(sitemap, siteUrl))
    .filter(sitemap => {
      const identity = normalizeSitemapIdentity(sitemap)
      if (seenIdentities.has(identity)) return false
      seenIdentities.add(identity)
      return true
    })

  if (normalizedSitemaps.length === 0) return input

  const body = bodyLines.join('\n').replace(/\s+$/g, '')
  const sitemapLines = normalizedSitemaps.map(sitemap => `Sitemap: ${sitemap}`)

  return `${body}\n\n${sitemapLines.join('\n')}\n`
}
