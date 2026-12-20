/**
 * Docsector Reader — Canonical SEO <title> and <meta description> resolver
 *
 * Keeps `<title>` and `<meta description>` unique across:
 * - overview / showcase / vs subpages (auto-qualifies showcase & vs unless
 *   the subpage frontmatter provides its own title/seoTitle/desc)
 * - pages with short colliding sidebar titles via `meta.title` (*.index.js)
 *   or `seoTitle:` (frontmatter)
 * - homepages via `Homepage.<lang>.md` frontmatter, `homePage.{title,seoTitle,description}`,
 *   and `branding.description` fallback (never "Home — Documentation of X").
 *
 * Pure module: shared between DefaultLayout.vue and build-time emitters.
 */
import { resolveSubpageMeta } from './frontmatter.js'
import { resolveLocaleMap } from './i18n/locale-map.js'

const SUBPAGE_TITLE_SUFFIX = Object.freeze({
  showcase: Object.freeze({
    'en-US': 'Showcase',
    'pt-BR': 'Demonstração'
  }),
  vs: Object.freeze({
    'en-US': 'Comparison',
    'pt-BR': 'Comparação'
  })
})

const SUBPAGE_DESC_LEAD = Object.freeze({
  showcase: Object.freeze({
    'en-US': (subject) => `Interactive showcase and live examples for ${subject}.`,
    'pt-BR': (subject) => `Demonstração interativa e exemplos práticos de ${subject}.`
  }),
  vs: Object.freeze({
    'en-US': (subject) => `Feature comparison and tradeoffs for ${subject}.`,
    'pt-BR': (subject) => `Comparação de recursos e diferenciais de ${subject}.`
  })
})

const HTML_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})

/**
 * Escape HTML special characters for safe interpolation into `<title>`,
 * `<meta content="...">`, `<link href="...">`, and SSR `<script>` metadata.
 */
export function escapeHtml (value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPE_MAP[ch])
}

function sanitizeMetaKey (key) {
  return String(key ?? '').replace(/[^A-Za-z0-9_.:-]/g, '_')
}

/**
 * Sanitize a Quasar `useMeta()` object for SSR rendering.
 *
 * Quasar's SSR Meta plugin concatenates `title`, attribute/section keys,
 * attribute values, and `window.__Q_META__=${JSON.stringify(data)}` without
 * escaping. Escaping HTML entities and sanitizing keys on SSR prevents
 * attribute/tag breakout and `</script>` injection while client hydration
 * re-applies raw values safely via DOM APIs.
 */
export function sanitizeSsrMeta (metaObject) {
  if (!metaObject || typeof metaObject !== 'object') {
    return metaObject
  }

  const sanitizeAttrRecord = (record) => {
    if (!record || typeof record !== 'object') return record
    const out = {}
    for (const [key, val] of Object.entries(record)) {
      const safeKey = sanitizeMetaKey(key)
      if (!safeKey) continue
      if (typeof val === 'string') {
        out[safeKey] = escapeHtml(val.replace(/[\r\n]/g, ' '))
      } else {
        out[safeKey] = val
      }
    }
    return out
  }

  const sanitizeSection = (section) => {
    if (!section || typeof section !== 'object') return section
    const out = {}
    for (const [name, attrs] of Object.entries(section)) {
      const safeName = sanitizeMetaKey(name)
      if (!safeName) continue
      out[safeName] = sanitizeAttrRecord(attrs)
    }
    return out
  }

  const sanitized = { ...metaObject }
  if (typeof sanitized.title === 'string') {
    sanitized.title = escapeHtml(sanitized.title.replace(/[\r\n]/g, ' '))
  }
  if (sanitized.meta) {
    sanitized.meta = sanitizeSection(sanitized.meta)
  }
  if (sanitized.link) {
    sanitized.link = sanitizeSection(sanitized.link)
  }
  if (sanitized.htmlAttr) {
    sanitized.htmlAttr = sanitizeAttrRecord(sanitized.htmlAttr)
  }
  if (sanitized.bodyAttr) {
    sanitized.bodyAttr = sanitizeAttrRecord(sanitized.bodyAttr)
  }

  return sanitized
}

function resolveExactLocaleMap (value, locale) {
  if (typeof value === 'string') return value.trim()
  if (!value || typeof value !== 'object') return ''
  const raw = value[locale] ?? value['*']
  return typeof raw === 'string' ? raw.trim() : ''
}

function resolveExactSubpageMeta (subpageMeta, subpage, locale) {
  const bySubpage = subpageMeta?.[subpage]
  if (!bySubpage || typeof bySubpage !== 'object') return null
  return bySubpage[locale] || bySubpage['*'] || null
}

function resolveExactDataTitle (data, locale) {
  if (!data || typeof data !== 'object') return ''
  const langData = data[locale] || data['*']
  return typeof langData?.title === 'string' ? langData.title.trim() : ''
}

function resolveDataTitle (data, locale) {
  if (!data || typeof data !== 'object') return ''
  const langData = data[locale] || data['*'] || data['en-US'] || Object.values(data)[0]
  return typeof langData?.title === 'string' ? langData.title.trim() : ''
}

function qualifySubpageTitle (base, subpage, locale) {
  if (!base || subpage === 'overview') return base
  const suffix = resolveSubpageLabel(SUBPAGE_TITLE_SUFFIX, subpage, locale)
  return suffix && !base.toLowerCase().includes(suffix.toLowerCase())
    ? `${base} (${suffix})`
    : base
}

function resolveSubpageLabel (map, subpage, locale) {
  const byLocale = map[subpage]
  if (!byLocale) return null
  return byLocale[locale] || byLocale['en-US'] || null
}

