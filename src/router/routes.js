import { pageEntries, versions } from 'virtual:docsector-books'
import { homePageMeta } from 'virtual:docsector-homepage-override'
import boot from 'pages/boot'
import docsectorConfig from 'docsector.config.js'
import { resolveHomePageLayout, resolvePageLayout } from '../page-layout'
import { isSubpageEnabled, resolveSubpageTemplate } from '../page-template'
import { normalize as normalizeUpdated } from '../components/page-version-status.js'
import { localizeDocHref, normalizeLocaleRouting } from '../i18n/routing'

const normalizeInternalLink = (linkTo) => {
  const normalized = String(linkTo || '').trim()
  if (normalized.length === 0) {
    return '/'
  }

  return normalized.startsWith('/') ? normalized : `/${normalized}`
}

const normalizeRoutePath = (path) => {
  const normalized = String(path || '')
    .trim()
    .replace(/^\/+/, '/')
    .replace(/\/+$/, '')

  if (normalized === '') {
    return '/'
  }

  return normalized.startsWith('/') ? normalized : `/${normalized}`
}

const resolveInternalLinkBasePath = (linkTo) => {
  const normalized = normalizeInternalLink(linkTo)
  const withoutTrailingSlash = normalized.replace(/\/+$/, '')
  const withoutSubpage = withoutTrailingSlash.replace(/\/(overview|showcase|vs)$/i, '')

  return normalizeRoutePath(withoutSubpage || '/')
}

const versionPrefixes = (versions || [])
  .map(version => normalizeRoutePath(version?.routePrefix || ''))
  .filter(prefix => prefix !== '/')

const linkHasVersionPrefix = (linkTo) => {
  const normalized = normalizeRoutePath(linkTo)
  return versionPrefixes.some(prefix => normalized === prefix || normalized.startsWith(`${prefix}/`))
}

const normalizeVersionedInternalLink = (linkTo, versionPrefix = '') => {
  const normalized = normalizeInternalLink(linkTo)
  const prefix = normalizeRoutePath(versionPrefix)

  if (prefix === '/' || linkHasVersionPrefix(normalized)) {
    return normalized
  }

  return normalizeRoutePath(`${prefix}${normalized}`)
}

const buildSourcePathBase = (entry, book, path) => {
  return [entry?.sourceRoot, `${book}${path}`]
    .filter(Boolean)
    .map(segment => String(segment).replace(/^\/+|\/+$/g, ''))
    .join('/')
}

const localeRouting = normalizeLocaleRouting(docsectorConfig)
const availableLocales = Object.freeze(localeRouting.locales.map(item => item.value))
const routeLocales = localeRouting.strategy === 'no_prefix'
  ? [{ value: null, prefix: '', isDefault: true }]
  : localeRouting.locales

const routeConfigByPath = new Map()
for (const entry of pageEntries || []) {
  const config = entry?.page?.config
  if (config === null) {
    continue
  }

  const topPage = config?.book ?? config?.type ?? entry?.book ?? 'manual'
  const routePath = normalizeRoutePath(`${entry?.versionPrefix || ''}/${topPage}${entry?.pagePath || ''}`)

  routeConfigByPath.set(routePath, config || {})
}

const homeData = {
  'en-US': { title: 'Home' },
  'pt-BR': { title: 'Página inicial' }
}
const homeSeoTitle = {}
const homeDescription = {}

for (const [lang, entryMeta] of Object.entries(homePageMeta || {})) {
  if (entryMeta?.title) {
    homeData[lang] = { title: entryMeta.title }
  }
  if (entryMeta?.seoTitle) {
    homeSeoTitle[lang] = entryMeta.seoTitle
  }
  if (entryMeta?.description) {
    homeDescription[lang] = entryMeta.description
  }
}

const liftLocaleMetaMap = (raw) => {
  if (typeof raw === 'string' && raw.trim() !== '') {
    return { '*': raw.trim() }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...raw }
  }
  return {}
}

const mergedHomeTitle = {
  ...liftLocaleMetaMap(boot.meta?.title),
  ...homeSeoTitle
}
const mergedHomeDescription = {
  ...liftLocaleMetaMap(boot.meta?.description),
  ...homeDescription
}

const resolvedHomeMeta = {
  ...(boot.meta || {}),
  ...(Object.keys(mergedHomeTitle).length > 0 ? { title: mergedHomeTitle } : {}),
  ...(Object.keys(mergedHomeDescription).length > 0 ? { description: mergedHomeDescription } : {})
}

const pagesRoutes = []
const homeRoutes = []

