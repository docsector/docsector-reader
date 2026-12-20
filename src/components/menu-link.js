/**
 * Menu links — the sidebar top links (links.changelog, links.roadmap,
 * links.sponsor and each links.explore[].url) and the header links
 * (header.links[].href) in docsector.config.js.
 *
 * A path of a page of this site opens in place through the router and is
 * highlighted while that page is open; anything else (http(s) URLs, mailto:,
 * static files under public/) keeps opening in a new tab.
 *
 * Pure: never throws. The router only answers whether a path is a page.
 */
import { SITE_PATH } from '../asset-url.js'

// ? a path that names a subpage but matches no page is most likely a typo
const SUBPAGE_PATH = /\/(?:overview|showcase|vs)\/?(?:[?#]\S*)?$/i

function discoverLocalePrefixes (router, explicitPrefix) {
  const prefixes = []
  const add = (value) => {
    if (typeof value !== 'string') return
    const clean = value.trim().replace(/\/+$/, '')
    if (clean && clean.startsWith('/') && !prefixes.includes(clean)) {
      prefixes.push(clean)
    }
  }

  add(explicitPrefix)

  // Inspect router records for locale-prefixed routes (e.g. under strategy: 'prefix')
  const records = typeof router?.getRoutes === 'function'
    ? router.getRoutes()
    : (Array.isArray(router?.options?.routes) ? router.options.routes : [])

  for (const record of records) {
    if (record?.meta?.isHomeRoute && record.meta?.localePrefix) {
      add(record.meta.localePrefix)
    }
  }
  for (const record of records) {
    if (record?.meta?.localePrefix) {
      add(record.meta.localePrefix)
    }
  }

  return prefixes
}

function resolveWithRedirects (path, router, depth = 0) {
  if (!router || typeof router.resolve !== 'function' || depth > 3) {
    return null
  }

  let resolved
  try {
    resolved = router.resolve(path)
  } catch {
    return null
  }

  const top = resolved?.matched?.[0]
  if (typeof top?.meta?.book === 'string') {
    return resolved
  }

  // ? Follow route-level redirect records (e.g. `/home` → `/` or `/` → `/en/`)
  const redirect = top?.redirect
  if (redirect) {
    let nextTarget = null
    try {
      const raw = typeof redirect === 'function' ? redirect(resolved) : redirect
      if (typeof raw === 'string') {
        nextTarget = raw
      } else if (raw && typeof raw === 'object' && typeof raw.path === 'string') {
        nextTarget = raw.path
      }
    } catch {
      nextTarget = null
    }

    if (nextTarget && nextTarget !== path && SITE_PATH.test(nextTarget)) {
      return resolveWithRedirects(nextTarget, router, depth + 1)
    }
  }

  return null
}

function resolveInternalRoute (value, router, options = {}) {
  const prefixes = discoverLocalePrefixes(router, options?.localePrefix)
  const explicitPrefix = typeof options?.localePrefix === 'string'
    ? options.localePrefix.trim().replace(/\/+$/, '')
    : ''

  // ? When caller specifies the active locale prefix (e.g. `check('/', ptHomeRoute, router)`
  //   under `strategy: 'prefix'`) and `value` is unprefixed, probe the active
  //   locale prefix BEFORE following a root redirect (`/` → `/en/`) so active
  //   state matches the current locale's route record.
  if (explicitPrefix && explicitPrefix.startsWith('/')) {
    const alreadyPrefixed = prefixes.some(p => value === p || value.startsWith(`${p}/`))
    if (!alreadyPrefixed) {
      const candidate = value === '/' ? `${explicitPrefix}/` : `${explicitPrefix}${value}`
      const localized = resolveWithRedirects(candidate, router)
      if (localized) {
        return localized
      }
    }
  }

  const direct = resolveWithRedirects(value, router)
  if (direct) {
    return direct
  }

  // ? Under `strategy: 'prefix'`, routes only live under `/en/...`, `/pt/...`,
  //   etc., while docsector.config.js links keep unprefixed canonical paths
  //   (`/sponsors/`). Probe configured locale prefixes before giving up.
  for (const prefix of prefixes) {
    if (value === prefix || value.startsWith(`${prefix}/`)) {
      continue
    }
    const candidate = value === '/' ? `${prefix}/` : `${prefix}${value}`
    const matched = resolveWithRedirects(candidate, router)
    if (matched) {
      return matched
    }
  }

  return null
}

// : link attributes for a top link — { to } for a page of this site,
//   { href, target } for anything else, null when nothing is set
export function resolve (url, router, { onWarning, localePrefix } = {}) {
  // ?
  if (typeof url !== 'string' || url.trim() === '') {
    return null
  }

  const value = url.trim()

  if (SITE_PATH.test(value)) {
    // ? every page route and the home route carry meta.book; the catch-all
    //   (404) does not, so a static file such as /sponsor.html stays external
    const resolved = resolveInternalRoute(value, router, { localePrefix })
    const book = resolved?.matched?.[0]?.meta?.book

    // ?:
    if (typeof book === 'string') {
      return { to: value }
    }

    if (SUBPAGE_PATH.test(value) && typeof onWarning === 'function') {
      onWarning(`${value} is not a page of this site — it opens in a new tab`)
    }
  }

  // :
  return { href: value, target: '_blank' }
}

// : the book a page-tree shortcut (config.link.to) lands in, when that is not
//   the entry's own book — null for no shortcut, the same book or an unknown
//   target. Like resolve(), the router only answers where the path lands.
export function cross (meta, router) {
  const to = typeof meta?.link?.to === 'string' ? meta.link.to.trim() : ''
  // ?
  if (to === '') {
    return null
  }

  // ? routes.js reads a link.to without its leading slash the same way
  const path = to.startsWith('/') ? to : `/${to}`
  if (!SITE_PATH.test(path)) {
    return null
  }

  const resolved = resolveInternalRoute(path, router, { localePrefix: meta?.localePrefix })
  const book = resolved?.matched?.[0]?.meta?.book

  // :
  const own = meta.book ?? meta.type ?? null
  return typeof book === 'string' && book !== own ? book : null
}

// ? a record and its alias copies are one route (/home and its '/' alias)
const same = (a, b) => (a?.aliasOf || a) === (b?.aliasOf || b)
const pathOf = (record) => (record?.aliasOf || record)?.path

// : whether an in-place link to `to` is active on `route` — vue-router's
//   RouterLink rule for docsector's routes: the target's last record is in the
//   current match, or it is the empty child of a page (a bare page path) and
//   that page is. Like resolve(), only a page of this site can be active.
export function check (to, route, router) {
  // ?
  if (typeof to !== 'string' || to === '') {
    return false
  }

  const resolved = resolveInternalRoute(to, router, {
    localePrefix: route?.matched?.[0]?.meta?.localePrefix
  })
  const matched = resolved?.matched

  if (!Array.isArray(matched) || typeof matched[0]?.meta?.book !== 'string') {
    return false
  }

  const current = Array.isArray(route?.matched) ? route.matched : []
  const last = matched[matched.length - 1]

  if (current.some(record => same(last, record))) {
    return true
  }

  // :
  const parent = matched[matched.length - 2]
  return pathOf(last) === pathOf(parent) && current.some(record => same(parent, record))
}
