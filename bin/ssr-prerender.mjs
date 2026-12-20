/**
 * Docsector Reader — SSR prerender loop.
 *
 * Runs after `quasar build -m ssr`: imports the generated server entry, renders
 * every documented route to a static, hydration-ready HTML file (fragment
 * anchors included) inside dist/ssr/client, emits the Early Hints Link rules,
 * and finally moves the client bundle to dist/spa so static hosts keep their
 * configured output directory. The Node webserver is never deployed.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import * as AgentSearch from '../src/agent-search.js'
import * as DocumentHeaders from '../src/document-headers.js'
import { normalizeLocaleRouting } from '../src/i18n/routing.js'
import { buildWebMcpInlineScript } from '../src/webmcp-tools.js'

// ? A neutral desktop UA: Quasar Platform only uses it for body classes, which
//   live outside the Vue app and are re-synced by the client on boot
const PRERENDER_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 DocsectorPrerender'

const cssRE = /\.css$/

// : Mirrors src-ssr/server.js renderPreloadTag (that module needs the Vite
//   `#q-app` alias and cannot be imported under plain Node) — reduced to
//   stylesheets only. JS: the first paint is server-rendered, so preloading
//   chunks only steals slow-link bandwidth from the render-blocking CSS
//   (measured −1s FCP on slow-4G). Fonts: font-display: optional paints the
//   metric-matched fallback regardless, while a preloaded font is chained
//   into the text LCP dependency graph by Lighthouse's simulator (measured
//   −600ms LCP without it); the @font-face fetch still warms the cache.
function preloadTag (file) {
  if (cssRE.test(file) === true) {
    return `<link rel="stylesheet" href="${file}" crossorigin>`
  }

  return ''
}

// : Content first, interactivity second: drop every JS modulepreload the
//   bundler emitted and demote the entry module fetch, so the render-blocking
//   CSS owns the pipe until the server-rendered page has painted
function prioritizePaint (html) {
  return html
    .replace(/<link rel="?modulepreload"?[^>]*>/g, '')
    .replace(/(<script type="?module"?)(?=[^>]*\bsrc=)/, '$1 fetchpriority=low')
}

// : Quiet the History API during startup. vue-router's install performs two
//   same-document replaceState calls (state seeding + initial-navigation
//   finalization) — headless agent checkers built on puppeteer abort their
//   in-flight evaluates when those navigations fire ("Execution context was
//   destroyed"), and our low-priority entry pushes them right into that
//   window. Seeding the exact state vue-router would write makes it skip the
//   first call natively, and the wrapper drops the second (a value-identical
//   self-write). Different urls or states — scroll saves, hash changes, real
//   navigations — always pass through.
const HISTORY_SEED_SCRIPT = '<script>(function(){try{' +
  'if(history.state)return;' +
  'var loc=location;' +
  'var seed={back:null,current:loc.pathname+loc.search+loc.hash,forward:null,position:history.length-1,replaced:true,scroll:null};' +
  'history.replaceState(seed,"");' +
  'var orig=history.replaceState.bind(history);' +
  'var KEYS=["back","current","forward","position","replaced","scroll"];' +
  'function same(a,b){if(!a||!b)return false;for(var i=0;i<KEYS.length;i++){if(JSON.stringify(a[KEYS[i]])!==JSON.stringify(b[KEYS[i]]))return false}return true}' +
  'history.replaceState=function(state,title,url){' +
  'try{if(url!=null&&new URL(url,loc.href).href===loc.href&&same(state,history.state))return}catch(e){}' +
  'return orig(state,title,url)};' +
  '}catch(e){}})()</' + 'script>'

// : useMeta renders the per-route <title> + description/OG/Twitter tags, but
//   the template's static defaults stay behind them — duplicated tags in
//   every head. Keep the rendered (data-qmeta) tag and drop its static twin;
//   statics without a rendered counterpart survive as fallbacks.
/**
 * Turn a rendered page into the 404 shell: same head/assets, but an EMPTY
 * `#q-app` container so hydration never mismatches (boot/hydration only flags
 * hydration when the container has children — empty means clean client
 * render), and no canonical tag (a not-found page has no canonical URL).
 */
