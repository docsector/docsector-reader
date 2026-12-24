/**
 * Docsector Reader — External SVG Icon Sprite Builder
 *
 * Converts Quasar's compact SVG path definitions (`d@@style@@transform&&...|viewBox`)
 * into a single deterministic `<svg><symbol>...</symbol></svg>` sprite asset and
 * builds the `virtual:docsector-icons` module mapping icon names to Quasar's
 * native `svguse:<url>#<id>` format.
 *
 * Serving one content-hashed sprite under `/assets/icons.<hash>.svg` keeps
 * inline `<path>` markup out of every prerendered SSR HTML document while
 * rendering identically on first paint with zero JS and zero CLS.
 */

import { createHash } from 'crypto'

export const DEFAULT_ICON_VIEWBOX = '0 0 24 24'

// ? Invisible 24×24 bounding-box paths bundled by Material Icons only to frame
//   the glyph; `<symbol viewBox="0 0 24 24">` already defines the coordinate box
const EMPTY_BOX_PATH_RE = /^M\s*0[\s,]+0\s*[hH]\s*24\s*[vV]\s*24\s*[hH]\s*(?:0|-24)(?:\s*[vV]\s*0)?\s*[zZ]$/
const FILL_NONE_DECL_RE = /^(?:fill\s*:\s*none|fill-rule\s*:\s*evenodd|clip-rule\s*:\s*evenodd)$/i
// eslint-disable-next-line no-control-regex
const XML_ILLEGAL_CONTROL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F]/g
const SAFE_SYMBOL_CHARS_RE = /^[A-Za-z0-9._-]+$/
const XML_NCNAME_START_RE = /^[A-Za-z_]/

