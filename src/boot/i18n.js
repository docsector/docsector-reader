import { boot } from 'quasar/wrappers'
import { createI18n } from 'vue-i18n'

import docsectorConfig from 'docsector.config.js'
import messages from 'src/i18n'
import { bindI18n } from '../i18n/sources'
import { normalizeLocaleRouting, resolveLocaleFromPath } from '../i18n/routing'
import { escapeHtml } from '../page-seo'

function stripLangAndDirHtmlAttrs (rawAttrs) {
  if (typeof rawAttrs !== 'string' || rawAttrs.trim() === '') return ''

  const kept = []
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g
  let match
  while ((match = attrRe.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase()
    if (name === 'lang' || name === 'dir') continue
    kept.push(match[0])
  }
  return kept.join(' ')
}

function applySsrHtmlLangAttrs (ssrContext, activeLocale, localeRouting, defaultLocale) {
  if (!ssrContext?._meta) return

  const descriptor = localeRouting.byLocale.get(activeLocale)
    || localeRouting.byLocale.get(defaultLocale)
  const lang = escapeHtml(String(descriptor?.value || activeLocale || defaultLocale || 'en-US').replace(/[\r\n]/g, ''))
  const dir = descriptor?.dir === 'rtl' ? 'rtl' : 'ltr'
  const langAttrs = `lang="${lang}" dir="${dir}"`

  const existing = stripLangAndDirHtmlAttrs(ssrContext._meta.htmlAttrs)
  ssrContext._meta.htmlAttrs = existing ? `${existing} ${langAttrs}` : langAttrs
}

export default boot(({ app, router, ssrContext, urlPath }) => {
  const availableLocales = Object.keys(messages)
  const localeRouting = normalizeLocaleRouting(docsectorConfig)
  const defaultLocale = availableLocales.includes(localeRouting.defaultLocale)
    ? localeRouting.defaultLocale
    : (availableLocales[0] || 'en-US')

  const rawPath = ssrContext?.req?.url
    ?? urlPath
    ?? (typeof window !== 'undefined' ? window.location.pathname : '/')

  let locale = defaultLocale

  if (localeRouting.strategy === 'no_prefix') {
    // ? Legacy single-URL mode: hydration must start in the serialized default
    //   locale; plain SPA loads may follow navigator.language.
    const hydrating = typeof window !== 'undefined' && window.__DOCSECTOR_HYDRATING__ === true
    if (ssrContext || hydrating) {
      locale = defaultLocale
    } else {
      const browserLang = typeof navigator !== 'undefined' ? (navigator.language || defaultLocale) : defaultLocale
      locale = availableLocales.includes(browserLang) ? browserLang : defaultLocale
    }
  } else {
    // ? URL-based i18n: the URL prefix IS the single source of truth on both
    //   SSR and client hydration — zero server/client locale mismatch.
    const routeLocale = resolveLocaleFromPath(rawPath, localeRouting)
    locale = availableLocales.includes(routeLocale) ? routeLocale : defaultLocale
  }

  const i18n = createI18n({
    legacy: false,
    locale,
    fallbackLocale: defaultLocale,
    missingWarn: false,
    fallbackWarn: false,
    // Messages carry the Markdown of the pages, HTML included
    warnHtmlMessage: false,
    messages
  })

  // Set i18n instance on app
  app.use(i18n)

  // Lazy page sources merge into this composer at navigation time
  bindI18n(i18n.global, router, { defaultLocale })

  // @ Own <html lang="..." dir="..."> directly on SSR: Quasar Meta.js strips
  //   `lang` and `dir` from `htmlAttr`, and framework.config.lang.noHtmlAttrs
  //   prevents Quasar Lang from emitting a static en-US duplicate.
  if (ssrContext) {
    applySsrHtmlLangAttrs(ssrContext, i18n.global.locale.value, localeRouting, defaultLocale)
    if (typeof ssrContext.onRendered === 'function') {
      ssrContext.onRendered(() => {
        applySsrHtmlLangAttrs(ssrContext, i18n.global.locale.value, localeRouting, defaultLocale)
      })
    }
  }
})