function isNotFoundStrippedLink (tag) {
  if (/\brel=(?:"canonical"|'canonical'|canonical)(?=[\s/>])/i.test(tag)) {
    return true
  }
  return /\brel=(?:"alternate"|'alternate'|alternate)(?=[\s/>])/i.test(tag) &&
    /\bhreflang=/i.test(tag)
}

function findBalancedJsonObjectEnd (input, jsonStart) {
  if (input[jsonStart] !== '{') {
    return -1
  }

  let depth = 0
  let inString = false
  let escaped = false

  for (let i = jsonStart; i < input.length; i++) {
    const ch = input[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }

    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        return i + 1
      }
    }
  }

  return -1
}

function transformQMetaScripts (html, transformJson) {
  const input = String(html || '')
  const openRe = /<script\b[^>]*\bid=(?:"qmeta-init"|'qmeta-init'|qmeta-init(?=[\s/>]))[^>]*>\s*window\.__Q_META__\s*=\s*/gi

  let cursor = 0
  let out = ''
  let match
  while ((match = openRe.exec(input)) !== null) {
    const jsonStart = match.index + match[0].length
    const jsonEnd = findBalancedJsonObjectEnd(input, jsonStart)
    if (jsonEnd === -1) {
      continue
    }

    const rawJson = input.slice(jsonStart, jsonEnd)
    const replaced = transformJson(rawJson)
    out += input.slice(cursor, jsonStart) + replaced
    cursor = jsonEnd
    openRe.lastIndex = jsonEnd
  }

  return cursor === 0 ? input : (out + input.slice(cursor))
}

function pruneNotFoundQMetaLinks (rawJson) {
  try {
    const parsed = JSON.parse(rawJson)
    if (parsed && typeof parsed.link === 'object' && parsed.link !== null) {
      for (const [key, attrs] of Object.entries(parsed.link)) {
        const rel = String(attrs?.rel || '').toLowerCase()
        if (rel === 'canonical' || (rel === 'alternate' && attrs?.hreflang !== undefined)) {
          delete parsed.link[key]
        }
      }
    }
    return JSON.stringify(parsed).replace(/</g, '\\u003c')
  } catch {
    return rawJson.replace(/</g, '\\u003c')
  }
}

export function buildNotFoundShell (html) {
  const withoutSeoLinks = String(html || '')
    .replace(/<link\b[^>]*>/gi, tag => (isNotFoundStrippedLink(tag) ? '' : tag))
  // ? Keep window.__Q_META__.link in sync with the stripped <head> tags so
  //   Quasar Meta.js never throws TypeError on `.querySelector(...).remove()`
  //   when hydrating a 404 route.
  const syncedMeta = transformQMetaScripts(withoutSeoLinks, pruneNotFoundQMetaLinks)
  // ? the bundler minifies attributes (id=q-app, quote-less) while dev output
  //   keeps quotes — match both
  const openTag = syncedMeta.match(/<div id=(?:"q-app"|'q-app'|q-app)>/)
  if (openTag === null) return syncedMeta
  const start = openTag.index
  const marker = openTag[0]

  // ? balanced-div scan — the container nests arbitrarily deep, a regex can't
  const divTag = /<\/?div\b/g
  divTag.lastIndex = start + marker.length
  let depth = 1
  let match
  while ((match = divTag.exec(syncedMeta)) !== null) {
    depth += syncedMeta[match.index + 1] === '/' ? -1 : 1
    if (depth === 0) {
      return syncedMeta.slice(0, start + marker.length) + syncedMeta.slice(match.index)
    }
  }

  return syncedMeta
}

/**
 * Defense-in-depth: escape `<` inside every Quasar SSR `<script id="qmeta-init">`
 * JSON payload using a balanced JSON walker (never fooled by `</script>` inside
 * a string literal) so metadata can never break out of the script element.
 */
