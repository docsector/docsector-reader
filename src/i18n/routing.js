/**
 * Docsector Reader — Pure URL-based i18n routing helpers
 *
 * Strategy:
 * - 'prefix_except_default' (default when >1 locale): default language lives at
 *   the root (`/guide/...`), secondary languages live under `/<code|prefix>/...`
 *   (`/pt/guide/...`).
 * - 'prefix': every configured language lives under `/<code|prefix>/...`.
 * - 'no_prefix': legacy single-URL mode (default when <=1 locale or opted out).
 *
 * Pure module: no Vue, no DOM, no Quasar imports — usable in Vite plugins,
 * Node SSR prerender, router, components, and unit tests.
 */

const VALID_STRATEGIES = new Set(['prefix_except_default', 'prefix', 'no_prefix'])

const RTL_PRIMARY_LANGS = new Set(['ar', 'dv', 'fa', 'he', 'iw', 'ps', 'sd', 'ug', 'ur', 'yi'])

// ! Non-document root prefixes and static file endpoints that must NEVER be
//   prefixed with a locale segment when rewriting internal Markdown/UI links.
const NON_DOC_ROOT_SEGMENTS = new Set([
  '.well-known',
  'assets',
  'assistant',
  'favicon.ico',
  'feedback',
  'fonts',
  'icons',
  'images',
  'llms-full.txt',
  'llms.txt',
  'mcp',
  'robots.txt',
  'sitemap.xml',
  'version.json',
  'wasm'
])

const STATIC_FILE_EXTENSION_RE = /\.(?:avif|cjs|css|eot|gif|html?|ico|jpe?g|js|json|map|md|mjs|mp3|mp4|pdf|png|svg|tar|gz|ttf|txt|wasm|wav|webm|webp|woff2?|xml|zip)$/i

