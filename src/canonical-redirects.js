/**
 * Docsector Reader — Canonical 301 redirects (Cloudflare Pages middleware + static _redirects)
 *
 * Keeps a single canonical trailing-slash URL per documented route and locale:
 * - Bare page paths (`/guide/queues`, `/guide/queues/`, `/pt/guide/queues`) → 301 `/.../overview/`
 * - Slash-less canonical routes (`/guide/queues/overview`, `/pt`) → 301 with trailing slash
 * - Legacy `.html` twins & `/index.html` & `/home` → 301 canonical trailing-slash URL
 * - Shortcut pages (`config.link.to`) → 301 canonical destination (localized under `/pt/`)
 * - Unknown paths → null (fall through to real HTTP 404 via 404.html)
 *
 * Pure module: no filesystem, no Vue — usable in build plugins, middleware
 * codegen, and unit tests.
 */
import { normalizeLocaleRouting } from './i18n/routing.js'

function trimSlashes (value) {
  return String(value || '').replace(/^\/+|\/+$/g, '')
}

function buildUnprefixedRoutePath (entry, subpage = '') {
  const versionPrefix = trimSlashes(entry?.versionPrefix || '')
  const base = trimSlashes(`${entry?.book || 'manual'}${entry?.pagePath || ''}`)
  const cleanSubpage = trimSlashes(subpage)
  const joined = [versionPrefix, base, cleanSubpage].filter(Boolean).join('/')
  return joined ? `/${joined}` : '/'
}

function stripControlChars (value) {
  const text = String(value || '')
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code > 0x1f && code !== 0x7f) {
      out += text[i]
    }
  }
  return out
}