for (const localeEntry of routeLocales) {
  const localeValue = localeEntry.value
  const localePrefix = localeEntry.prefix || ''

  for (const entry of pageEntries || []) {
    const path = entry?.pagePath || ''
    const page = entry?.page || {}
    const rawConfig = page.config
    if (rawConfig === null) {
      continue
    }

    const config = rawConfig || {}
    const menu = (typeof config.menu === 'object' && config.menu !== null) ? config.menu : {}
    const subpages = {
      showcase: isSubpageEnabled(config?.subpages?.showcase),
      vs: isSubpageEnabled(config?.subpages?.vs)
    }
    const subpageTemplates = {
      overview: resolveSubpageTemplate(config?.subpages?.overview).name,
      showcase: resolveSubpageTemplate(config?.subpages?.showcase).name,
      vs: resolveSubpageTemplate(config?.subpages?.vs).name
    }

    const topPage = config.book ?? config.type ?? entry?.book ?? 'manual'
    const canonicalBasePath = normalizeRoutePath(`${entry?.versionPrefix || ''}/${topPage}${path}`)
    const routePath = localePrefix ? `${localePrefix}${canonicalBasePath}` : canonicalBasePath
    const layouts = resolvePageLayout(entry?.bookConfig?.layouts ?? entry?.bookConfig?.layout, config.layouts ?? config.layout)
    const hasInternalLink = typeof config?.link?.to === 'string' && config.link.to.trim().length > 0
    const rawInternalLinkTo = hasInternalLink ? normalizeVersionedInternalLink(config.link.to, entry?.versionPrefix || '') : null
    const internalLinkTo = hasInternalLink && localeValue
      ? localizeDocHref(rawInternalLinkTo, localeValue, localeRouting)
      : rawInternalLinkTo
    const linkedConfig = hasInternalLink
      ? routeConfigByPath.get(resolveInternalLinkBasePath(rawInternalLinkTo))
      : null
    const icon = config.icon ?? linkedConfig?.icon
    const status = typeof config.status === 'string'
      ? config.status
      : (typeof linkedConfig?.status === 'string' ? linkedConfig.status : 'done')
    // ? A shortcut inherits the destination's release facts, like its status
    const pageVersion = config.version ?? config.pageVersion ?? config.since ??
      linkedConfig?.version ?? linkedConfig?.pageVersion ?? linkedConfig?.since ?? null
    const pageUpdated = normalizeUpdated(config.updated ?? linkedConfig?.updated)

    // @ Construct children
    const children = hasInternalLink
      ? [
          {
            path: '',
            redirect: () => internalLinkTo
          },
          {
            path: 'overview',
            redirect: () => internalLinkTo
          }
        ]
      : [
          {
            path: '',
            redirect: (to) => `${to.path.replace(/\/$/, '')}/overview/`
          },
          {
            path: 'overview',
            component: () => import('components/DSubpage.vue'),
            meta: {
              status,
              subpage: 'overview'
            }
          }
        ]

    if (!hasInternalLink && subpages.showcase === true) {
      children.push({
        path: 'showcase',
        component: () => import('components/DSubpage.vue'),
        meta: {
          status,
          subpage: 'showcase'
        }
      })
    }
    if (!hasInternalLink && subpages.vs === true) {
      children.push({
        path: 'vs',
        component: () => import('components/DSubpage.vue'),
        meta: {
          status,
          subpage: 'vs'
        }
      })
    }

    // @ Push route to pageRoutes
    pagesRoutes.push({
      path: routePath,
      component: () => import('layouts/DefaultLayout.vue'),
      meta: {
        ...config,
        icon,
        status,
        pageVersion,
        pageUpdated,
        menu,
        subpages,
        subpageTemplates,
        data: page.data,
        subpageMeta: page.subpageMeta,
        book: topPage,
        // legacy compatibility
        type: topPage,
        version: entry.version,
        versionLabel: entry.versionLabel,
        versionCurrent: entry.versionCurrent,
        versionPrefix: entry.versionPrefix || '',
        sourceRoot: entry.sourceRoot || '',
        sourcePathBase: buildSourcePathBase(entry, topPage, path),
        pagePath: path,
        layouts,
        i18nSegments: entry.i18nSegments || [topPage, ...String(path).replace(/^\//, '').split('/').filter(Boolean)],
        menuGroupPath: String(path).replace(/^\//, '').split('/').filter(Boolean)[0] || '',
        unversionedPath: entry.unversionedPath || `/${topPage}${path}`,
        // i18n URL routing metadata
        isPageRoute: true,
        locale: localeValue,
        localePrefix,
        canonicalPath: canonicalBasePath,
        availableLocales
      },
      children
    })
  }

  // @ Home route for this locale (`/` for default, `/pt` for prefixed locales)
  const homePath = localePrefix || '/'
  const homeRedirectTarget = localePrefix ? `${localePrefix}/` : '/'

  homeRoutes.push({
    path: homePath,
    component: () => import('layouts/DefaultLayout.vue'),
    meta: {
      icon: 'home',
      menu: {},
      status: 'done',
      book: 'home',
      type: 'home',
      isHomeRoute: true,
      locale: localeValue,
      localePrefix,
      canonicalPath: '/',
      availableLocales,
      subpages: {
        showcase: false,
        vs: false
      },
      data: homeData,
      meta: resolvedHomeMeta,
      layouts: resolveHomePageLayout(docsectorConfig.homePage),
      pages: {}
    },
    children: [
      {
        path: '',
        component: () => import('components/DSubpage.vue'),
        meta: {
          icon: 'home',
          menu: 'home',
          subpage: 'overview'
        }
      }
    ]
  })

  // Legacy `/home` (and `/<prefix>/home`) redirect cleanly to canonical home
  homeRoutes.push({
    path: `${localePrefix}/home`,
    redirect: homeRedirectTarget
  })
}

// ? Under `strategy: 'prefix'`, root `/` redirects to the default locale prefix
if (localeRouting.strategy === 'prefix') {
  const defaultPrefix = localeRouting.byLocale.get(localeRouting.defaultLocale)?.prefix || ''
  if (defaultPrefix) {
    homeRoutes.push({
      path: '/',
      redirect: `${defaultPrefix}/`
    })
    homeRoutes.push({
      path: '/home',
      redirect: `${defaultPrefix}/`
    })
  }
}

const routes = [
  ...pagesRoutes,
  ...homeRoutes,

  {
    path: '/:catchAll(.*)*',
    component: () => import('layouts/SystemLayout.vue'),
    meta: {
      menu: {}
    },
    children: [
      {
        path: '',
        component: () => import('pages/404Page.vue')
      }
    ]
  }
]

export default routes