/**
 * Resolve the page's SEO `<title>` (including `— Brand` suffix when appropriate).
 *
 * Exact-locale metadata (`[locale]` or `['*']`) always wins over another
 * locale's override so a partial `en-US` `seoTitle` or `subpageMeta` never
 * clobbers a localized `pt-BR` title.
 */
export function resolvePageSeoTitle ({
  routeMeta = {},
  subpage = 'overview',
  locale = 'en-US',
  brandingName = '',
  isHome = false
} = {}) {
  const brand = String(brandingName || '').trim()
  const exactSubpage = resolveExactSubpageMeta(routeMeta?.subpageMeta, subpage, locale)
  const exactSubpageTitle = String(exactSubpage?.seoTitle || exactSubpage?.title || '').trim()
  const exactSeoTitle = resolveExactLocaleMap(routeMeta?.meta?.title, locale)
  const exactSidebarTitle = resolveExactDataTitle(routeMeta?.data, locale)

  let title = ''
  if (exactSubpageTitle) {
    title = exactSubpageTitle
  } else if (exactSeoTitle) {
    title = qualifySubpageTitle(exactSeoTitle, subpage, locale)
  } else if (exactSidebarTitle) {
    title = qualifySubpageTitle(exactSidebarTitle, subpage, locale)
  } else {
    // ? Active locale has no title of its own — fall back cleanly to default/en-US
    const fallbackSubpage = resolveSubpageMeta(routeMeta?.subpageMeta, subpage, locale)
    const fallbackSubpageTitle = String(fallbackSubpage?.seoTitle || fallbackSubpage?.title || '').trim()
    if (fallbackSubpageTitle) {
      title = fallbackSubpageTitle
    } else {
      const fallbackBase = resolveLocaleMap(routeMeta?.meta?.title, locale).trim()
        || resolveDataTitle(routeMeta?.data, locale)
      title = qualifySubpageTitle(fallbackBase, subpage, locale)
    }
  }

  if (!title) {
    return brand
  }

  if (!brand) {
    return title
  }

  // ? Avoid redundant "Bootgly Documentation — Bootgly" when a custom homepage
  //   seoTitle already includes the brand name
  if (isHome && title.toLowerCase().includes(brand.toLowerCase())) {
    return title
  }

  return `${title} — ${brand}`
}

/**
 * Resolve the page's SEO `<meta name="description">` content.
 *
 * Exact-locale descriptions and subpage overrides take priority over another
 * locale's partial override.
 */
export function resolvePageSeoDescription ({
  routeMeta = {},
  subpage = 'overview',
  locale = 'en-US',
  brandingName = '',
  brandingDescription = '',
  isHome = false
} = {}) {
  const brand = String(brandingName || '').trim()
  const exactSubpage = resolveExactSubpageMeta(routeMeta?.subpageMeta, subpage, locale)
  const exactSubpageDesc = typeof exactSubpage?.description === 'string'
    ? exactSubpage.description.trim()
    : ''

  if (exactSubpageDesc) {
    return exactSubpageDesc
  }

  const exactBaseDesc = resolveExactLocaleMap(routeMeta?.meta?.description, locale)
  const exactSubject = resolveExactLocaleMap(routeMeta?.meta?.title, locale)
    || resolveExactDataTitle(routeMeta?.data, locale)
  const fallbackSubject = resolveLocaleMap(routeMeta?.meta?.title, locale).trim()
    || resolveDataTitle(routeMeta?.data, locale)
    || brand
  const subject = exactSubject || fallbackSubject

  if (subpage !== 'overview') {
    const leadBuilder = resolveSubpageLabel(SUBPAGE_DESC_LEAD, subpage, locale)
    const lead = typeof leadBuilder === 'function' && subject ? leadBuilder(subject) : ''
    if (exactBaseDesc) {
      return lead ? `${lead} ${exactBaseDesc}` : exactBaseDesc
    }
    if (exactSubject && lead) {
      return lead
    }
    // ? Active locale has neither a subpage override nor its own description/subject:
    //   fall back to default locale's subpage override or description
    const fallbackSubpage = resolveSubpageMeta(routeMeta?.subpageMeta, subpage, locale)
    const fallbackSubpageDesc = typeof fallbackSubpage?.description === 'string'
      ? fallbackSubpage.description.trim()
      : ''
    if (fallbackSubpageDesc) {
      return fallbackSubpageDesc
    }
    const fallbackBaseDesc = resolveLocaleMap(routeMeta?.meta?.description, locale).trim()
    if (lead && fallbackBaseDesc) {
      return `${lead} ${fallbackBaseDesc}`
    }
    if (lead) {
      return lead
    }
  }

  if (exactBaseDesc) {
    return exactBaseDesc
  }

  const fallbackBaseDesc = resolveLocaleMap(routeMeta?.meta?.description, locale).trim()
  if (fallbackBaseDesc) {
    return fallbackBaseDesc
  }

  if (isHome) {
    const brandDesc = resolveExactLocaleMap(brandingDescription, locale)
      || resolveLocaleMap(brandingDescription, locale).trim()
    if (brandDesc) {
      return brandDesc
    }
  }

  const isPt = String(locale || '').toLowerCase().startsWith('pt')
  if (subject && brand && !isHome) {
    return isPt
      ? `${subject} — Documentação ${brand}`
      : `${subject} — Documentation of ${brand}`
  }

  if (brand) {
    return isPt
      ? `Documentação ${brand}`
      : `Documentation of ${brand}`
  }

  return ''
}