function sanitizeSegment (value) {
  return String(value || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase()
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

function splitUrlParts (input) {
  // ? Strip ASCII control characters and normalize backslashes so inputs like
  //   `/pt/\evil.com` or `/pt//evil.com` can never become open redirects
  const raw = stripControlChars(input).trim()
  if (raw === '') {
    return { pathname: '/', search: '', hash: '' }
  }

  let working = raw
  let hash = ''
  const hashIndex = working.indexOf('#')
  if (hashIndex >= 0) {
    hash = working.slice(hashIndex)
    working = working.slice(0, hashIndex)
  }

  let search = ''
  const queryIndex = working.indexOf('?')
  if (queryIndex >= 0) {
    search = working.slice(queryIndex)
    working = working.slice(0, queryIndex)
  }

  // ? Accept full http(s) URLs gracefully by extracting pathname
  if (/^https?:\/\//i.test(working)) {
    try {
      working = new URL(working).pathname
    } catch {
      working = '/'
    }
  }

  working = working.replace(/\\/g, '/').replace(/^\/+/, '/')

  const pathname = working === ''
    ? '/'
    : (working.startsWith('/') ? working : `/${working}`)

  return { pathname, search, hash }
}

function primarySubtag (localeValue) {
  return String(localeValue || '')
    .trim()
    .split(/[-_]/)[0]
    .toLowerCase()
}

function toOgLocale (localeValue) {
  return String(localeValue || '').trim().replace(/-/g, '_')
}

function normalizeStrategy (rawStrategy, localeCount) {
  if (typeof rawStrategy === 'string' && VALID_STRATEGIES.has(rawStrategy)) {
    return rawStrategy
  }

  return localeCount > 1 ? 'prefix_except_default' : 'no_prefix'
}

/**
 * Normalize locale routing metadata from `docsector.config.js`.
 *
 * @param {Object} [config]
 * @returns {Object} Normalized locale routing descriptor
 */
export function normalizeLocaleRouting (config = {}) {
  const rawLanguages = Array.isArray(config?.languages) ? config.languages : []
  const fallbackDefault = typeof config?.defaultLanguage === 'string' && config.defaultLanguage.trim() !== ''
    ? config.defaultLanguage.trim()
    : 'en-US'

  const rawEntries = []
  const seenValues = new Set()

  for (const item of rawLanguages) {
    const value = typeof item === 'string'
      ? item.trim()
      : (typeof item?.value === 'string' ? item.value.trim() : '')
    if (!value || seenValues.has(value)) {
      continue
    }

    seenValues.add(value)
    rawEntries.push(typeof item === 'object' && item !== null ? { ...item, value } : { value })
  }

  if (rawEntries.length === 0) {
    rawEntries.push({ value: fallbackDefault })
    seenValues.add(fallbackDefault)
  }

  const defaultLocale = seenValues.has(fallbackDefault)
    ? fallbackDefault
    : rawEntries[0].value

  const strategy = normalizeStrategy(config?.i18n?.strategy, rawEntries.length)

  // ? Detect primary-subtag collisions (e.g. 'pt-BR' and 'pt-PT' without
  //   explicit code/prefix) so each locale still gets a unique URL segment.
  const primaryCounts = new Map()
  for (const entry of rawEntries) {
    const explicit = sanitizeSegment(entry.prefix ?? entry.code)
    if (!explicit) {
      const primary = primarySubtag(entry.value)
      primaryCounts.set(primary, (primaryCounts.get(primary) || 0) + 1)
    }
  }

  const usedSegments = new Set()
  const locales = []
  const byLocale = new Map()
  const bySegment = new Map()
  const prefixes = []

  for (const entry of rawEntries) {
    const value = entry.value
    const isDefault = value === defaultLocale
    const primary = primarySubtag(value)
    const explicitCode = sanitizeSegment(entry.prefix ?? entry.code)

    let code = explicitCode || (primaryCounts.get(primary) > 1 ? value.toLowerCase() : primary)
    if (!code) {
      code = value.toLowerCase()
    }
    if (usedSegments.has(code)) {
      code = value.toLowerCase()
    }
    usedSegments.add(code)

    const hasPrefix = strategy === 'prefix' || (strategy === 'prefix_except_default' && !isDefault)
    const segment = hasPrefix ? code : ''
    const prefix = hasPrefix ? `/${segment}` : ''
    const dir = (entry.dir === 'rtl' || entry.dir === 'ltr')
      ? entry.dir
      : (RTL_PRIMARY_LANGS.has(primary) ? 'rtl' : 'ltr')
    const hreflang = typeof entry.hreflang === 'string' && entry.hreflang.trim() !== ''
      ? entry.hreflang.trim()
      : value
    const ogLocale = typeof entry.ogLocale === 'string' && entry.ogLocale.trim() !== ''
      ? entry.ogLocale.trim()
      : toOgLocale(value)

    const descriptor = Object.freeze({
      value,
      code,
      segment,
      prefix,
      isDefault,
      dir,
      hreflang,
      ogLocale,
      label: entry.label || value,
      image: entry.image || null
    })

    locales.push(descriptor)
    byLocale.set(value, descriptor)
    if (segment) {
      bySegment.set(segment, descriptor)
      prefixes.push(segment)
    }
  }

  return Object.freeze({
    strategy,
    defaultLocale,
    locales: Object.freeze(locales),
    byLocale,
    bySegment,
    prefixes: Object.freeze(prefixes)
  })
}

function getRouting (routingOrConfig) {
  if (routingOrConfig && routingOrConfig.byLocale instanceof Map && routingOrConfig.bySegment instanceof Map) {
    return routingOrConfig
  }

  return normalizeLocaleRouting(routingOrConfig)
}

function matchLocaleSegment (pathname, routing) {
  const match = pathname.match(/^\/([^/]+)(\/.*)?$/)
  if (!match) {
    return null
  }

  const descriptor = routing.bySegment.get(match[1].toLowerCase())
  if (!descriptor) {
    return null
  }

  return {
    descriptor,
    rest: match[2] || ''
  }
}

/**
 * Resolve the active locale from a URL or pathname.
 */
export function resolveLocaleFromPath (path, routingOrConfig) {
  const routing = getRouting(routingOrConfig)
  if (routing.strategy === 'no_prefix' || routing.bySegment.size === 0) {
    return routing.defaultLocale
  }

  const { pathname } = splitUrlParts(path)
  const matched = matchLocaleSegment(pathname, routing)
  return matched ? matched.descriptor.value : routing.defaultLocale
}

/**
 * Strip a leading configured locale prefix from a path, preserving query/hash.
 */
export function stripLocalePrefix (path, routingOrConfig) {
  const routing = getRouting(routingOrConfig)
  const { pathname, search, hash } = splitUrlParts(path)

  if (routing.bySegment.size === 0) {
    return `${pathname}${search}${hash}`
  }

  const matched = matchLocaleSegment(pathname, routing)
  if (!matched) {
    return `${pathname}${search}${hash}`
  }

  const strippedPathname = matched.rest === ''
    ? '/'
    : matched.rest.replace(/\\/g, '/').replace(/^\/+/, '/')
  return `${strippedPathname}${search}${hash}`
}

/**
 * Prefix (or unprefix) a path for `locale`, idempotently.
 */
export function localizePath (path, locale, routingOrConfig) {
  const routing = getRouting(routingOrConfig)
  const descriptor = routing.byLocale.get(locale) || routing.byLocale.get(routing.defaultLocale)
  const stripped = stripLocalePrefix(path, routing)
  const { pathname, search, hash } = splitUrlParts(stripped)

  if (!descriptor || !descriptor.prefix) {
    return `${pathname}${search}${hash}`
  }

  if (pathname === '/') {
    return `${descriptor.prefix}/${search}${hash}`
  }

  return `${descriptor.prefix}${pathname}${search}${hash}`
}

/**
 * Compute the equivalent URL when switching from `currentPath` to `targetLocale`.
 * Preserves subpath, query and hash; normalizes `/home` to `/`.
 */
export function switchLocalePath (currentPath, targetLocale, routingOrConfig) {
  const routing = getRouting(routingOrConfig)
  const stripped = stripLocalePrefix(currentPath, routing)
  const { pathname, search, hash } = splitUrlParts(stripped)
  const normalizedPathname = /^\/home\/?$/i.test(pathname) ? '/' : pathname

  return localizePath(`${normalizedPathname}${search}${hash}`, targetLocale, routing)
}

/**
 * Rewrite an internal documentation link (`href` / `to`) for `locale`.
 *
 * Leaves untouched:
 * - external URLs (`https://`, `mailto:`, `//...`, etc.)
 * - hash-only (`#...`) or query-only (`?...`) or relative (`./...`) links
 * - static assets, `.md` files, `/mcp`, `/llms.txt`, `/.well-known/...`, etc.
 * - paths that already carry any configured locale prefix
 */
export function localizeDocHref (href, locale, routingOrConfig) {
  if (typeof href !== 'string') {
    return href
  }

  const trimmed = href.trim()
  if (trimmed === '' || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return href
  }

  const routing = getRouting(routingOrConfig)
  const descriptor = routing.byLocale.get(locale) || routing.byLocale.get(routing.defaultLocale)
  if (!descriptor || !descriptor.prefix) {
    return href
  }

  const { pathname, search, hash } = splitUrlParts(trimmed)

  // ? Already explicitly prefixed with a configured locale segment — keep as written
  if (matchLocaleSegment(pathname, routing)) {
    return href
  }

  if (pathname === '/') {
    return `${descriptor.prefix}/${search}${hash}`
  }

  const segments = pathname.split('/').filter(Boolean)
  const firstSegment = (segments[0] || '').toLowerCase()
  if (NON_DOC_ROOT_SEGMENTS.has(firstSegment)) {
    return href
  }

  const lastSegment = segments[segments.length - 1] || ''
  if (STATIC_FILE_EXTENSION_RE.test(lastSegment)) {
    return href
  }

  return `${descriptor.prefix}${pathname}${search}${hash}`
}

/**
 * Build reciprocal `hreflang` alternate links + `x-default` for a canonical path.
 *
 * Returns `[]` when `siteUrl` is missing or URL-based multi-locale routing is inactive.
 */
export function buildHreflangAlternates ({ siteUrl = '', canonicalPath = '/', routing: routingOrConfig, availableLocales } = {}) {
  const baseUrl = String(siteUrl || '').trim().replace(/\/+$/g, '')
  if (!baseUrl) {
    return []
  }

  const routing = getRouting(routingOrConfig)
  if (routing.strategy === 'no_prefix' || routing.locales.length <= 1) {
    return []
  }

  const allowed = Array.isArray(availableLocales) && availableLocales.length > 0
    ? new Set(availableLocales)
    : null
  const matchingLocales = allowed
    ? routing.locales.filter(item => allowed.has(item.value))
    : routing.locales

  if (matchingLocales.length <= 1) {
    return []
  }

  const stripped = stripLocalePrefix(canonicalPath, routing)
  const { pathname } = splitUrlParts(stripped)
  const normalizedCanonical = pathname !== '/' && !pathname.endsWith('/')
    ? `${pathname}/`
    : pathname

  const alternates = matchingLocales.map(item => ({
    hreflang: item.hreflang,
    locale: item.value,
    href: `${baseUrl}${localizePath(normalizedCanonical, item.value, routing)}`
  }))

  const defaultEntry = matchingLocales.find(item => item.value === routing.defaultLocale) || matchingLocales[0]
  alternates.push({
    hreflang: 'x-default',
    locale: defaultEntry.value,
    href: `${baseUrl}${localizePath(normalizedCanonical, defaultEntry.value, routing)}`
  })

  return alternates
}

/**
 * Extract the locale code from a markdown source filename such as
 * `/.../queues.overview.pt-BR.md` or `/.../Homepage.en-US.md`.
 */
export function extractLocaleFromMarkdownFilename (filePath, routingOrConfig) {
  const normalized = String(filePath || '').replace(/\\/g, '/')
  const match = normalized.match(/\.([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,4})*)\.md$/)
  if (!match) {
    return null
  }

  const candidate = match[1]
  if (!routingOrConfig) {
    return candidate
  }

  const routing = getRouting(routingOrConfig)
  if (routing.byLocale.has(candidate)) {
    return candidate
  }

  const lower = candidate.toLowerCase()
  for (const loc of routing.locales) {
    if (loc.value.toLowerCase() === lower) {
      return loc.value
    }
  }

  return null
}
