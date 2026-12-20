export default {
  namespaced: true,

  state: {},
  getters: {},
  mutations: {},
  actions: {
    configureLanguage ({ commit }, routeMatched) {
      // Reset stale nodes before configuring new language state
      commit('page/resetAnchor', null, { root: true })
      commit('page/resetAnchors', null, { root: true })
      commit('page/resetNodes', null, { root: true })

      // Route
      const firstRoutePath = routeMatched[0]?.path || ''
      const secondRoutePath = routeMatched[1]?.path || ''
      const routeMeta = routeMatched[0]?.meta || {}

      // ? Use canonicalPath (locale-prefix-free) so `page/base` and `i18n/*`
      //   resolve the same message tree regardless of URL locale prefix (`/pt/...`)
      const canonicalFirstPath = routeMeta.canonicalPath || firstRoutePath
      const isHome = routeMeta.isHomeRoute === true || routeMeta.book === 'home' || canonicalFirstPath === '/'
      const base = isHome ? 'home' : canonicalFirstPath.replace(/^\//, '')
      let relative = secondRoutePath.substr(firstRoutePath.length)

      if (relative !== '/') {
        relative = relative.replace(/\/+$/, '')
      }

      if (relative === '/' || relative === '') {
        relative = '/overview'
      }

      commit('page/setBase', base, { root: true })
      commit('page/setRelative', relative, { root: true })
      commit('page/setAbsolute', base + relative, { root: true })

      if (firstRoutePath) {
        const fallbackBaseSegments = base
          .replace(/_$/, '')
          .split('/')
          .filter(Boolean)
        const i18nBase = Array.isArray(routeMeta.i18nSegments) && routeMeta.i18nSegments.length > 0
          ? routeMeta.i18nSegments
          : fallbackBaseSegments
        const i18nRelative = relative
          .replace(/_$/, '')
          .split('/')
          .filter(Boolean)

        commit('i18n/setBase', i18nBase, { root: true })
        commit('i18n/setRelative', i18nRelative, { root: true })
        commit('i18n/setAbsolute', [...i18nBase, ...i18nRelative], { root: true })
      } else {
        commit('i18n/setBase', '', { root: true })
        commit('i18n/setRelative', '', { root: true })
        commit('i18n/setAbsolute', '', { root: true })
      }
    }
  }
}
