/**
 * Docsector Reader — Lazy page-source loading
 *
 * When the consumer's src/i18n/index.js passes a NON-eager import.meta.glob
 * result to buildMessages(), page markdown stays out of the boot bundle:
 * buildMessages() registers the per-file loaders here and the router awaits
 * loadRouteSources() (beforeResolve) so ONLY the target page's active locale
 * and subpage markdown is fetched and merged into vue-i18n right before render
 * (falling back to defaultLanguage when a translation file is absent).
 *
 * State is keyed per vue-i18n composer via WeakMap so multi-locale SSR
 * prerendering (which instantiates a fresh app/composer per route) never leaks
 * merged/in-flight state across renders.
 */

// ! Registry state — populated by buildMessages() (lazy mode) and boot/i18n
let mdLoaders = null
let sourceLangs = []
let defaultSourceLang = ''
let filterSource = (source) => source
let defaultComposer = null

const routerComposers = new WeakMap()
const mergedKeysByComposer = new WeakMap()
const pendingKeysByComposer = new WeakMap()

function getComposer (router = null) {
  if (router && routerComposers.has(router)) {
    return routerComposers.get(router)
  }

  return defaultComposer
}

function getMergedKeys (targetComposer) {
  let set = mergedKeysByComposer.get(targetComposer)
  if (!set) {
    set = new Set()
    mergedKeysByComposer.set(targetComposer, set)
  }

  return set
}

function getPendingKeys (targetComposer) {
  let map = pendingKeysByComposer.get(targetComposer)
  if (!map) {
    map = new Map()
    pendingKeysByComposer.set(targetComposer, map)
  }

  return map
}

export function registerSourceLoaders ({ loaders, langs, defaultLang, filter }) {
  mdLoaders = loaders || null
  sourceLangs = Array.isArray(langs) ? langs : []
  if (typeof defaultLang === 'string' && defaultLang.trim() !== '') {
    defaultSourceLang = defaultLang.trim()
  } else if (!defaultSourceLang && sourceLangs.length > 0) {
    defaultSourceLang = sourceLangs[0]
  }

  if (typeof filter === 'function') {
    filterSource = filter
  }
}

export function hasLazySources () {
  return mdLoaders !== null
}

export function bindI18n (i18nComposer, router = null, options = {}) {
  defaultComposer = i18nComposer || null

  if (router && i18nComposer) {
    routerComposers.set(router, i18nComposer)
  }

  if (typeof options?.defaultLocale === 'string' && options.defaultLocale.trim() !== '') {
    defaultSourceLang = options.defaultLocale.trim()
  }
}

/**
 * Sync the bound vue-i18n composer's active locale with a route's locale.
 */
export function syncI18nLocale (targetLocale, router = null) {
  const targetComposer = getComposer(router)
  if (!targetComposer || !targetLocale || !targetComposer.locale) {
    return
  }

  const available = Array.isArray(targetComposer.availableLocales)
    ? targetComposer.availableLocales
    : []

  const resolved = available.length === 0 || available.includes(targetLocale)
    ? targetLocale
    : (defaultSourceLang && available.includes(defaultSourceLang) ? defaultSourceLang : targetComposer.locale.value)

  if (resolved && targetComposer.locale.value !== resolved) {
    targetComposer.locale.value = resolved
  }
}

// ? Test-only: reset module state between specs
export function resetSourceLoaders () {
  mdLoaders = null
  sourceLangs = []
  defaultSourceLang = ''
  filterSource = (source) => source
  defaultComposer = null
}

function mdModuleKey (sourcePathBase, subpage, lang) {
  return `../pages/${sourcePathBase}.${subpage}.${lang}.md`
}

function buildSourceMessage (segments, subpage, source) {
  const message = {}
  let node = message

  for (const segment of ['_', ...segments]) {
    node[segment] = {}
    node = node[segment]
  }

  node[subpage] = { source }

  return message
}

