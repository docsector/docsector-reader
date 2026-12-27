import { route } from 'quasar/wrappers'
import { createRouter, createMemoryHistory, createWebHistory, createWebHashHistory } from 'vue-router'
import routes from './routes'
import docsectorConfig from 'docsector.config.js'

import { loadRouteSources, syncI18nLocale } from '../i18n/sources'
import { normalizeLocaleRouting, resolveLocaleFromPath } from '../i18n/routing'
import { setupChunkReload } from '../composables/useUpdateCheck'

const localeRouting = normalizeLocaleRouting(docsectorConfig)

function resolveSubpageFromRoute (to) {
  const childSubpage = to.matched?.[1]?.meta?.subpage
  if (typeof childSubpage === 'string' && childSubpage.length > 0) {
    return childSubpage
  }

  const segment = String(to.path || '').replace(/\/+$/, '').split('/').pop()
  if (segment === 'overview' || segment === 'showcase' || segment === 'vs') {
    return segment
  }

  return 'overview'
}

/*
 * If not building with SSR mode, you can
 * directly export the Router instantiation;
 *
 * The function below can be async too; either use
 * async/await or return a Promise which resolves
 * with the Router instance.
 */

export default route(function (/* { store, ssrContext } */) {
  const createHistory = import.meta.env.QUASAR_SERVER
    ? createMemoryHistory
    : (import.meta.env.QUASAR_VUE_ROUTER_MODE === 'history' ? createWebHistory : createWebHashHistory)

  const Router = createRouter({
    scrollBehavior: () => ({ left: 0, top: 0 }),
    routes,

    // Leave this as is and make changes in quasar.config.js instead!
    // quasar.config.js -> build -> vueRouterMode
    // quasar.config.js -> build -> publicPath
    history: createHistory(import.meta.env.QUASAR_MODE === 'ssr' ? void 0 : import.meta.env.QUASAR_VUE_ROUTER_BASE)
  })

  // Lazy page sources & URL locale sync: load only the active locale + subpage
  // markdown into vue-i18n BEFORE flipping locale, avoiding an empty-content
  // flash during cross-locale navigation. No-op when sources were bundled eagerly.
  Router.beforeResolve(async (to) => {
    const matchedMeta = to.matched[0]?.meta
    const targetLocale = localeRouting.strategy === 'no_prefix'
      ? null
      : (matchedMeta?.locale || resolveLocaleFromPath(to.path, localeRouting))
    const targetSubpage = resolveSubpageFromRoute(to)

    await loadRouteSources(matchedMeta, {
      locale: targetLocale,
      subpage: targetSubpage,
      router: Router
    })

    if (targetLocale) {
      syncI18nLocale(targetLocale, Router)
    }
  })

  // After a redeploy, hashed chunks of the bundle a stale tab is running no
  // longer exist — lazy route imports reject. Recover with a full-page reload
  // to the intended route instead of failing the navigation silently.
  setupChunkReload({ router: Router })

  return Router
})
