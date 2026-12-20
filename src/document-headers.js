/**
 * Docsector document headers — the path patterns of the cache (and Early
 * Hints) rules written to dist/_headers for the prerendered documents.
 *
 * One wildcard per first route segment (`/guide/*`) covers every document of
 * a book. A document that IS a first segment — the bare path of a standalone
 * page, served as `sponsors/index.html` and `sponsors.html` — also gets an
 * exact rule (`/sponsors`), because `/sponsors/*` never matches it. The home
 * page closes the list.
 *
 * Pure: shared by the SPA meta prerender and the SSR prerender.
 */

// : the rule paths for `paths` (written document paths, with or without
//   slashes), sorted and unique, then '/' and '/index.html'
export function list (paths = []) {
  const rules = new Set()

  for (const raw of paths) {
    const path = String(raw ?? '').replace(/^\/+|\/+$/g, '')
    if (path === '') continue

    const segments = path.split('/')
    rules.add(segments.length === 1 ? `/${path}` : `/${segments[0]}/*`)
  }

  return [...rules].sort().concat(['/', '/index.html'])
}

/**
 * Merge `[path, headerLines]` entries into an existing `_headers` file content.
 *
 * Cloudflare Pages lets the LAST rule matching a path own a header name —
 * appending a second `/` block would clobber the homepage's agent-discovery
 * `Link` headers (`api-catalog`, `service-doc`, ...). Merging into the
 * existing path block stacks `Link` values while replacing `Cache-Control`
 * (which Pages would otherwise comma-join into conflicting directives).
 */
export function merge (existing = '', entries = []) {
  const blocks = []
  const byPath = new Map()

  for (const chunk of String(existing ?? '').split(/\n{2,}/)) {
    const trimmed = chunk.trimEnd()
    if (trimmed === '') continue

    const [pathLine, ...headerLines] = trimmed.split('\n')
    const block = { path: pathLine.trim(), lines: headerLines }
    blocks.push(block)
    byPath.set(block.path, block)
  }

  for (const [path, lines] of entries) {
    const target = byPath.get(path)
    if (target !== undefined) {
      const addsCacheControl = lines.some((line) => /^\s*cache-control:/i.test(line))
      if (addsCacheControl) {
        target.lines = target.lines.filter((line) => !/^\s*cache-control:/i.test(line))
      }
      const existingSet = new Set(target.lines.map((line) => line.trim()))
      for (const line of lines) {
        const trimmed = line.trim()
        if (!existingSet.has(trimmed)) {
          target.lines.push(line)
          existingSet.add(trimmed)
        }
      }
      continue
    }

    const block = { path, lines: [...lines] }
    blocks.push(block)
    byPath.set(path, block)
  }

  return blocks.length === 0
    ? ''
    : blocks.map((block) => `${block.path}\n${block.lines.join('\n')}`).join('\n\n') + '\n'
}