function loadSource (targetComposer, routeMeta, subpage, sourceLang, mergeLocale) {
  const key = mdModuleKey(routeMeta.sourcePathBase, subpage, sourceLang)
  const cacheKey = `${mergeLocale}::${key}`
  const mergedKeys = getMergedKeys(targetComposer)
  const pendingKeys = getPendingKeys(targetComposer)

  // ? Already merged or in-flight for this composer + target locale
  if (mergedKeys.has(cacheKey)) {
    return { matched: true, promise: null }
  }
  if (pendingKeys.has(cacheKey)) {
    return { matched: true, promise: pendingKeys.get(cacheKey) }
  }

  const loader = mdLoaders[key]
  if (typeof loader !== 'function') {
    return { matched: false, promise: null }
  }

  // @ Import the markdown chunk and merge it into the vue-i18n messages
  const segments = routeMeta.i18nSegments
  const loading = loader()
    .then((raw) => {
      // ? Build-compiled token modules ({ v, tokens, ... }) merge untouched —
      //   the escape filter only exists for raw strings that go through t()
      const compiled = typeof raw === 'object' && raw !== null && typeof raw.tokens === 'string'
      const source = compiled ? raw : filterSource(typeof raw === 'string' ? raw : String(raw ?? ''))
      targetComposer.mergeLocaleMessage(mergeLocale, buildSourceMessage(segments, subpage, source))
      mergedKeys.add(cacheKey)
    })
    .catch((error) => {
      console.warn(`[i18n] Failed to load page source: ${key}`, error)
    })
    .finally(() => {
      pendingKeys.delete(cacheKey)
    })

  pendingKeys.set(cacheKey, loading)

  return { matched: true, promise: loading }
}

/**
 * Load the markdown source(s) of a route for the active locale and subpage
 * (falling back to defaultLanguage when a translation file is absent) and
 * merge them into the vue-i18n composer.
 *
 * Accepts either:
 *   loadRouteSources(routeMeta, { locale, subpage, router })
 *   loadRouteSources(routeMeta, activeLocale, activeSubpage)
 *
 * Never rejects (failed chunks only warn — setupChunkReload's vite:preloadError
 * handler recovers stale deployments).
 *
 * @param {Object} routeMeta - Route meta of the matched page route
 * @param {Object|string|null} [localeOrOptions]
 * @param {string|null} [subpageArg]
 * @returns {Promise<void>}
 */
export function loadRouteSources (routeMeta, localeOrOptions = null, subpageArg = null) {
  const options = (localeOrOptions !== null && typeof localeOrOptions === 'object')
    ? localeOrOptions
    : { locale: localeOrOptions, subpage: subpageArg, router: null }

  const targetComposer = getComposer(options.router)

  // ? Lazy mode off, i18n not booted yet, or route without page sources (home/404)
  if (mdLoaders === null || targetComposer === null || !routeMeta?.sourcePathBase) {
    return Promise.resolve()
  }

  const fallbackLang = defaultSourceLang || sourceLangs[0] || 'en-US'
  const targetLocale = (typeof options.locale === 'string' && options.locale.trim() !== '')
    ? options.locale.trim()
    : (targetComposer.locale?.value || fallbackLang)

  const requestedSubpage = typeof options.subpage === 'string'
    ? options.subpage.trim().replace(/^\/+|\/+$/g, '')
    : ''

  let subpages
  if (requestedSubpage) {
    subpages = [requestedSubpage]
  } else {
    subpages = ['overview']
    if (routeMeta.subpages?.showcase) {
      subpages.push('showcase')
    }
    if (routeMeta.subpages?.vs) {
      subpages.push('vs')
    }
  }

  const loads = []

  for (const subpage of subpages) {
    const primary = loadSource(targetComposer, routeMeta, subpage, targetLocale, targetLocale)
    if (primary.matched) {
      if (primary.promise) {
        loads.push(primary.promise)
      }
      continue
    }

    // ? Missing translation file for this locale — fall back to defaultLanguage
    //   and merge into the active locale so tm() renders the fallback content
    if (fallbackLang && targetLocale !== fallbackLang) {
      const fallback = loadSource(targetComposer, routeMeta, subpage, fallbackLang, targetLocale)
      if (fallback.promise) {
        loads.push(fallback.promise)
      }
    }
  }

  return loads.length > 0 ? Promise.all(loads).then(() => {}) : Promise.resolve()
}