function escapeXmlAttr (value) {
  return String(value)
    .replace(XML_ILLEGAL_CONTROL_RE, '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Derive a valid XML 1.0 NCName and URL-fragment-safe `<symbol id>` for an
 * icon name. Returns `null` for empty names or names containing fragment /
 * Quasar delimiter characters (`|`, `#`, `%`, whitespace). Digit-leading names
 * (such as `3d_rotation` or `10k`) are prefixed with `i-`.
 *
 * @param {string} name
 * @returns {string|null}
 */
export function toSpriteSymbolId (name) {
  if (typeof name !== 'string') return null
  const clean = name.replace(XML_ILLEGAL_CONTROL_RE, '')
  if (clean.length === 0 || !SAFE_SYMBOL_CHARS_RE.test(clean)) return null
  return XML_NCNAME_START_RE.test(clean) ? clean : `i-${clean}`
}

function isRedundantBoundingBoxPath (d, style, transform) {
  if (transform) return false
  if (!style) return false

  // ? Linear semicolon-split check (zero regex backtracking)
  const decls = style.split(';').map(part => part.trim()).filter(Boolean)
  if (decls.length === 0) return false
  let hasFillNone = false
  for (const decl of decls) {
    if (!FILL_NONE_DECL_RE.test(decl)) return false
    if (/^fill\s*:\s*none$/i.test(decl)) hasFillNone = true
  }
  if (!hasFillNone) return false

  return EMPTY_BOX_PATH_RE.test(d.trim())
}

/**
 * Parse a Quasar SVG icon string (`path1&&path2|viewBox`) into a viewBox and
 * list of visible path descriptors.
 *
 * @param {string} definition
 * @returns {{ viewBox: string, paths: Array<{ d: string, style: string, transform: string }> } | null}
 */
export function parseQuasarSvg (definition) {
  if (typeof definition !== 'string') return null

  const trimmed = definition.trim()
  if (trimmed.length === 0) return null

  const pipeIdx = trimmed.indexOf('|')
  const pathsPart = pipeIdx === -1 ? trimmed : trimmed.slice(0, pipeIdx)
  const rawViewBox = pipeIdx === -1 ? '' : trimmed.slice(pipeIdx + 1).trim()
  const viewBox = rawViewBox || DEFAULT_ICON_VIEWBOX

  const paths = []
  for (const segment of pathsPart.split('&&')) {
    if (!segment) continue
    const [rawD = '', rawStyle = '', rawTransform = ''] = segment.split('@@')
    const d = rawD.trim()
    const style = rawStyle.trim()
    const transform = rawTransform.trim()
    if (!d) continue
    if (isRedundantBoundingBoxPath(d, style, transform)) continue

    paths.push({ d, style, transform })
  }

  if (paths.length === 0) return null

  return { viewBox, paths }
}

/**
 * Build a deterministic SVG sprite string, content hash, symbol ID map and
 * viewBox map from a `{ [iconName]: quasarSvgDef }` map.
 *
 * @param {Record<string, string>} iconDefs
 * @returns {{ svg: string, hash: string, viewBoxes: Record<string, string>, symbolIds: Record<string, string>, count: number }}
 */
export function buildIconsSprite (iconDefs = {}) {
  const names = Object.keys(iconDefs || {}).sort()
  const symbols = []
  const viewBoxes = {}
  const symbolIds = {}
  const usedSymbolIds = new Set()

  for (const name of names) {
    const baseId = toSpriteSymbolId(name)
    if (!baseId) continue

    const parsed = parseQuasarSvg(iconDefs[name])
    if (!parsed) continue

    let symbolId = baseId
    let suffix = 2
    while (usedSymbolIds.has(symbolId)) {
      symbolId = `${baseId}-${suffix++}`
    }
    usedSymbolIds.add(symbolId)

    viewBoxes[name] = parsed.viewBox
    symbolIds[name] = symbolId

    const pathNodes = parsed.paths.map(({ d, style, transform }) => {
      let attrs = ` d="${escapeXmlAttr(d)}"`
      if (style) attrs += ` style="${escapeXmlAttr(style)}"`
      if (transform) attrs += ` transform="${escapeXmlAttr(transform)}"`
      return `<path${attrs}/>`
    }).join('')

    symbols.push(
      `<symbol id="${escapeXmlAttr(symbolId)}" viewBox="${escapeXmlAttr(parsed.viewBox)}">${pathNodes}</symbol>`
    )
  }

  if (symbols.length === 0) {
    return { svg: '', hash: '', viewBoxes: {}, symbolIds: {}, count: 0 }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg">${symbols.join('')}</svg>`
  const hash = createHash('sha256').update(svg).digest('hex').slice(0, 8)

  return {
    svg,
    hash,
    viewBoxes,
    symbolIds,
    count: symbols.length
  }
}

/**
 * Build the ES module source for `virtual:docsector-icons` pointing at an
 * external same-origin SVG sprite.
 *
 * @param {Object} options
 * @param {string} options.spriteUrl - Public URL to the emitted SVG sprite
 * @param {Record<string, string>} options.viewBoxes - Map of icon name → viewBox
 * @param {Record<string, string>} [options.symbolIds] - Map of icon name → safe XML symbol ID
 * @returns {string}
 */
export function buildIconsVirtualModule ({ spriteUrl = '', viewBoxes = {}, symbolIds = null } = {}) {
  const names = Object.keys(viewBoxes || {}).sort()
  if (names.length === 0 || !spriteUrl) {
    return 'export const iconsSpriteUrl = \'\'\nexport default Object.create(null)\n'
  }

  const entries = []
  for (const name of names) {
    const symbolId = symbolIds
      ? (Object.prototype.hasOwnProperty.call(symbolIds, name) ? symbolIds[name] : null)
      : toSpriteSymbolId(name)
    if (!symbolId) continue
    const viewBox = viewBoxes[name] || DEFAULT_ICON_VIEWBOX
    const suffix = viewBox !== DEFAULT_ICON_VIEWBOX ? `|${viewBox}` : ''
    const value = `svguse:${spriteUrl}#${symbolId}${suffix}`
    entries.push(`  ${JSON.stringify(name)}: ${JSON.stringify(value)}`)
  }

  if (entries.length === 0) {
    return 'export const iconsSpriteUrl = \'\'\nexport default Object.create(null)\n'
  }

  return [
    `export const iconsSpriteUrl = ${JSON.stringify(spriteUrl)}`,
    'export default Object.assign(Object.create(null), {',
    entries.join(',\n'),
    '})',
    ''
  ].join('\n')
}

/**
 * Fallback virtual module emitting inline Quasar SVG definitions when Vite's
 * `base` points to a cross-origin CDN (browsers block cross-origin SVG `<use>`
 * under Same-Origin Policy).
 *
 * @param {Record<string, string>} iconDefs
 * @returns {string}
 */
export function buildIconsInlineModule (iconDefs = {}) {
  const names = Object.keys(iconDefs || {}).sort()
  if (names.length === 0) {
    return 'export const iconsSpriteUrl = \'\'\nexport default Object.create(null)\n'
  }

  const entries = names
    .filter(name => typeof iconDefs[name] === 'string' && iconDefs[name].length > 0)
    .map(name => `  ${JSON.stringify(name)}: ${JSON.stringify(iconDefs[name])}`)

  if (entries.length === 0) {
    return 'export const iconsSpriteUrl = \'\'\nexport default Object.create(null)\n'
  }

  return [
    'export const iconsSpriteUrl = \'\'',
    'export default Object.assign(Object.create(null), {',
    entries.join(',\n'),
    '})',
    ''
  ].join('\n')
}
