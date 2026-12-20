/**
 * Client-side support for pre-compiled page tokens — deliberately tiny.
 *
 * Pages compiled at build time ship their KaTeX HTML already rendered, so the
 * client only ever needs the KaTeX stylesheet — never the engine. DPageSection
 * imports THIS module statically; the markdown-it tokenizer graph stays out of
 * its chunk (it is lazy-loaded only for raw string sources, i.e. dev mode).
 */
import { localizeDocHref } from '../i18n/routing.js'

let mathCssPromise = null

export const loadMathCss = () => {
  if (mathCssPromise === null) {
    mathCssPromise = import('katex/dist/katex.min.css').catch((error) => {
      mathCssPromise = null
      console.warn('[docsector] Failed to load math stylesheet', error)
    })
  }

  return mathCssPromise
}

/**
 * Whether a page source value is a build-time compiled tokens module
 * (`{ v, math, heading, tokens }`) instead of a raw markdown string.
 */
export const isCompiledPageSource = (value) => {
  return typeof value === 'object' && value !== null &&
    typeof value.tokens === 'string' && typeof value.v === 'number'
}

function stripControlChars (value) {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code > 0x1f && code !== 0x7f) {
      out += value[i]
    }
  }
  return out
}

function relocalizeSingleHref (href, fromPrefix, toLocale, localeRouting) {
  if (typeof href !== 'string') return href
  const trimmed = href.trim()
  if (trimmed === '' || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return href
  }

  let candidate = trimmed
  if (fromPrefix) {
    const lowerPrefix = fromPrefix.toLowerCase()
    const lowerCandidate = candidate.toLowerCase()
    if (lowerCandidate === lowerPrefix) {
      candidate = '/'
    } else if (lowerCandidate.startsWith(`${lowerPrefix}/`)) {
      candidate = candidate.slice(fromPrefix.length) || '/'
    } else if (lowerCandidate.startsWith(`${lowerPrefix}?`) || lowerCandidate.startsWith(`${lowerPrefix}#`)) {
      candidate = `/${candidate.slice(fromPrefix.length)}`
    }

    // ? Sanitize the sliced remainder so `/en//evil.com`, `/en/\evil.com`, or
    //   `/pt/\t/evil.com` can NEVER turn a same-origin link into an external
    //   protocol-relative open redirect.
    const clean = stripControlChars(candidate)
    const hashIdx = clean.indexOf('#')
    const hash = hashIdx >= 0 ? clean.slice(hashIdx) : ''
    const withoutHash = hashIdx >= 0 ? clean.slice(0, hashIdx) : clean
    const queryIdx = withoutHash.indexOf('?')
    const search = queryIdx >= 0 ? withoutHash.slice(queryIdx) : ''
    const rawPathname = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash
    const safePathname = rawPathname.replace(/\\/g, '/').replace(/^\/+/, '/') || '/'
    candidate = `${safePathname}${search}${hash}`
  }

  return localizeDocHref(candidate, toLocale, localeRouting)
}

const NAMED_HREF_ENTITIES = Object.freeze({
  sol: '/',
  bsol: '\\',
  tab: '\t',
  newline: '\n',
  amp: '&'
})

function decodeHrefEntities (value) {
  if (!value.includes('&')) return value
  return value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(sol|bsol|tab|newline|amp));?/gi, (match, hex, dec, named) => {
    if (hex) {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    if (dec) {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return NAMED_HREF_ENTITIES[named.toLowerCase()] ?? match
  })
}

function escapeHrefAttr (value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function rewriteHtmlHrefs (html, fromPrefix, toLocale, localeRouting) {
  if (typeof html !== 'string' || !html.includes('href=')) {
    return html
  }

  return html.replace(/(<a\b[^>]*?\bhref=)(["'])([^"']+)\2/gi, (match, prefix, quote, href) => {
    const decoded = decodeHrefEntities(href)
    const rewritten = relocalizeSingleHref(decoded, fromPrefix, toLocale, localeRouting)
    if (rewritten === decoded) return match
    return `${prefix}${quote}${escapeHrefAttr(rewritten)}${quote}`
  })
}

// ? Non-HTML raw source blocks whose `content` must never be rewritten
//   (e.g. `<a href="/users/profile">` inside a fenced HTML code block or Mermaid)
const SKIP_RELOCALIZE_TAGS = new Set([
  'code',
  'mermaid',
  'api'
])
const HTML_TOKEN_FIELDS = new Set(['content', 'html', 'questionHTML', 'labelHTML', 'titleHTML', 'caption', 'captionHtml'])
const LINK_ITEM_FIELDS = new Set(['to', 'href'])

function relocalizeNode (node, fromPrefix, toLocale, localeRouting) {
  if (Array.isArray(node)) {
    return node.map(item => relocalizeNode(item, fromPrefix, toLocale, localeRouting))
  }

  if (!node || typeof node !== 'object') {
    return node
  }

  if (typeof node.tag === 'string' && SKIP_RELOCALIZE_TAGS.has(node.tag)) {
    return node
  }

  let changed = false
  const out = {}
  for (const [key, value] of Object.entries(node)) {
    let nextValue = value
    if (typeof value === 'string') {
      if (HTML_TOKEN_FIELDS.has(key)) {
        nextValue = rewriteHtmlHrefs(value, fromPrefix, toLocale, localeRouting)
      } else if (LINK_ITEM_FIELDS.has(key)) {
        nextValue = relocalizeSingleHref(value, fromPrefix, toLocale, localeRouting)
      }
    } else if (value && typeof value === 'object') {
      nextValue = relocalizeNode(value, fromPrefix, toLocale, localeRouting)
    }

    if (nextValue !== value) changed = true
    out[key] = nextValue
  }

  return changed ? out : node
}

/**
 * Re-localize internal doc links inside a parsed compiled-token list when a
 * build-compiled fallback page (e.g. `en-US`) is rendered under a different
 * active locale (e.g. `/pt/`). No-op when locales match or strategy is `no_prefix`.
 */
export const relocalizeCompiledTokens = (tokens, fromLocale, toLocale, localeRouting) => {
  if (!Array.isArray(tokens) || !localeRouting || localeRouting.strategy === 'no_prefix') {
    return tokens
  }
  if (!toLocale || fromLocale === toLocale) {
    return tokens
  }

  const fromDescriptor = fromLocale ? localeRouting.byLocale.get(fromLocale) : null
  const fromPrefix = fromDescriptor?.prefix || ''

  return relocalizeNode(tokens, fromPrefix, toLocale, localeRouting)
}

/**
 * Parse the token list of a compiled page source. The tokens travel as a JSON
 * string so vue-i18n never deep-proxies hundreds of token objects reactively.
 */
export const parseCompiledPageTokens = (compiled, options = null) => {
  try {
    const tokens = JSON.parse(compiled.tokens)
    if (!Array.isArray(tokens)) {
      return []
    }

    if (options?.locale && options?.localeRouting) {
      const compiledLocale = compiled.locale || options.localeRouting.defaultLocale
      return relocalizeCompiledTokens(tokens, compiledLocale, options.locale, options.localeRouting)
    }

    return tokens
  } catch (error) {
    console.warn('[docsector] Failed to parse compiled page tokens', error)
    return []
  }
}