function normalizeShortcutTarget (rawTarget, versionPrefix = '') {
  const value = stripControlChars(rawTarget).trim()
  if (!value) return '/'
  if (/^https?:\/\//i.test(value)) return value

  const hashIndex = value.indexOf('#')
  const hash = hashIndex >= 0 ? value.slice(hashIndex) : ''
  const withoutHash = hashIndex >= 0 ? value.slice(0, hashIndex) : value
  const queryIndex = withoutHash.indexOf('?')
  const search = queryIndex >= 0 ? withoutHash.slice(queryIndex) : ''
  let pathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash

  // ? Normalize backslashes and collapse leading slashes so `link.to: '//evil.com'`
  //   can never become a protocol-relative open redirect
  pathname = pathname.replace(/\\/g, '/').replace(/^\/+/, '/')
  pathname = pathname.startsWith('/') ? pathname : `/${pathname}`
  const cleanVersion = trimSlashes(versionPrefix)
  if (cleanVersion && pathname !== `/${cleanVersion}` && !pathname.startsWith(`/${cleanVersion}/`)) {
    pathname = `/${cleanVersion}${pathname}`
  }

  if (pathname !== '/' && !pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(pathname)) {
    pathname = `${pathname}/`
  }

  return `${pathname}${search}${hash}`
}

/**
 * Build the compact, prefix-aware canonical redirect table from the books
 * registry and `docsector.config.js`.
 *
 * @param {Object} options
 * @param {Array} [options.pageEntries]
 * @param {Object} [options.config]
 * @returns {{ strategy: string, defaultPrefix: string, prefixes: string[], canonicalRoutes: string[], redirectMap: Record<string, string> }}
 */
export function buildCanonicalRedirectTable ({ pageEntries = [], config = {} } = {}) {
  const routing = normalizeLocaleRouting(config)
  const defaultDescriptor = routing.byLocale.get(routing.defaultLocale)
  const defaultPrefix = defaultDescriptor?.prefix || ''
  const prefixes = [...routing.prefixes]

  const canonicalSet = new Set()
  const redirectMap = {
    '/home': '/'
  }

  // First pass: collect bare page paths so shortcut targets pointing to a bare
  // page path (e.g. `/guide/getting-started/`) resolve in ONE hop to `/overview/`
  const barePagePaths = new Set()
  for (const entry of pageEntries || []) {
    const page = entry?.page
    if (!page || page.config === null || page.config?.status === 'empty') continue
    const linkTarget = typeof page.config?.link?.to === 'string' ? page.config.link.to.trim() : ''
    if (linkTarget.length > 0) continue

    barePagePaths.add(buildUnprefixedRoutePath(entry, ''))
  }

  for (const entry of pageEntries || []) {
    const page = entry?.page
    if (!page || page.config === null || page.config?.status === 'empty') continue

    const barePath = buildUnprefixedRoutePath(entry, '')
    const linkTarget = typeof page.config?.link?.to === 'string' ? page.config.link.to.trim() : ''

    if (linkTarget.length > 0) {
      let target = normalizeShortcutTarget(linkTarget, entry?.versionPrefix || '')
      // ? Collapse shortcut → bare page → overview into a single 301 hop
      if (!/^https?:\/\//i.test(target)) {
        const bareCandidate = target.replace(/[?#].*$/, '').replace(/\/+$/, '')
        if (barePagePaths.has(bareCandidate)) {
          const suffix = target.slice(target.replace(/[?#].*$/, '').length)
          target = `${bareCandidate}/overview/${suffix}`
        }
      }
      redirectMap[barePath] = target
      redirectMap[`${barePath}/overview`] = target
      continue
    }

    const overviewPath = buildUnprefixedRoutePath(entry, 'overview')
    canonicalSet.add(overviewPath)
    redirectMap[barePath] = `${overviewPath}/`

    if (page.config?.subpages?.showcase) {
      canonicalSet.add(buildUnprefixedRoutePath(entry, 'showcase'))
    }
    if (page.config?.subpages?.vs) {
      canonicalSet.add(buildUnprefixedRoutePath(entry, 'vs'))
    }
  }

  return {
    strategy: routing.strategy,
    defaultPrefix,
    prefixes,
    canonicalRoutes: [...canonicalSet].sort(),
    redirectMap
  }
}

function applyLocalePrefix (target, prefix, prefixes) {
  if (!prefix || /^https?:\/\//i.test(target)) {
    return target
  }

  if (target === '/') {
    return `${prefix}/`
  }

  const lowerFirst = target.slice(1).split('/')[0]?.toLowerCase() || ''
  if (prefixes.includes(lowerFirst)) {
    return target
  }

  return `${prefix}${target}`
}

/**
 * Resolve the canonical 301 redirect target for a request pathname, or `null`
 * if the pathname is already canonical or unknown (404).
 *
 * @param {string} pathname
 * @param {{ strategy?: string, defaultPrefix?: string, prefixes?: string[], canonicalRoutes?: string[]|Set<string>, redirectMap?: Record<string, string> }} table
 * @returns {string|null}
 */
export function resolveCanonicalRedirect (pathname, table = {}) {
  if (typeof pathname !== 'string' || pathname === '' || !pathname.startsWith('/')) {
    return null
  }

  // ? Never redirect explicit 404 shell or static non-html files
  if (pathname === '/404.html' || pathname === '/404.md') {
    return null
  }

  const strategy = table.strategy || 'no_prefix'
  const defaultPrefix = table.defaultPrefix || ''
  const prefixes = Array.isArray(table.prefixes) ? table.prefixes : []
  const redirectMap = table.redirectMap || {}
  const canonicalSet = table.canonicalRoutes instanceof Set
    ? table.canonicalRoutes
    : new Set(Array.isArray(table.canonicalRoutes) ? table.canonicalRoutes : [])

  // Collapse repeated slashes inside path for matching
  let normalized = pathname.replace(/\/{2,}/g, '/')
  let strippedHtml = false

  if (normalized.endsWith('/index.html')) {
    normalized = normalized.slice(0, -10) || '/'
    strippedHtml = true
  } else if (normalized.endsWith('.html')) {
    normalized = normalized.slice(0, -5) || '/'
    strippedHtml = true
  }

  // Match optional leading locale prefix segment
  let matchedPrefix = ''
  let unprefixed = normalized
  const segMatch = normalized.match(/^\/([^/]+)(\/.*)?$/)
  if (segMatch) {
    const segLower = segMatch[1].toLowerCase()
    if (prefixes.includes(segLower)) {
      matchedPrefix = `/${segLower}`
      unprefixed = segMatch[2] || '/'
    }
  }

  // Handle locale root (`/`, `/pt`, `/pt/`, `/index.html`, `/pt/index.html`)
  if (unprefixed === '/') {
    if (matchedPrefix) {
      const canonical = `${matchedPrefix}/`
      return pathname === canonical ? null : canonical
    }

    if (strategy === 'prefix' && defaultPrefix) {
      return `${defaultPrefix}/`
    }

    return (pathname === '/' && !strippedHtml) ? null : '/'
  }

  const trimmed = unprefixed.replace(/\/+$/, '') || '/'
  const effectivePrefix = matchedPrefix || (strategy === 'prefix' ? defaultPrefix : '')

  if (Object.hasOwn(redirectMap, trimmed)) {
    const target = applyLocalePrefix(redirectMap[trimmed], effectivePrefix, prefixes)
    return target === pathname ? null : target
  }

  if (canonicalSet.has(trimmed)) {
    const canonical = applyLocalePrefix(`${trimmed}/`, effectivePrefix, prefixes)
    return pathname === canonical ? null : canonical
  }

  // Unknown path — keep real 404
  return null
}

/**
 * Render static `_redirects` rules (Cloudflare Pages / Netlify format) as a
 * fallback for static-only deployments without `_middleware.js`.
 */
export function renderStaticRedirects (table = {}, { maxRules = 1900 } = {}) {
  const strategy = table.strategy || 'no_prefix'
  const defaultPrefix = table.defaultPrefix || ''
  const prefixes = Array.isArray(table.prefixes) ? table.prefixes : []
  const redirectMap = table.redirectMap || {}

  const activePrefixes = strategy === 'prefix'
    ? prefixes.map(seg => `/${seg}`)
    : ['', ...prefixes.map(seg => `/${seg}`)]

  const lines = []
  const seen = new Set()

  const addRule = (from, to) => {
    if (!from || !to || from === to) return
    if (seen.has(from) || lines.length >= maxRules) return
    seen.add(from)
    lines.push(`${from} ${to} 301`)
  }

  if (strategy === 'prefix' && defaultPrefix) {
    addRule('/', `${defaultPrefix}/`)
    addRule('/home', `${defaultPrefix}/`)
  }

  for (const prefix of activePrefixes) {
    for (const [from, rawTo] of Object.entries(redirectMap)) {
      const localizedFrom = prefix ? `${prefix}${from}` : from
      const localizedTo = applyLocalePrefix(rawTo, prefix, prefixes)
      addRule(localizedFrom, localizedTo)
      if (localizedFrom !== '/' && !localizedFrom.endsWith('/')) {
        addRule(`${localizedFrom}/`, localizedTo)
      }
    }
  }

  return lines.length > 0 ? lines.join('\n') + '\n' : ''
}

/**
 * Merge an incoming request query string onto a redirect target while
 * preserving any existing `?query` and `#hash` on the target and rejecting
 * control characters or protocol-relative/backslash open redirects.
 */
export function buildRedirectLocation (target, search = '') {
  if (typeof target !== 'string' || target === '') return '/'
  const cleanTarget = stripControlChars(target).trim()
  if (cleanTarget === '') return '/'
  if (/^https?:\/\//i.test(cleanTarget)) return cleanTarget

  const hashIdx = cleanTarget.indexOf('#')
  const beforeHashRaw = hashIdx === -1 ? cleanTarget : cleanTarget.slice(0, hashIdx)
  const hash = hashIdx === -1 ? '' : cleanTarget.slice(hashIdx)
  const queryIdx = beforeHashRaw.indexOf('?')
  const rawPathname = queryIdx === -1 ? beforeHashRaw : beforeHashRaw.slice(0, queryIdx)
  const existingQuery = queryIdx === -1 ? '' : beforeHashRaw.slice(queryIdx)
  const safePathname = rawPathname.replace(/\\/g, '/').replace(/^\/+/, '/') || '/'
  const beforeHash = `${safePathname.startsWith('/') ? safePathname : `/${safePathname}`}${existingQuery}`

  const cleanSearch = stripControlChars(typeof search === 'string' ? search : '')
  const incoming = cleanSearch.startsWith('?') ? cleanSearch.slice(1) : cleanSearch
  if (!incoming) return `${beforeHash}${hash}`

  const sep = beforeHash.includes('?') ? '&' : '?'

  return `${beforeHash}${sep}${incoming}${hash}`
}

function hasUnsafeHeaderChars (value) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
    const ch = value[i]
    if (ch === '<' || ch === '>' || ch === '\\' || ch === '"') return true
  }
  return false
}

function stripUnsafeHeaderChars (value) {
  const text = String(value || '')
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const ch = text[i]
    if (code > 0x1f && code !== 0x7f && ch !== '<' && ch !== '>' && ch !== '"') {
      out += ch
    }
  }
  return out
}

/**
 * Resolve the canonical HTML URL corresponding to an explicit `/*.md` asset path,
 * used to emit `Link: <<canonical>>; rel="canonical"` alongside `X-Robots-Tag: noindex`.
 *
 * When `canonicalRoutes` is provided (Set or Array of known canonical routes),
 * non-page static `.md` files (e.g. `/SKILL.md`) return `null` instead of a
 * broken canonical pointing to a 404 URL.
 */
export function resolveCanonicalHtmlForMarkdown (pathname, { siteUrl = '', origin = '', config = {}, canonicalRoutes = null } = {}) {
  if (typeof pathname !== 'string' || !pathname.endsWith('.md') || pathname === '/404.md') {
    return null
  }

  // ? Reject Link-header metacharacters, control chars, or backslashes
  if (hasUnsafeHeaderChars(pathname)) {
    return null
  }

  const normalizedPathname = pathname.replace(/\/{2,}/g, '/')
  const routing = normalizeLocaleRouting(config)
  const base = stripUnsafeHeaderChars(siteUrl || origin || '')
    .trim()
    .replace(/\/+$/g, '')
  const withoutExt = normalizedPathname.slice(0, -3)

  let matchedLocale = routing.defaultLocale
  let cleanBase = withoutExt

  for (const loc of routing.locales) {
    const suffix = `.${loc.value}`
    if (withoutExt.toLowerCase().endsWith(suffix.toLowerCase())) {
      matchedLocale = loc.value
      cleanBase = withoutExt.slice(0, -suffix.length)
      break
    }
  }

  const descriptor = routing.byLocale.get(matchedLocale) || routing.byLocale.get(routing.defaultLocale)
  const prefix = descriptor?.prefix || ''

  const normalizedBase = cleanBase
    ? (cleanBase.startsWith('/') ? cleanBase : `/${cleanBase}`).replace(/\/{2,}/g, '/').replace(/\/+$/, '')
    : '/'

  const isHomepage = !normalizedBase || normalizedBase === '/' || normalizedBase.toLowerCase() === '/homepage'
  if (!isHomepage && canonicalRoutes !== null) {
    const routeSet = canonicalRoutes instanceof Set ? canonicalRoutes : new Set(canonicalRoutes)
    if (!routeSet.has(normalizedBase)) {
      return null
    }
  }

  const canonicalPath = isHomepage
    ? (prefix ? `${prefix}/` : '/')
    : `${prefix}${normalizedBase}/`

  return `${base}${canonicalPath}`
}

/**
 * Resolve ordered static `.md` asset candidates for Markdown content negotiation,
 * understanding locale URL prefixes such as `/pt/` and `/pt/guide/queues/overview/`.
 */
export function resolveMarkdownCandidatesForPath (pathname, { queryLang = '', config = {} } = {}) {
  if (typeof pathname !== 'string' || !pathname) return []
  if (pathname.endsWith('.md')) return [pathname]

  const routing = normalizeLocaleRouting(config)
  let clean = pathname.replace(/\/{2,}/g, '/')
  if (clean.endsWith('/index.html')) clean = clean.slice(0, -11) || '/'
  if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1)

  // ? Only accept configured locales from ?lang= — reject arbitrary path fragments
  const validatedQueryLang = typeof queryLang === 'string' && routing.byLocale.has(queryLang)
    ? queryLang
    : ''

  let lang = validatedQueryLang || routing.defaultLocale
  const segMatch = clean.match(/^\/([^/]+)(\/.*)?$/)
  if (segMatch) {
    const descriptor = routing.bySegment.get(segMatch[1].toLowerCase())
    if (descriptor) {
      if (!validatedQueryLang) lang = descriptor.value
      clean = segMatch[2] || '/'
    }
  }

  if (clean === '/' || clean === '') {
    return lang !== routing.defaultLocale
      ? [`/homepage.${lang}.md`, '/homepage.md']
      : [`/homepage.${routing.defaultLocale}.md`, '/homepage.md']
  }

  const base = (clean.endsWith('/overview') || clean.endsWith('/showcase') || clean.endsWith('/vs'))
    ? clean
    : `${clean}/overview`

  return lang !== routing.defaultLocale
    ? [`${base}.${lang}.md`, `${base}.md`]
    : [`${base}.md`, `${base}.${routing.defaultLocale}.md`]
}