export function escapeQMetaScript (html) {
  return transformQMetaScripts(html, rawJson => rawJson.replace(/</g, '\\u003c'))
}

export function dedupeMeta (html) {
  const headEnd = html.indexOf('</head>')
  if (headEnd === -1) {
    return html
  }

  let head = html.slice(0, headEnd)
  const rest = html.slice(headEnd)

  // # <title>: the rendered one comes first — drop later twins
  const titles = [...head.matchAll(/<title>[\s\S]*?<\/title>/g)]
  for (const extra of titles.slice(1)) {
    head = head.replace(extra[0], '')
  }

  // # meta: drop static tags whose name/property has a rendered counterpart
  const metaRE = /<meta [^>]*?(?:name|property)=("?)([^">\s]+)\1[^>]*>/g
  const rendered = new Set()
  for (const match of head.matchAll(metaRE)) {
    if (match[0].includes('data-qmeta')) {
      rendered.add(match[2])
    }
  }
  if (rendered.size > 0) {
    head = head.replace(metaRE, (tag, _quote, key) =>
      rendered.has(key) && !tag.includes('data-qmeta') ? '' : tag)
  }

  return head + rest
}

export async function prerenderSsr ({ projectRoot, packageRoot }) {
  const ssrDir = resolve(projectRoot, 'dist', 'ssr')
  const clientDir = resolve(ssrDir, 'client')
  const serverEntryPath = resolve(ssrDir, 'server', 'server-entry.js')
  const renderTemplatePath = resolve(ssrDir, 'render-template.js')
  const manifestPath = resolve(ssrDir, 'quasar.manifest.json')

  for (const required of [clientDir, serverEntryPath, renderTemplatePath, manifestPath]) {
    if (!existsSync(required)) {
      throw new Error(`SSR prerender: missing build artifact ${required}`)
    }
  }

  const { renderToString } = await import('vue/server-renderer')
  const { default: serverEntry } = await import(pathToFileURL(serverEntryPath).href)
  const { default: renderTemplate } = await import(pathToFileURL(renderTemplatePath).href)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'))

  const factoryUrl = pathToFileURL(resolve(packageRoot, 'src', 'quasar.factory.js')).href
  const { buildPageRoutePath, loadBooksRegistry } = await import(factoryUrl)

  const configUrl = pathToFileURL(resolve(projectRoot, 'docsector.config.js')).href
  const { default: config } = await import(configUrl)
  const agentSearch = AgentSearch.normalize(config)

  // ! WebMCP tools register at HTML-parse time via this inline script — the
  //   low-priority entry bundle arrives seconds later on slow links, and
  //   agent checkers time out waiting for a runtime-only registration. The
  //   app connects the real implementations once it boots (empty when the
  //   webMcp feature is disabled).
  const headInline = HISTORY_SEED_SCRIPT + buildWebMcpInlineScript(config)
  const injectHeadScripts = (html) => html.replace('<head>', `<head>${headInline}`)

  // @ Preload tags for the modules a render actually used (webserver parity)
  const renderPreloads = (modules) => {
    let output = ''
    const seen = new Set()

    for (const mod of modules || []) {
      const files = manifest[mod]
      if (files === undefined) continue

      for (const file of files) {
        if (seen.has(file)) continue
        seen.add(file)

        const base = file.split('/').pop()
        if (manifest[base] !== undefined) {
          for (const dependency of manifest[base]) {
            if (!seen.has(dependency)) {
              output += preloadTag(dependency)
              seen.add(dependency)
            }
          }
        }

        output += preloadTag(file)
      }
    }

    return output
  }

  const render = async (url) => {
    const onRendered = []
    const ssrContext = {
      req: {
        url,
        headers: {
          'user-agent': PRERENDER_USER_AGENT,
          accept: 'text/html'
        }
      },
      res: {
        setHeader () {},
        getHeader () { return undefined }
      },
      _meta: {},
      onRendered: (fn) => { onRendered.push(fn) }
    }

    const app = await serverEntry(ssrContext)
    const runtimePageContent = await renderToString(app, ssrContext)

    onRendered.forEach((fn) => { fn() })
    if (typeof ssrContext.rendered === 'function') {
      ssrContext.rendered()
    }

    ssrContext._meta.runtimePageContent = runtimePageContent
    ssrContext._meta.endingHeadTags += renderPreloads(ssrContext.modules)

    // ? after renderTemplate so Quasar's HTML minifier never strips quotes off
    //   the verification meta or the data-* note attributes
    return AgentSearch.inject(
      escapeQMetaScript(injectHeadScripts(dedupeMeta(prioritizePaint(renderTemplate(ssrContext))))),
      agentSearch
    )
  }

  // ! Route worklist — canonical doc pages × every configured URL locale.
  //   Shortcut pages (config.link.to), bare page paths and slash-less URLs are
  //   handled via real HTTP 301 redirects in functions/_middleware.js + _redirects
  //   so only ONE canonical index.html exists per route per locale.
  const { pageEntries } = await loadBooksRegistry(projectRoot)
  const localeRouting = normalizeLocaleRouting(config)
  const renderLocales = localeRouting.strategy === 'no_prefix'
    ? [localeRouting.byLocale.get(localeRouting.defaultLocale)]
    : localeRouting.locales

  const baseRoutes = []
  let linkRouteCount = 0

  for (const entry of pageEntries) {
    const { page } = entry
    if (page.config === null) continue
    if (page.config.status === 'empty') continue

    const linkTarget = typeof page.config?.link?.to === 'string' ? page.config.link.to.trim() : ''
    if (linkTarget.length > 0) {
      linkRouteCount++
      continue
    }

    const subpages = ['overview']
    if (page.config.subpages?.showcase) subpages.push('showcase')
    if (page.config.subpages?.vs) subpages.push('vs')

    for (const subpage of subpages) {
      baseRoutes.push({
        routePath: buildPageRoutePath(entry, subpage)
      })
    }
  }

  const routes = []
  for (const localeEntry of renderLocales) {
    const prefixSegment = localeEntry?.segment || ''
    for (const baseRoute of baseRoutes) {
      routes.push({
        routePath: prefixSegment ? `${prefixSegment}/${baseRoute.routePath}` : baseRoute.routePath,
        locale: localeEntry?.value || localeRouting.defaultLocale
      })
    }
  }

  // @@ Render every canonical route once (trailing slash matches client hydration)
  let rendered = 0
  let failed = 0
  let firstHtml = null
  const writtenPaths = []

  for (const route of routes) {
    try {
      const html = await render(`/${route.routePath}/`)
      if (firstHtml === null) firstHtml = html

      const dir = resolve(clientDir, route.routePath)
      mkdirSync(dir, { recursive: true })
      writeFileSync(resolve(dir, 'index.html'), html)
      writtenPaths.push(route.routePath)

      rendered++
      if (rendered % 50 === 0) {
        console.log(`\x1b[36m[docsector]\x1b[0m SSR prerender: ${rendered}/${routes.length} routes`)
      }
    } catch (error) {
      failed++
      console.warn(`\x1b[33m[docsector]\x1b[0m SSR prerender failed for /${route.routePath}/: ${error?.message || error}`)
    }
  }

  // @ Homepages (one per URL locale) + 404.html shell from default locale home
  let notFoundWritten = false
  for (const localeEntry of renderLocales) {
    const prefixSegment = localeEntry?.segment || ''
    const homeUrl = prefixSegment ? `/${prefixSegment}/` : '/'

    try {
      const html = await render(homeUrl)
      if (firstHtml === null) firstHtml = html

      if (prefixSegment) {
        const homeDir = resolve(clientDir, prefixSegment)
        mkdirSync(homeDir, { recursive: true })
        writeFileSync(resolve(homeDir, 'index.html'), html)
        writtenPaths.push(prefixSegment)
      } else {
        writeFileSync(resolve(clientDir, 'index.html'), html)
      }
      rendered++

      // @ 404.html — its PRESENCE switches Cloudflare Pages out of SPA-fallback
      //   mode: a missing /assets/*.js then answers a real 404 (a clean network
      //   error the stale-entry recovery script catches) instead of 200 HTML
      //   that fails MIME checking and gets cached under an immutable rule.
      //   Unknown page routes serve this shell with status 404 — the app boots
      //   client-side and the router shows its own not-found view.
      if (!notFoundWritten && (localeEntry?.isDefault || !prefixSegment)) {
        writeFileSync(resolve(clientDir, '404.html'), buildNotFoundShell(html))
        notFoundWritten = true
      }
    } catch (error) {
      failed++
      console.warn(`\x1b[33m[docsector]\x1b[0m SSR prerender failed for ${homeUrl}: ${error?.message || error}`)
    }
  }

  if (!notFoundWritten && firstHtml !== null) {
    writeFileSync(resolve(clientDir, '404.html'), buildNotFoundShell(firstHtml))
  }

  console.log(`\x1b[36m[docsector]\x1b[0m SSR prerender: ${rendered} canonical routes rendered across ${renderLocales.length} locale(s) (${failed} failed, ${linkRouteCount} 301 shortcuts)`)

  // @ Early Hints: the critical wave is identical for every route — lift it
  //   from the first rendered head and expose it as per-book Link rules.
  //   Stylesheets only: hinting JS/fonts would refill the pipe the
  //   modulepreload strip just cleared for the render-blocking CSS
  // ! the cache rules are NOT gated on Early Hints: after a redeploy a cached
  //   HTML would reference hashed chunks that no longer exist (dead first
  //   paint) — must-revalidate documents are load-bearing even when no Link
  //   header is emitted. Only the Link line itself is conditional.
  {
    let link = null
    if (config.linkHeaders?.earlyHints !== false && firstHtml !== null) {
      const head = firstHtml.slice(0, firstHtml.indexOf('</head>'))
      const targets = []
      // ? the bundler emits minified (quote-less) attributes, the SSR preloads
      //   emit quoted ones — match both
      const linkPattern = /<link rel="?stylesheet"?[^>]*href="?([^">\s]+)"?[^>]*>/g

      let match
      while ((match = linkPattern.exec(head)) !== null) {
        targets.push(`<${match[1]}>; rel=preload; as=style; crossorigin`)
      }

      if (targets.length > 0) {
        link = targets.join(', ')
      }
    }

    // ? covers every book wildcard (/guide/*), locale prefix (/pt and /pt/*),
    //   standalone pages (/sponsors/*), and root ('/', '/index.html')
    const paths = DocumentHeaders.list(writtenPaths)
    const searchLink = AgentSearch.link(agentSearch)
    const entries = paths
      .map((path) => {
        const lines = []
        if (link !== null) lines.push(`  Link: ${link}`)
        if (searchLink.length > 0) lines.push(`  Link: ${searchLink}`)
        lines.push('  Cache-Control: public, max-age=0, must-revalidate')
        return [path, lines]
      })
      .concat([
        ['/*.md', ['  X-Robots-Tag: noindex']],
        ['/assets/*', ['  Cache-Control: public, max-age=31536000, immutable']]
      ])

    const headersPath = resolve(clientDir, '_headers')
    const currentHeaders = existsSync(headersPath) ? readFileSync(headersPath, 'utf-8') : ''

    writeFileSync(headersPath, DocumentHeaders.merge(currentHeaders, entries))
    console.log(`\x1b[36m[docsector]\x1b[0m Added ${link !== null ? 'Early Hints Link + ' : ''}cache rules for ${paths.length} path patterns`)
  }

  // : Deployable output goes back to dist/spa — static hosts keep their
  //   configured output directory; the Node server pieces are build-only
  const spaDir = resolve(projectRoot, 'dist', 'spa')
  rmSync(spaDir, { recursive: true, force: true })
  renameSync(clientDir, spaDir)
  rmSync(ssrDir, { recursive: true, force: true })
  console.log('\x1b[36m[docsector]\x1b[0m SSR client bundle moved to dist/spa (deploy-ready)')

  return { rendered, failed }
}
