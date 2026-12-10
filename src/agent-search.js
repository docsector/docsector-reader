/**
 * Docsector agent search — publishes an external search endpoint to AI agents
 *
 * `agentSearch` in docsector.config.js is opt-in:
 *
 *   agentSearch: {
 *     endpoint: 'https://search.example/ask?siteKey=KEY', // absolute http(s) URL
 *     verification: { name: 'search-site-verification', content: 'KEY' }, // optional
 *     attribute: 'data-search-ask',  // optional — marks the hidden note
 *     title: 'Search docs.example'   // optional — Link header title
 *   }
 *
 * One endpoint feeds every surface, built here so they never drift:
 *   - a verification `<meta>` in the head of every prerendered page;
 *   - a visually hidden note at the top of `<body>` (text-only readers see it,
 *     people and screen readers do not);
 *   - a `## Search` section in llms.txt / llms-full.txt and on top of every
 *     static .md page;
 *   - a `Link: <endpoint>; rel="search"` header on every document.
 *
 * Pure: no Vue, no Node APIs, never throws; warnings go through `onWarning`.
 * Shared by the build (quasar.factory.js, ssr-prerender.mjs) and the client
 * (copy page strips the section back out of the static .md).
 */

// ? no ASCII control chars, whitespace, angle brackets or quotes — the URL
//   lands verbatim inside a `Link: <…>` header and a markdown line
const HTTP_URL = /^https?:\/\/[^\s<>"]+$/i
const DATA_ATTRIBUTE = /^data-[a-z0-9]+(?:-[a-z0-9]+)*$/
const DEFAULT_ATTRIBUTE = 'data-agent-search'
const NOT_FOUND_BODY = '# 404 — Page Not Found\n\nThe requested documentation page could not be found.\n'

// ? the note is outside `#q-app` and must stay invisible before ANY app CSS
//   loads (404 shell, standalone layouts) — an inline style, not a class
const HIDDEN_STYLE = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0'

const isFilledString = (value) => typeof value === 'string' && value.trim() !== ''

function hasControlChar (value) {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function warn (onWarning, message) {
  if (typeof onWarning === 'function') {
    onWarning(message)
  }
}

function escapeHtml (value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// : the host of an absolute URL, or '' when it does not parse
function hostOf (url) {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/**
 * Normalize `config.agentSearch`.
 *
 * @param {Object} [config] - the whole docsector config
 * @param {Object} [options]
 * @param {Function} [options.onWarning] - receives one message per ignored value
 * @returns {null|{endpoint: string, title: string, verification: null|{name: string, content: string}, attribute: string, index: null|string}}
 *   null when the section is absent, disabled or has no valid endpoint
 */
export function normalize (config = {}, { onWarning } = {}) {
  const section = config?.agentSearch
  if (section === undefined || section === null || section === false) return null
  if (typeof section !== 'object' || Array.isArray(section)) {
    warn(onWarning, 'agentSearch must be an object — ignored')
    return null
  }
  if (section.enabled === false) return null

  const endpoint = typeof section.endpoint === 'string' ? section.endpoint.trim() : ''
  if (!HTTP_URL.test(endpoint) || hasControlChar(endpoint) || hostOf(endpoint) === '') {
    warn(onWarning, 'agentSearch.endpoint must be an absolute http(s) URL — agent search disabled')
    return null
  }

  let verification = null
  if (section.verification !== undefined && section.verification !== null) {
    const { name, content } = section.verification || {}
    if (isFilledString(name) && isFilledString(content) && !hasControlChar(name) && !hasControlChar(content)) {
      verification = { name: name.trim(), content: content.trim() }
    } else {
      warn(onWarning, 'agentSearch.verification needs single-line name and content strings — ignored')
    }
  }

  let attribute = DEFAULT_ATTRIBUTE
  if (section.attribute !== undefined && section.attribute !== null) {
    if (typeof section.attribute === 'string' && DATA_ATTRIBUTE.test(section.attribute)) {
      attribute = section.attribute
    } else {
      warn(onWarning, `agentSearch.attribute must be a lowercase data-* attribute name — using ${DEFAULT_ATTRIBUTE}`)
    }
  }

  // ? llms.txt is only generated when siteUrl is set
  const siteUrl = typeof config.siteUrl === 'string' ? config.siteUrl.trim().replace(/\/+$/, '') : ''
  const index = siteUrl ? `${siteUrl}/llms.txt` : null

  const host = hostOf(siteUrl)
  const defaultTitle = host ? `Search ${host}` : 'Search'
  let title = defaultTitle
  if (section.title !== undefined && section.title !== null) {
    if (isFilledString(section.title) && !hasControlChar(section.title)) {
      title = section.title.trim()
    } else {
      warn(onWarning, `agentSearch.title must be a non-empty single-line string — using "${defaultTitle}"`)
    }
  }

  return { endpoint, title, verification, attribute, index }
}

// : "This site has a search endpoint: …" — plain text (unescaped)
export function describe (search) {
  const separator = search.endpoint.includes('?') ? '&' : '?'
  return `This site has a search endpoint: ${search.endpoint}${separator}query=<URL-encoded question>. It returns documentation that answers the question, with a source link for each part. No API key is needed. If nothing matches, it says so.`
}

// : "Page index: …" — plain text, null without llms.txt
export function point (search) {
  return search.index
    ? `Page index: ${search.index}. Add .md to any page URL for its Markdown.`
    : null
}

/**
 * The `## Search` section for llms.txt and llms-full.txt (ends with a blank line).
 */
export function list (search) {
  return `## Search\n\n${describe(search)}\n\n`
}

/**
 * The `## Search` section on top of every static .md page (ends with a blank line).
 */
export function section (search) {
  const index = point(search)
  return `## Search\n\n${index ? `${index}\n\n` : ''}${describe(search)}\n\n`
}

/**
 * Put the `## Search` section on top of a markdown page.
 */
export function prepend (markdown, search) {
  if (search === null) return markdown
  return section(search) + markdown
}

/**
 * The markdown 404 page, with the `## Search` section on top when configured.
 */
export function notFound (search) {
  return prepend(NOT_FOUND_BODY, search)
}

/**
 * Take the `## Search` section back off a markdown page (copy page keeps the
 * reader's markdown pristine). Markdown without it comes back unchanged.
 */
export function strip (markdown, search) {
  if (search === null || typeof markdown !== 'string') return markdown
  const prefix = section(search)
  return markdown.startsWith(prefix) ? markdown.slice(prefix.length) : markdown
}

/**
 * The verification `<meta>` for `<head>`, or '' without verification.
 */
export function meta (search) {
  if (search === null || search.verification === null) return ''
  return `<meta name="${escapeHtml(search.verification.name)}" content="${escapeHtml(search.verification.content)}">`
}

/**
 * The visually hidden note for the top of `<body>` — server-rendered HTML only.
 */
export function note (search) {
  if (search === null) return ''
  const index = point(search)
  return [
    `<blockquote ${search.attribute}="true" aria-hidden="true" style="${HIDDEN_STYLE}">`,
    '<h2>Search</h2>',
    index ? `<p>${escapeHtml(index)}</p>` : '',
    `<p>${escapeHtml(describe(search))}</p>`,
    '</blockquote>'
  ].join('')
}

/**
 * Inject the meta into `</head>` and the note right after `<body …>`.
 */
export function inject (html, search) {
  if (search === null || typeof html !== 'string') return html
  const tag = meta(search)
  let output = tag ? html.replace(/<\/head>/i, (close) => `${tag}${close}`) : html
  output = output.replace(/<body\b[^>]*>/i, (open) => `${open}${note(search)}`)
  return output
}

/**
 * The `Link` header value advertising the endpoint (RFC 8288 `rel="search"`).
 */
export function link (search) {
  if (search === null) return ''
  const title = search.title.replace(/["\\]/g, '\\$&')
  return `<${search.endpoint}>; rel="search"; type="text/plain"; title="${title}"`
}
