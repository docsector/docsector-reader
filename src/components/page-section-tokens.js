import MarkdownIt from 'markdown-it'
import attrs from 'markdown-it-attrs'
import GithubSlugger from 'github-slugger'
import taskLists from 'markdown-it-task-lists'

// ? Explicit extensions: this module is also imported by the build-time page
//   compiler under plain Node ESM resolution (no Vite resolver)
import { normalizePageFaq, parseFrontmatter } from '../frontmatter.js'
import { localizeDocHref } from '../i18n/routing.js'
import { installInlineCodeCopyRenderer } from './inline-code-copy.js'
import { loadMathCss } from './page-tokens-support.js'
import { normalize as normalizeUpdatedVersions, parse as parseSemver } from './page-version-status.js'

const ALERT_MESSAGE_TYPES = new Set([
  'note',
  'tip',
  'important',
  'warning',
  'caution'
])

const CARDS_MARKER_PREFIX = '@@DOCSECTOR_CARDS_'
const QUICK_LINKS_MARKER_PREFIX = '@@DOCSECTOR_QUICK_LINKS_'
const TIMELINE_MARKER_PREFIX = '@@DOCSECTOR_TIMELINE_'
const STEPPER_MARKER_PREFIX = '@@DOCSECTOR_STEPPER_'
const EXPANDABLE_MARKER_PREFIX = '@@DOCSECTOR_EXPANDABLE_'
const FILE_MARKER_PREFIX = '@@DOCSECTOR_FILE_'
const EMBEDDED_URL_MARKER_PREFIX = '@@DOCSECTOR_EMBEDDED_URL_'
const CODE_EXAMPLE_MARKER_PREFIX = '@@DOCSECTOR_CODE_EXAMPLE_'
const TERMINAL_MARKER_PREFIX = '@@DOCSECTOR_TERMINAL_'
const API_BLOCK_MARKER_PREFIX = '@@DOCSECTOR_API_BLOCK_'
const RELEASE_PAGES_MARKER_PREFIX = '@@DOCSECTOR_RELEASE_PAGES_'
const CODE_SEGMENT_MARKER_PREFIX = '@@DOCSECTOR_CODE_SEGMENT_'

// ! A table nested in a hint or a list item gets the same scroll wrapper as a
//   top-level one (DPageTokens), so a wide table never overflows its container
const TABLE_OPEN = '<div class="d-table-wrapper"><table>'
const TABLE_CLOSE = '</table></div>'
const MATH_KATEX_OPTIONS = {
  throwOnError: false,
  strict: 'ignore'
}

// ! Math support (katex + markdown-it-texmath, ~350 KB) loads on demand:
//   most pages have no math and never pay for it. Components detect math via
//   sourceHasMath(), await loadMathSupport(), then re-tokenize.
let katexEngine = null
let texmathPlugin = null
let mathEnginePromise = null

// ? Engine only (katex + texmath, no stylesheet): also used by the build-time
//   page compiler, where importing CSS would crash Node
export const loadMathEngine = () => {
  if (mathEnginePromise === null) {
    mathEnginePromise = Promise.all([
      import('katex'),
      import('markdown-it-texmath')
    ]).then(([katexModule, texmathModule]) => {
      katexEngine = katexModule.default ?? katexModule
      texmathPlugin = texmathModule.default ?? texmathModule
    }).catch((error) => {
      mathEnginePromise = null
      console.warn('[docsector] Failed to load math support', error)
    })
  }

  return mathEnginePromise
}

export const loadMathSupport = () => {
  return Promise.all([loadMathEngine(), loadMathCss()]).then(() => {})
}

export const hasMathSupport = () => katexEngine !== null

/**
 * Whether a page source contains texmath dollar delimiters — checked on the
 * shielded source, so `$` inside fenced blocks or inline code (PHP variables,
 * shell) never counts.
 */
export const sourceHasMath = (source = '') => {
  const normalized = normalizeNativeDetails(normalizePageSectionSource(String(source)))
  if (!normalized.includes('$')) {
    return false
  }

  const { source: shielded } = shieldMarkdownCodeSegments(normalized)
  return /\$\$|\$[^\n$]+\$/.test(shielded)
}

const parseAlertMarker = (rawContent = '') => {
  const match = String(rawContent).trim().match(/^\[!\s*([A-Za-z]+)\s*\]\s*(.*)$/s)
  if (!match) {
    return null
  }

  const type = match[1].toLowerCase()
  if (!ALERT_MESSAGE_TYPES.has(type)) {
    return null
  }

  return {
    type,
    content: (match[2] || '').trim()
  }
}

const HTML_VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
])

/**
 * Balance a raw HTML block: close unclosed tags, drop orphan closing tags.
 *
 * CommonMark splits author HTML like `<div align="right">` … markdown … `</div>`
 * (blank-line separated) into SEPARATE html blocks, each carrying unbalanced
 * markup. In the browser each block is parsed in isolation (innerHTML), so the
 * parser auto-corrects it — but the SSR string render concatenates the raw
 * fragments into one document, where an unclosed tag swallows its siblings and
 * every element after it hydrates against the wrong node. Balancing each block
 * reproduces exactly the DOM the isolated client parse always produced.
 */
export const balanceHtmlBlock = (html) => {
  const text = String(html ?? '')
  if (!text.includes('<')) {
    return text
  }

  const tagPattern = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g
  const stack = []
  let out = ''
  let last = 0
  let match

  while ((match = tagPattern.exec(text)) !== null) {
    const raw = match[0]
    const name = match[1].toLowerCase()

    out += text.slice(last, match.index)
    last = match.index + raw.length

    if (raw.startsWith('</')) {
      if (stack.length > 0 && stack[stack.length - 1] === name) {
        stack.pop()
        out += raw
      } else if (stack.includes(name)) {
        // ? Implicitly close inner tags up to the match — parser behavior
        while (stack.length > 0) {
          const top = stack.pop()
          out += `</${top}>`
          if (top === name) break
        }
      }
      // ?: Orphan closing tag — the parser discards it; so do we
      continue
    }

    out += raw
    if (!raw.endsWith('/>') && !HTML_VOID_TAGS.has(name)) {
      stack.push(name)
    }
  }

  out += text.slice(last)

  // : Close whatever the author left open
  while (stack.length > 0) {
    out += `</${stack.pop()}>`
  }

  return out
}

export const parseCustomTagAttributes = (raw = '') => {
  const parsed = {}
  const pattern = /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g

  let match = pattern.exec(String(raw))
  while (match !== null) {
    const key = match[1]
    const value = match[2] || match[3] || match[4] || ''
    parsed[key] = value
    match = pattern.exec(String(raw))
  }

  return parsed
}

const shieldInlineCodeSegments = (line = '', createMarker, codeSegmentsMap) => {
  return String(line).replace(/(`+)([^`\n]*?)\1/g, (match) => {
    const marker = createMarker()
    codeSegmentsMap.set(marker, match)
    return marker
  })
}

const shieldMarkdownCodeSegments = (source = '') => {
  const codeSegmentsMap = new Map()
  const output = []
  const lines = String(source).split(/\r?\n/)
  let index = 0

  const createMarker = () => `${CODE_SEGMENT_MARKER_PREFIX}${index++}@@`

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex]
    const fenceMatch = line.match(/^( {0,3})(`{3,}|~{3,})(.*)$/)

    if (fenceMatch) {
      const fenceToken = fenceMatch[2]
      const fenceChar = fenceToken[0]
      const closingPattern = new RegExp(`^( {0,3})${fenceChar}{${fenceToken.length},}\\s*$`)
      const blockLines = [line]

      while (lineIndex + 1 < lines.length) {
        lineIndex++
        const nextLine = lines[lineIndex]
        blockLines.push(nextLine)

        if (closingPattern.test(nextLine)) {
          break
        }
      }

      const marker = createMarker()
      codeSegmentsMap.set(marker, blockLines.join('\n'))
      output.push(marker)
      continue
    }

    output.push(shieldInlineCodeSegments(line, createMarker, codeSegmentsMap))
  }

  return {
    source: output.join('\n'),
    codeSegmentsMap
  }
}

// Undo the entity escaping applied when a <summary> becomes a title attribute,
// so the inline renderer re-escapes the plain text correctly (no double escape)
const decodeBasicEntities = (value = '') => {
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

const restoreShieldedCodeSegments = (source = '', codeSegmentsMap = new Map()) => {
  let restored = String(source)

  codeSegmentsMap.forEach((content, marker) => {
    restored = restored.replaceAll(marker, () => content)
  })

  return restored
}

const escapeHtmlAttributeValue = (value = '') => {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
}

const getTokenAttributes = (element) => {
  if (!Array.isArray(element?.attrs) || element.attrs.length === 0) {
    return null
  }

  return Object.fromEntries(element.attrs.map(([name, value]) => [name, value ?? '']))
}

const renderTokenAttributes = (element) => {
  const attributes = getTokenAttributes(element)

  if (attributes === null) {
    return ''
  }

  return Object.entries(attributes)
    .map(([name, value]) => ` ${name}="${escapeHtmlAttributeValue(value)}"`)
    .join('')
}

const extractQuickLinksBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const blockPattern = /<d-block-quick-links\b([^>]*)>([\s\S]*?)<\/d-block-quick-links>/gi
  const replaced = String(source).replace(blockPattern, (_, blockAttrsRaw, inner) => {
    const blockAttrs = parseCustomTagAttributes(blockAttrsRaw)
    const items = []
    const itemPattern = /<d-block-quick-link\b([^>]*)\/?\s*>/gi

    let itemMatch = itemPattern.exec(inner)
    while (itemMatch !== null) {
      const itemAttrs = parseCustomTagAttributes(itemMatch[1])
      const title = itemAttrs.title || ''
      const description = itemAttrs.description || ''
      const to = itemAttrs.to || ''
      const href = itemAttrs.href || ''

      if (title && description && (to || href)) {
        items.push({
          icon: itemAttrs.icon || 'link',
          title,
          description,
          to,
          href
        })
      }

      itemMatch = itemPattern.exec(inner)
    }

    const marker = `${QUICK_LINKS_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      title: blockAttrs.title || '',
      items
    })

    return `\n${marker}\n`
  })

  return {
    source: replaced,
    quickLinksMap: map
  }
}

const extractCardsBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const blockPattern = /<d-block-cards\b([^>]*)>([\s\S]*?)<\/d-block-cards>/gi
  const replaced = String(source).replace(blockPattern, (_, blockAttrsRaw, inner) => {
    const blockAttrs = parseCustomTagAttributes(blockAttrsRaw)
    const items = []
    const itemPattern = /<d-block-card\b([^>]*)\/?\s*>/gi

    let itemMatch = itemPattern.exec(inner)
    while (itemMatch !== null) {
      const itemAttrs = parseCustomTagAttributes(itemMatch[1])
      const title = itemAttrs.title || ''
      const description = itemAttrs.description || ''
      const to = itemAttrs.to || ''
      const href = itemAttrs.href || ''

      if (title && description && (to || href)) {
        items.push({
          title,
          description,
          to,
          href,
          image: itemAttrs.image || '',
          icon: itemAttrs.icon || ''
        })
      }

      itemMatch = itemPattern.exec(inner)
    }

    const marker = `${CARDS_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      title: blockAttrs.title || '',
      items
    })

    return `\n${marker}\n`
  })

  return {
    source: replaced,
    cardsMap: map
  }
}

const parseExpandableOpenState = (raw = '') => {
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase())
}

const parseBooleanAttribute = (raw, fallback = false) => {
  if (raw === undefined || raw === null || raw === '') {
    return fallback
  }

  const normalized = String(raw).trim().toLowerCase()

  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true
  }

  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false
  }

  return fallback
}

const parseTimelineTags = (raw = '') => {
  return decodeHtmlEntities(raw)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((label) => ({
      label,
      color: '',
      textColor: '',
      icon: ''
    }))
}

const parseTimelineTagLabel = (raw = '') => {
  return decodeHtmlEntities(String(raw).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

const createTimelineTag = (rawAttrs = '', rawLabel = '') => {
  const attrs = parseCustomTagAttributes(rawAttrs)
  const label = parseTimelineTagLabel(attrs.label || rawLabel)

  if (label === '') {
    return null
  }

  return {
    label,
    color: decodeHtmlEntities(attrs.color || '').trim(),
    textColor: decodeHtmlEntities(attrs['text-color'] || attrs.textColor || '').trim(),
    icon: decodeHtmlEntities(attrs.icon || '').trim()
  }
}

const extractTimelineItemTags = (source = '') => {
  const tags = []

  const replaceBlock = (match, rawAttrs, rawLabel = '') => {
    const tag = createTimelineTag(rawAttrs, rawLabel)

    if (tag !== null) {
      tags.push(tag)
      return '\n'
    }

    return match
  }

  const replaced = String(source).replace(
    /<d-block-timeline-tag\b([^>]*?)(?:\/\s*>|>([\s\S]*?)<\/d-block-timeline-tag>)/gi,
    replaceBlock
  )

  return {
    content: replaced,
    tags
  }
}

const extractTimelineBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const blockPattern = /<d-block-timeline\b([^>]*)>([\s\S]*?)<\/d-block-timeline>/gi
  const replaced = String(source).replace(blockPattern, (match, _rawAttrs, inner) => {
    const items = []
    const itemPattern = /<d-block-timeline-item\b([^>]*)>([\s\S]*?)<\/d-block-timeline-item>/gi

    let itemMatch = itemPattern.exec(inner)
    while (itemMatch !== null) {
      const attrs = parseCustomTagAttributes(itemMatch[1])
      const date = decodeHtmlEntities(attrs.date || '').trim()
      const { content: itemContent, tags } = extractTimelineItemTags(itemMatch[2])

      if (date) {
        items.push({
          date,
          tags: [...parseTimelineTags(attrs.tags || ''), ...tags],
          anchor: decodeHtmlEntities(attrs.anchor || attrs.id || '').trim(),
          content: itemContent
        })
      }

      itemMatch = itemPattern.exec(inner)
    }

    if (items.length === 0) {
      return match
    }

    const marker = `${TIMELINE_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      items
    })

    return `\n${marker}\n`
  })

  return {
    source: replaced,
    timelineMap: map
  }
}

const extractStepperBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const blockPattern = /<d-block-stepper\b([^>]*)>([\s\S]*?)<\/d-block-stepper>/gi
  const replaced = String(source).replace(blockPattern, (match, _rawAttrs, inner) => {
    const steps = []
    const stepPattern = /<d-block-step\b([^>]*)>([\s\S]*?)<\/d-block-step>/gi

    let stepMatch = stepPattern.exec(inner)
    while (stepMatch !== null) {
      const attrs = parseCustomTagAttributes(stepMatch[1])
      const title = attrs.title || ''

      if (title) {
        steps.push({
          title,
          icon: attrs.icon || '',
          activeIcon: attrs['active-icon'] || '',
          doneIcon: attrs['done-icon'] || '',
          errorIcon: attrs['error-icon'] || '',
          content: stepMatch[2]
        })
      }

      stepMatch = stepPattern.exec(inner)
    }

    if (steps.length === 0) {
      return match
    }

    const marker = `${STEPPER_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      steps
    })

    return `\n${marker}\n`
  })

  return {
    source: replaced,
    stepperMap: map
  }
}

// @ Normalize native <details>/<summary> into the expandable block syntax so raw
//   HTML READMEs render as a single styled collapsible instead of being split
//   across multiple html_block tokens (which breaks the <details> nesting).
const normalizeNativeDetails = (source = '') => {
  const blockPattern = /<details\b([^>]*)>([\s\S]*?)<\/details>/gi

  return String(source).replace(blockPattern, (_, rawAttrs, inner) => {
    let title = ''
    let body = inner

    // ? Pull the first <summary> as the collapsible title; the rest is the body
    const summaryMatch = inner.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i)
    if (summaryMatch) {
      title = summaryMatch[1]
      body = inner.slice(0, summaryMatch.index) + inner.slice(summaryMatch.index + summaryMatch[0].length)
    }

    // : plain-text, attribute-safe title (falls back when no <summary> is present)
    title = title.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().replace(/"/g, '&quot;') || 'Details'

    // ? Drop a leading <br> that commonly trails </summary> so the body starts clean
    body = body.replace(/^\s*<br\s*\/?>/i, '')

    // ? Strip the common leading indentation authors add inside <details> so the
    //   body parses as top-level Markdown instead of an indented/nested block
    const lines = body.split('\n')
    const indents = lines
      .filter((line) => line.trim() !== '')
      .map((line) => (line.match(/^[ \t]*/) || [''])[0].length)
    const commonIndent = indents.length > 0 ? Math.min(...indents) : 0
    if (commonIndent > 0) {
      body = lines.map((line) => line.slice(commonIndent)).join('\n')
    }

    const open = /(^|\s)open(\s|=|$)/i.test(rawAttrs) ? ' open="true"' : ''

    return `\n<d-block-expandable title="${title}"${open}>\n${body.trim()}\n</d-block-expandable>\n`
  })
}

const extractExpandableBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const blockPattern = /<d-block-expandable\b([^>]*)>([\s\S]*?)<\/d-block-expandable>/gi
  const replaced = String(source).replace(blockPattern, (_, rawAttrs, inner) => {
    const attrs = parseCustomTagAttributes(rawAttrs)
    const marker = `${EXPANDABLE_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      title: attrs.title || '',
      open: parseExpandableOpenState(attrs.open),
      content: inner
    })

    return `\n${marker}\n`
  })

  return {
    source: replaced,
    expandableMap: map
  }
}

const getFileTitleFromSrc = (src = '') => {
  const normalized = String(src)
    .split('#')[0]
    .split('?')[0]
  const rawSegment = normalized
    .split('/')
    .filter(Boolean)
    .pop() || ''

  if (!rawSegment) {
    return 'Download file'
  }

  try {
    return decodeURIComponent(rawSegment)
  } catch {
    return rawSegment
  }
}

const extractFileBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const replaceBlock = (match, rawAttrs, rawCaption = '') => {
    const attrs = parseCustomTagAttributes(rawAttrs)
    const src = decodeHtmlEntities(attrs.src || attrs.href || '').trim()

    if (!src) {
      return match
    }

    const marker = `${FILE_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      src,
      title: decodeHtmlEntities(attrs.title || attrs.name || '').trim(),
      size: decodeHtmlEntities(attrs.size || '').trim(),
      caption: String(rawCaption).trim()
    })

    return `\n${marker}\n`
  }

  const replacedSelfClosing = String(source).replace(/<d-block-file\b([^>]*)\/\s*>/gi, (match, rawAttrs) => {
    return replaceBlock(match, rawAttrs)
  })
  const replaced = replacedSelfClosing.replace(/<d-block-file\b([^>]*)>([\s\S]*?)<\/d-block-file>/gi, replaceBlock)

  return {
    source: replaced,
    fileMap: map
  }
}

const extractEmbeddedUrlBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const replaceBlock = (match, rawAttrs, rawCaption = '') => {
    const attrs = parseCustomTagAttributes(rawAttrs)
    const url = decodeHtmlEntities(attrs.url || attrs.href || attrs.src || '').trim()

    if (!url) {
      return match
    }

    const marker = `${EMBEDDED_URL_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      url,
      title: decodeHtmlEntities(attrs.title || '').trim(),
      caption: String(rawCaption).trim()
    })

    return `\n${marker}\n`
  }

  const replacedSelfClosing = String(source).replace(/<d-block-embedded-url\b([^>]*)\/\s*>/gi, (match, rawAttrs) => {
    return replaceBlock(match, rawAttrs)
  })
  const replaced = replacedSelfClosing.replace(/<d-block-embedded-url\b([^>]*)>([\s\S]*?)<\/d-block-embedded-url>/gi, replaceBlock)

  return {
    source: replaced,
    embeddedUrlMap: map
  }
}

const extractCodeExampleBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const replaceBlock = (match, rawAttrs, rawCaption = '') => {
    const attrs = parseCustomTagAttributes(rawAttrs)
    const src = decodeHtmlEntities(attrs.src || attrs.file || '').trim()

    if (!src) {
      return match
    }

    const marker = `${CODE_EXAMPLE_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      src,
      title: decodeHtmlEntities(attrs.title || '').trim(),
      expanded: parseBooleanAttribute(attrs.expanded, false),
      codepen: parseBooleanAttribute(attrs.codepen, true),
      scrollable: parseBooleanAttribute(attrs.scrollable, false),
      overflow: parseBooleanAttribute(attrs.overflow, false),
      height: decodeHtmlEntities(attrs.height || '').trim(),
      caption: String(rawCaption).trim()
    })

    return `\n${marker}\n`
  }

  const replacedSelfClosing = String(source).replace(/<d-block-code-example\b([^>]*)\/\s*>/gi, (match, rawAttrs) => {
    return replaceBlock(match, rawAttrs)
  })
  const replaced = replacedSelfClosing.replace(/<d-block-code-example\b([^>]*)>([\s\S]*?)<\/d-block-code-example>/gi, replaceBlock)

  return {
    source: replaced,
    codeExampleMap: map
  }
}

const parseTerminalCommands = (raw = '') => {
  return String(raw)
    .split('|')
    .map((entry) => {
      const trimmed = entry.trim()
      if (!trimmed) {
        return null
      }

      const separator = trimmed.indexOf(':')
      if (separator === -1) {
        return { label: trimmed, command: trimmed }
      }

      const label = trimmed.slice(0, separator).trim()
      const command = trimmed.slice(separator + 1).trim()
      if (!command) {
        return null
      }

      return { label: label || command, command }
    })
    .filter(Boolean)
}

const extractTerminalBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const replaceBlock = (match, rawAttrs, rawCaption = '') => {
    const attrs = parseCustomTagAttributes(rawAttrs)
    const engine = decodeHtmlEntities(attrs.engine || '').trim()

    if (!engine) {
      return match
    }

    const marker = `${TERMINAL_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      engine,
      title: decodeHtmlEntities(attrs.title || '').trim(),
      command: decodeHtmlEntities(attrs.command || '').trim(),
      commands: parseTerminalCommands(decodeHtmlEntities(attrs.commands || '')),
      height: decodeHtmlEntities(attrs.height || '').trim(),
      autorun: parseBooleanAttribute(attrs.autorun, false),
      runLabel: decodeHtmlEntities(attrs['run-label'] || '').trim(),
      minColumns: decodeHtmlEntities(attrs['min-columns'] || '').trim(),
      caption: String(rawCaption).trim()
    })

    return `\n${marker}\n`
  }

  const replacedSelfClosing = String(source).replace(/<d-block-terminal\b([^>]*)\/\s*>/gi, (match, rawAttrs) => {
    return replaceBlock(match, rawAttrs)
  })
  const replaced = replacedSelfClosing.replace(/<d-block-terminal\b([^>]*)>([\s\S]*?)<\/d-block-terminal>/gi, replaceBlock)

  return {
    source: replaced,
    terminalMap: map
  }
}

const extractApiBlocks = (source = '') => {
  const map = new Map()
  let index = 0

  const replaceBlock = (match, rawAttrs) => {
    const attrs = parseCustomTagAttributes(rawAttrs)
    const src = decodeHtmlEntities(attrs.src || '').trim()

    if (!src) {
      return match
    }

    const marker = `${API_BLOCK_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      src,
      title: decodeHtmlEntities(attrs.title || '').trim(),
      pageLink: parseBooleanAttribute(attrs['page-link'], false)
    })

    return `\n${marker}\n`
  }

  const replacedSelfClosing = String(source).replace(/<d-block-api\b([^>]*)\/\s*>/gi, (match, rawAttrs) => {
    return replaceBlock(match, rawAttrs)
  })
  const replaced = replacedSelfClosing.replace(/<d-block-api\b([^>]*)>([\s\S]*?)<\/d-block-api>/gi, (match, rawAttrs) => {
    return replaceBlock(match, rawAttrs)
  })

  return {
    source: replaced,
    apiBlockMap: map
  }
}

const parseNullableBooleanAttribute = (raw) => {
  if (raw === undefined || raw === null || raw === '') {
    return null
  }

  const normalized = String(raw).trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false
  return null
}

const RELEASE_PAGES_OPEN_TAG = '<d-block-release-pages'
const RELEASE_PAGES_CLOSE_TAG = '</d-block-release-pages>'

const extractReleasePagesBlocks = (source = '') => {
  const text = String(source)
  // ! ASCII-only: `toLowerCase()` turns `İ` into two code units, which would
  //   shift every offset found in `lower` and used to slice `text`
  const lower = text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())
  const map = new Map()

  if (!lower.includes(RELEASE_PAGES_OPEN_TAG)) {
    return { source: text, releasePagesMap: map }
  }

  let index = 0
  let cursor = 0
  let out = ''

  // @@ Single forward scan — a tag with no `>` ends it at once
  while (cursor < text.length) {
    const start = lower.indexOf(RELEASE_PAGES_OPEN_TAG, cursor)
    if (start === -1) {
      out += text.slice(cursor)
      break
    }

    const afterTag = start + RELEASE_PAGES_OPEN_TAG.length
    const boundary = text[afterTag]
    if (boundary && !/[\s/>]/.test(boundary)) {
      out += text.slice(cursor, afterTag)
      cursor = afterTag
      continue
    }

    const openEnd = text.indexOf('>', afterTag)
    if (openEnd === -1) {
      out += text.slice(cursor)
      break
    }

    const rawHeader = text.slice(afterTag, openEnd)
    const isSelfClosing = /\/\s*$/.test(rawHeader)
    let end = openEnd + 1

    if (!isSelfClosing) {
      const closeStart = lower.indexOf(RELEASE_PAGES_CLOSE_TAG, openEnd + 1)
      if (closeStart === -1) {
        out += text.slice(cursor, openEnd + 1)
        cursor = openEnd + 1
        continue
      }
      end = closeStart + RELEASE_PAGES_CLOSE_TAG.length
    }

    const rawAttrs = isSelfClosing ? rawHeader.replace(/\/\s*$/, '') : rawHeader
    const attrs = parseCustomTagAttributes(rawAttrs)
    const books = decodeHtmlEntities(attrs.books || '')
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean)

    const marker = `${RELEASE_PAGES_MARKER_PREFIX}${index}@@`
    index++

    map.set(marker, {
      version: decodeHtmlEntities(attrs.version || '').trim(),
      title: decodeHtmlEntities(attrs.title || '').trim(),
      subtitle: decodeHtmlEntities(attrs.subtitle || '').trim(),
      books,
      expanded: parseNullableBooleanAttribute(attrs.expanded)
    })

    out += `${text.slice(cursor, start)}\n${marker}\n`
    cursor = end
  }

  return {
    source: out,
    releasePagesMap: map
  }
}

const parseFenceAttributes = (raw = '') => {
  const parsed = {}
  const pattern = /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s;]+))/g

  let match = pattern.exec(String(raw))
  while (match !== null) {
    const key = match[1]
    const value = match[2] || match[3] || match[4] || ''
    parsed[key] = value
    match = pattern.exec(String(raw))
  }

  return parsed
}

const parseTokenAttributes = (element) => {
  const parsed = {}

  ;(element.attrs || []).forEach(([key, value]) => {
    parsed[key] = value || ''
  })

  return parsed
}

const decodeHtmlEntities = (value = '') => {
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

const escapeHtml = (value = '') => {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const stripHtmlTags = (value = '') => {
  return decodeHtmlEntities(String(value).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

const extractTagAttributes = (html = '', tagName = '') => {
  const match = String(html).match(new RegExp(`<${tagName}\\b([^>]*)\\/?>(?![\\s\\S]*<${tagName}\\b)`, 'i'))

  if (!match) {
    return {}
  }

  return parseCustomTagAttributes(match[1])
}

const createImageTokenData = (mediaHtml = '', options = {}) => {
  const {
    captionHtml = '',
    fallbackCaptionFromAlt = false
  } = options
  const attrs = extractTagAttributes(mediaHtml, 'img')
  const alt = decodeHtmlEntities(attrs.alt || '')
  const title = decodeHtmlEntities(attrs.title || '')

  return {
    tag: 'image',
    content: String(mediaHtml).trim(),
    alt,
    title,
    captionHtml: captionHtml !== ''
      ? captionHtml
      : (fallbackCaptionFromAlt ? escapeHtml(alt) : '')
  }
}

const parseStandaloneImageToken = (content = '') => {
  const trimmed = String(content).trim()

  if (!trimmed.match(/^<img\b[^>]*\/?>(?:\s*)$/i)) {
    return null
  }

  return createImageTokenData(trimmed, {
    fallbackCaptionFromAlt: true
  })
}

const parseFigureImageToken = (content = '') => {
  const trimmed = String(content).trim()

  if (!trimmed.match(/^<figure\b[\s\S]*<\/figure>$/i)) {
    return null
  }

  const figureBody = trimmed
    .replace(/^<figure\b[^>]*>/i, '')
    .replace(/<\/figure>$/i, '')
    .trim()
  const figcaptionMatch = figureBody.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)
  const mediaBody = figcaptionMatch
    ? figureBody.replace(figcaptionMatch[0], '').trim()
    : figureBody
  const pictureMatch = mediaBody.match(/^<picture\b[\s\S]*?<\/picture>$/i)
  const imgMatch = pictureMatch
    ? pictureMatch[0].match(/<img\b[^>]*\/?>/i)
    : mediaBody.match(/^<img\b[^>]*\/?>$/i)

  if (!imgMatch) {
    return null
  }

  const mediaHtml = pictureMatch ? pictureMatch[0] : imgMatch[0]

  return createImageTokenData(mediaHtml, {
    captionHtml: figcaptionMatch ? figcaptionMatch[1].trim() : ''
  })
}

const parseFenceLanguage = (raw = '') => {
  const cleaned = String(raw)
    .replace(/:[^;]*;/g, ' ')
    .replace(/[\w-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s;]+)/g, ' ')
    .replace(/[;:]/g, ' ')
    .trim()

  return cleaned.split(/\s+/)[0] || ''
}

const parseFenceMeta = (element) => {
  const rawInfo = String(element.info || '')
  const meta = {
    ...parseFenceAttributes(rawInfo),
    ...parseTokenAttributes(element)
  }

  return {
    ...meta,
    language: parseFenceLanguage(rawInfo) || meta.language || 'html'
  }
}

/**
 * Parse the `toolbar` fence attribute into an explicit override.
 *
 * Returns `true`/`false` to force the meta row on/off, or `null` when the
 * attribute is absent (or not a recognized value), letting the block fall back
 * to its content-derived default.
 */
const parseFenceToolbar = (raw) => {
  if (raw === undefined || raw === null) {
    return null
  }

  const value = String(raw).trim().toLowerCase()

  if (value === 'true') {
    return true
  }
  if (value === 'false') {
    return false
  }

  return null
}

const parseBreadcrumb = (raw = '') => {
  const value = String(raw).trim()

  if (!value) {
    return []
  }

  const separator = value.includes('>') ? '>' : '/'

  return value
    .split(separator)
    .map((segment) => segment.trim())
    .filter(Boolean)
}

const createSourceCodeTab = (element, meta) => ({
  label: meta.tab || meta.filename || meta.language || 'Code',
  language: meta.language || 'html',
  text: element.content,
  filename: meta.filename || '',
  breadcrumbs: parseBreadcrumb(meta.breadcrumb)
})

const pushSourceCodeToken = (tokens, element, parserState, codeToolbarDefault = null) => {
  const meta = parseFenceMeta(element)

  if (meta.language === 'mermaid') {
    tokens.push({
      tag: 'mermaid',
      content: element.content
    })
    return
  }

  const tab = createSourceCodeTab(element, meta)

  // ? an explicit :toolbar="..."; fence attribute wins over the page-level default
  //   (e.g. remote README homepages force the meta row on copyable one-liners)
  const explicitToolbar = parseFenceToolbar(meta.toolbar)
  const toolbar = explicitToolbar !== null ? explicitToolbar : codeToolbarDefault

  if (meta.group) {
    const previous = tokens[tokens.length - 1]

    if (previous?.tag === 'code' && previous.group === meta.group && Array.isArray(previous.tabs)) {
      previous.tabs.push(tab)

      // ? a grouped block has one shared meta row: let any fence of the group set it
      if (toolbar !== null) {
        previous.toolbar = toolbar
      }
      return
    }

    tokens.push({
      tag: 'code',
      codeIndex: parserState.codeIndex++,
      group: meta.group,
      content: tab.text,
      info: tab.language,
      filename: tab.filename,
      breadcrumbs: tab.breadcrumbs,
      toolbar,
      tabs: [tab]
    })
    return
  }

  tokens.push({
    tag: 'code',
    codeIndex: parserState.codeIndex++,
    content: tab.text,
    info: tab.language,
    filename: tab.filename,
    breadcrumbs: tab.breadcrumbs,
    toolbar,
    tabs: []
  })
}

const installMathSupport = (markdown) => {
  // ? Math not loaded (yet): tokenize without it — the caller re-tokenizes
  //   after loadMathSupport() resolves
  if (katexEngine === null || texmathPlugin === null) {
    return markdown
  }

  markdown.use(texmathPlugin, {
    engine: katexEngine,
    delimiters: 'dollars',
    katexOptions: MATH_KATEX_OPTIONS
  })

  return markdown
}

const renderBlockToken = (markdown, element, env) => {
  return markdown.renderer.render([element], markdown.options, env).trim()
}

const renderInlineToken = (markdown, markdownInline, element, env) => {
  if (Array.isArray(element.children) && element.children.length > 0) {
    return markdown.renderer.renderInline(element.children, markdown.options, env)
  }

  return markdownInline.renderInline(element.content, env)
}

// Render an expandable title's inline markup (inline code, emphasis, ...).
// The copyable-code affordances are stripped: inside a collapsible header a
// nested role="button" would fight the expand/collapse toggle.
const renderExpandableTitle = (markdownInline, title, env) => {
  return markdownInline
    .renderInline(decodeBasicEntities(title), env)
    .replace(/<code\b[^>]*>/gi, '<code>')
}

// : plain text of inline or block Markdown (FAQ JSON-LD) — rendered by a bare
//   parser (no copy affordances, no KaTeX markup), tags stripped; blocks are
//   already newline-separated in the output, so whitespace collapse spaces them
let plainTextParser = null
const toPlainText = (source) => {
  plainTextParser = plainTextParser || new MarkdownIt({ html: true })

  return decodeBasicEntities(plainTextParser.render(String(source)).replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim()
}

// : a page source's FAQ as plain text `[{ question, text }]` — what the SSG
//   prerender needs for JSON-LD, without tokenizing the whole page
export const readPageFaqText = (source) => {
  const { data } = parseFrontmatter(String(source ?? ''))

  return normalizePageFaq(data?.faq).map(({ question, answer }) => ({
    question: toPlainText(question),
    text: toPlainText(answer)
  }))
}

const rewriteHtmlLinks = (html, localizeHref) => {
  if (typeof localizeHref !== 'function' || typeof html !== 'string' || !html.includes('href=')) {
    return html
  }

  return html.replace(/(<a\b[^>]*?\bhref=)(["'])([^"']+)\2/gi, (match, prefix, quote, href) => {
    const rewritten = localizeHref(href)
    return rewritten === href ? match : `${prefix}${quote}${rewritten}${quote}`
  })
}

const installLinkLocalizer = (markdown, localizeHref) => {
  if (typeof localizeHref !== 'function') {
    return markdown
  }

  const defaultLinkOpen = markdown.renderer.rules.link_open
    || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options))

  markdown.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const hrefIndex = tokens[idx].attrIndex('href')
    if (hrefIndex >= 0) {
      const href = tokens[idx].attrs[hrefIndex][1]
      const rewritten = localizeHref(href)
      if (rewritten !== href) {
        tokens[idx].attrs[hrefIndex][1] = rewritten
      }
    }

    return defaultLinkOpen(tokens, idx, options, env, self)
  }

  const defaultHtmlInline = markdown.renderer.rules.html_inline
    || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options))

  markdown.renderer.rules.html_inline = (tokens, idx, options, env, self) => {
    return rewriteHtmlLinks(defaultHtmlInline(tokens, idx, options, env, self), localizeHref)
  }

  return markdown
}

// : the closing FAQ token of a page — built after its content so every anchor
//   is deduped against the page's own headings (a `## FAQ` of its own included)
const buildFaqToken = (items, { markdownInline, markdownEnv, parserState, codeToolbarDefault, localizeHref }) => ({
  tag: 'faq',
  anchorId: parserState.headingSlugger.slug('faq'),
  items: items.map(({ question, answer }) => {
    const questionText = toPlainText(question)

    return {
      anchorId: parserState.headingSlugger.slug(`faq ${questionText}`),
      question: questionText,
      // ? Rendered as written — no entity decode (that belongs to <summary>
      //   titles, which arrive attribute-escaped): an author's `&lt;b&gt;`
      //   stays text, like it does in the page body. Copy affordances are
      //   stripped — a role="button" would fight the expand toggle.
      questionHTML: markdownInline.renderInline(question, markdownEnv).replace(/<code\b[^>]*>/gi, '<code>'),
      text: toPlainText(answer),
      tokens: tokenizePageSectionSource(answer, {
        allowHeadingTokens: false,
        parserState,
        codeToolbarDefault,
        localizeHref
      })
    }
  })
})

const installHeadingVersionAttrs = (markdown, { allowHeadingTokens = true } = {}) => {
  // ! Shield heading inline children from markdown-it-attrs (curly_attributes),
  //   which only carries code-fence attributes (filename/group/tab/breadcrumb/toolbar)
  //   but would otherwise strip arbitrary trailing `:...;` text from headings
  //   (such as `## :version="v1.6.0";` or `## Heading :unknown="foo";`).
  const shieldedHeadingChildren = new WeakMap()

  markdown.core.ruler.before('curly_attributes', 'docsector_heading_version_attrs', (state) => {
    const tokens = state.tokens

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (token.type !== 'heading_open') {
        continue
      }

      const inline = tokens[i + 1]
      if (inline?.type !== 'inline') {
        continue
      }

      // ? Only top-level headings (level === 0) emit d-h2..d-h6 section tokens;
      //   headings nested inside blockquotes or lists render inline HTML and
      //   must keep any `:attr;` text untouched.
      if (allowHeadingTokens && token.level === 0 && /^h[2-6]$/.test(token.tag)) {
        const meta = extractHeadingVersionMeta(inline)
        if (meta !== null) {
          token.meta = { ...(token.meta || {}), headingVersion: meta }
        }
      }

      if (Array.isArray(inline.children) && inline.children.length > 0) {
        shieldedHeadingChildren.set(inline, inline.children)
        inline.children = []
      }
    }
  })

  markdown.core.ruler.after('curly_attributes', 'docsector_heading_version_restore', (state) => {
    for (const token of state.tokens) {
      if (token.type === 'inline' && shieldedHeadingChildren.has(token)) {
        token.children = shieldedHeadingChildren.get(token)
        shieldedHeadingChildren.delete(token)
      }
    }
  })

  return markdown
}

const createMarkdownBlockParser = (localizeHref = null, { allowHeadingTokens = true } = {}) => {
  const markdown = installLinkLocalizer(installInlineCodeCopyRenderer(installMathSupport(new MarkdownIt({
    html: true
  }))), localizeHref)

  markdown.use(attrs, {
    leftDelimiter: ':',
    rightDelimiter: ';',
    allowedAttributes: ['filename', 'group', 'tab', 'breadcrumb', 'toolbar']
  })
  installHeadingVersionAttrs(markdown, { allowHeadingTokens })
  markdown.use(taskLists, {
    enabled: false,
    label: false,
    labelAfter: false
  })

  return markdown
}

const createMarkdownInlineParser = (localizeHref = null) => {
  return installLinkLocalizer(installInlineCodeCopyRenderer(installMathSupport(new MarkdownIt({
    html: true
  }))), localizeHref)
}

const normalizePageSectionSource = (source = '') => {
  return String(source)
    .replace(/&#123;/g, '{')
    .replace(/&#125;/g, '}')
    .replace(/&amp;/g, '&')
}

const createParserState = () => ({
  codeIndex: 0,
  headingSlugger: new GithubSlugger()
})

const HEADING_VERSION_ATTRS = new Set(['version', 'updated', 'status'])
const HEADING_STATUS_VALUES = new Set(['draft', 'empty', 'new'])

const parseHeadingVersionAttrBlock = (raw = '') => {
  const body = String(raw).trim()
  if (body === '') {
    return null
  }

  // ! Sticky (/y) anchored matching runs strictly O(n) — never backtracks across
  //   unmatched words on untrusted inputs
  const parsed = Object.create(null)
  const pattern = /\s*([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`;]+))/y
  pattern.lastIndex = 0
  let count = 0

  while (pattern.lastIndex < body.length) {
    const match = pattern.exec(body)
    if (match === null) {
      return null
    }

    const key = match[1].toLowerCase()
    if (!HEADING_VERSION_ATTRS.has(key)) {
      return null
    }

    const value = (match[2] ?? match[3] ?? match[4] ?? '').trim()
    parsed[key] = value
    count++
  }

  return count > 0 ? parsed : null
}

/**
 * Extract trailing `:version="...";`, `:updated="...";`, and `:status="...";`
 * attributes from an `h2`–`h6` inline token, mutating `inlineElement.children`
 * only after validating the parsed metadata so both the generated anchor slug
 * and the rendered heading / ToC label stay clean. Runs strictly O(n) right-to-left
 * and never inspects `code_inline` tokens or non-heading blocks.
 */
const extractHeadingVersionMeta = (inlineElement) => {
  const children = inlineElement?.children
  if (!Array.isArray(children) || children.length === 0) {
    return null
  }

  let trailingIndex = children.length - 1
  while (trailingIndex >= 0 && children[trailingIndex]?.type === 'text' && children[trailingIndex].content.trim() === '') {
    trailingIndex--
  }

  if (trailingIndex < 0 || children[trailingIndex]?.type !== 'text') {
    return null
  }

  const target = children[trailingIndex]
  const text = target.content
  const blocks = []
  let end = text.length

  // @@ Peel one or more trailing `:...;` attribute blocks right-to-left in O(n)
  while (end > 0) {
    while (end > 0 && /\s/.test(text[end - 1])) {
      end--
    }
    if (end === 0 || text[end - 1] !== ';') {
      break
    }

    const colonIndex = text.lastIndexOf(':', end - 2)
    if (colonIndex === -1) {
      break
    }
    if (colonIndex > 0 && !/\s/.test(text[colonIndex - 1])) {
      break
    }

    const candidateBody = text.slice(colonIndex + 1, end - 1)
    if (candidateBody.includes(';')) {
      break
    }

    const parsed = parseHeadingVersionAttrBlock(candidateBody)
    if (parsed === null) {
      break
    }

    blocks.unshift(parsed)
    end = colonIndex
  }

  if (blocks.length === 0) {
    return null
  }

  const remainingText = text.slice(0, end)

  // ? Never strip a heading down to an empty label
  const hasOtherVisibleChild = children.slice(0, trailingIndex).some((child) => {
    return child.type !== 'text' || child.content.trim() !== ''
  })
  if (!hasOtherVisibleChild && remainingText.trim() === '') {
    return null
  }

  let version = ''
  const updatedRaw = []
  let status = ''

  for (const block of blocks) {
    if (typeof block.version === 'string' && block.version !== '') {
      if (parseSemver(block.version) === null) {
        return null
      }
      version = block.version
    }
    if (typeof block.updated === 'string' && block.updated !== '') {
      const parts = block.updated.split(/[\s,]+/).filter(Boolean)
      if (parts.length === 0 || parts.some(part => parseSemver(part) === null)) {
        return null
      }
      updatedRaw.push(...parts)
    }
    if (typeof block.status === 'string' && block.status !== '') {
      const normalizedStatus = block.status.toLowerCase()
      if (!HEADING_STATUS_VALUES.has(normalizedStatus)) {
        return null
      }
      status = normalizedStatus
    }
  }

  const updated = normalizeUpdatedVersions(updatedRaw)
  const meta = {}
  if (version !== '') meta.version = version
  if (updated.length > 0) meta.updated = updated
  if (status !== '') meta.status = status

  if (Object.keys(meta).length === 0) {
    return null
  }

  // @ Validated: now strip the trailing attribute text from the heading token
  target.content = remainingText.replace(/\s+$/, '')
  if (target.content === '') {
    children.splice(trailingIndex)
  } else {
    children.splice(trailingIndex + 1)
  }

  return meta
}

const getHeadingAnchorId = (markdown, currentTag, element, env, parserState) => {
  if (!currentTag || !currentTag.match(/^h[2-6]$/)) {
    return ''
  }

  const headingText = markdown.renderer.renderInlineAsText(element.children || [], markdown.options, env).trim()
  return parserState.headingSlugger.slug(headingText)
}

const getTimelineItemTitle = (tokens = []) => {
  for (const token of tokens) {
    if (typeof token?.content !== 'string') {
      continue
    }

    const text = stripHtmlTags(token.content)
    if (text !== '') {
      return text
    }
  }

  return ''
}

const getTimelineItemAnchorId = ({ item, itemTokens, itemIndex, parserState }) => {
  const explicitAnchor = decodeHtmlEntities(item.anchor || '').trim()

  if (explicitAnchor !== '') {
    return parserState.headingSlugger.slug(explicitAnchor)
  }

  const title = getTimelineItemTitle(itemTokens)
  const fallbackTitle = title || `item-${itemIndex + 1}`
  const seed = [item.date, fallbackTitle].filter(Boolean).join(' ')

  return parserState.headingSlugger.slug(seed)
}

export const tokenizePageSectionSource = (source = '', options = {}) => {
  const {
    allowHeadingTokens = true,
    parserState = createParserState(),
    codeToolbarDefault = null,
    locale = null,
    localeRouting = null,
    localizeHref: explicitLocalizeHref = null,
    // ? opt-in: PAGE sources strip their leading frontmatter block (metadata,
    //   never content — it would render as a setext <h2> polluting the ToC);
    //   non-page sources (assistant answers!) may legitimately START with ---
    //   and must never lose content to the strip. The block's `faq` becomes
    //   the page's closing FAQ token.
    stripFrontmatter: stripLeadingFrontmatter = false
  } = options
  const localizeHref = typeof explicitLocalizeHref === 'function'
    ? explicitLocalizeHref
    : (locale && localeRouting ? (href) => localizeDocHref(href, locale, localeRouting) : null)
  // ? normalized BEFORE the block is read: dev sources arrive with vue-i18n's
  //   brace escapes, and the FAQ text must see the same characters the body does
  const normalizedInput = normalizePageSectionSource(source)
  const frontmatter = stripLeadingFrontmatter ? parseFrontmatter(normalizedInput) : null
  const faqItems = allowHeadingTokens && frontmatter?.data ? normalizePageFaq(frontmatter.data.faq) : []
  // ? Convert native <details>/<summary> to the expandable syntax BEFORE shielding
  //   so any dedented body code is shielded/restored flush-left (not nested)
  const preparedSource = frontmatter ? frontmatter.content : normalizedInput
  const normalizedSource = normalizeNativeDetails(preparedSource)
  const { source: sourceWithShieldedCode, codeSegmentsMap } = shieldMarkdownCodeSegments(normalizedSource)
  const { source: sourceWithTimelines, timelineMap } = extractTimelineBlocks(sourceWithShieldedCode)

  timelineMap.forEach((data, marker) => {
    timelineMap.set(marker, {
      ...data,
      items: data.items.map((item) => ({
        ...item,
        content: restoreShieldedCodeSegments(item.content, codeSegmentsMap)
      }))
    })
  })

  const { source: sourceWithSteppers, stepperMap } = extractStepperBlocks(sourceWithTimelines)

  stepperMap.forEach((data, marker) => {
    stepperMap.set(marker, {
      ...data,
      steps: data.steps.map((step) => ({
        ...step,
        content: restoreShieldedCodeSegments(step.content, codeSegmentsMap)
      }))
    })
  })

  const { source: sourceWithExpandables, expandableMap } = extractExpandableBlocks(sourceWithSteppers)

  expandableMap.forEach((data, marker) => {
    expandableMap.set(marker, {
      ...data,
      // ? the title is shielded too (inline code in a <summary> becomes a marker)
      title: restoreShieldedCodeSegments(data.title, codeSegmentsMap),
      content: restoreShieldedCodeSegments(data.content, codeSegmentsMap)
    })
  })

  const { source: sourceWithCards, cardsMap } = extractCardsBlocks(sourceWithExpandables)
  const { source: sourceWithQuickLinks, quickLinksMap } = extractQuickLinksBlocks(sourceWithCards)
  const { source: sourceWithFiles, fileMap } = extractFileBlocks(sourceWithQuickLinks)
  const { source: sourceWithEmbeddedUrls, embeddedUrlMap } = extractEmbeddedUrlBlocks(sourceWithFiles)
  const { source: sourceWithCodeExamples, codeExampleMap } = extractCodeExampleBlocks(sourceWithEmbeddedUrls)
  const { source: sourceWithTerminals, terminalMap } = extractTerminalBlocks(sourceWithCodeExamples)
  const { source: sourceWithApiBlocks, apiBlockMap } = extractApiBlocks(sourceWithTerminals)
  const { source: sourceWithReleasePages, releasePagesMap } = extractReleasePagesBlocks(sourceWithApiBlocks)

  fileMap.forEach((data, marker) => {
    fileMap.set(marker, {
      ...data,
      caption: restoreShieldedCodeSegments(data.caption, codeSegmentsMap)
    })
  })

  embeddedUrlMap.forEach((data, marker) => {
    embeddedUrlMap.set(marker, {
      ...data,
      caption: restoreShieldedCodeSegments(data.caption, codeSegmentsMap)
    })
  })

  codeExampleMap.forEach((data, marker) => {
    codeExampleMap.set(marker, {
      ...data,
      caption: restoreShieldedCodeSegments(data.caption, codeSegmentsMap)
    })
  })

  terminalMap.forEach((data, marker) => {
    terminalMap.set(marker, {
      ...data,
      caption: restoreShieldedCodeSegments(data.caption, codeSegmentsMap)
    })
  })

  const markdown = createMarkdownBlockParser(localizeHref, { allowHeadingTokens })
  const markdownInline = createMarkdownInlineParser(localizeHref)
  const markdownEnv = {}
  const parsed = markdown.parse(restoreShieldedCodeSegments(sourceWithReleasePages, codeSegmentsMap), markdownEnv)
  const tokens = []

  let level = 0
  let tag = ''
  let headingVersionMeta = null

  const blockquote = {
    depth: 0,
    content: '',
    alertType: '',
    firstInline: true
  }

  const resetBlockquote = () => {
    blockquote.content = ''
    blockquote.alertType = ''
    blockquote.firstInline = true
  }

  const flushBlockquote = () => {
    const content = blockquote.content
      .replace(/<p>\s*<\/p>/g, '')
      .trim()

    tokens.push({
      tag: 'blockquote',
      content,
      alertType: blockquote.alertType
    })

    resetBlockquote()
  }

  const appendBlockquoteTag = (element, open) => {
    if (!element.tag || element.tag === 'blockquote') {
      return
    }

    // ? attributes carry what Markdown asked for — a cell's text-align, an
    //   ordered list's start, a task item's class
    blockquote.content += open
      ? `<${element.tag}${renderTokenAttributes(element)}>`
      : `</${element.tag}>`
  }

  parsed.forEach((element) => {
    if (element.type === 'blockquote_open') {
      if (blockquote.depth === 0) {
        resetBlockquote()
      }

      blockquote.depth++
      return
    }

    if (element.type === 'blockquote_close' && blockquote.depth > 0) {
      blockquote.depth--

      if (blockquote.depth === 0) {
        flushBlockquote()
      }

      return
    }

    if (blockquote.depth > 0) {
      if (element.type === 'inline') {
        const rawInline = element.content

        if (blockquote.firstInline) {
          blockquote.firstInline = false

          const alert = parseAlertMarker(rawInline)
          if (alert !== null) {
            blockquote.alertType = alert.type

            if (alert.content !== '') {
              blockquote.content += markdownInline.renderInline(alert.content, markdownEnv)
            }

            return
          }
        }

        blockquote.content += markdownInline.renderInline(rawInline, markdownEnv)
        return
      }

      if (element.type === 'fence') {
        const language = parseFenceLanguage(element.info)
        const escaped = String(element.content)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')

        const languageClass = language ? ` class="language-${language}"` : ''
        blockquote.content += `<pre><code${languageClass}>${escaped}</code></pre>`
        return
      }

      if (element.type === 'math_block') {
        blockquote.content += renderBlockToken(markdown, element, markdownEnv)
        return
      }

      // ? a table scrolls inside its own wrapper, as it does at the top level —
      //   bare, its max-content width would overflow the hint on narrow screens
      if (element.type === 'table_open') {
        blockquote.content += TABLE_OPEN
        return
      }

      if (element.type === 'table_close') {
        blockquote.content += TABLE_CLOSE
        return
      }

      if (element.type.endsWith('_open')) {
        appendBlockquoteTag(element, true)
        return
      }

      if (element.type.endsWith('_close')) {
        appendBlockquoteTag(element, false)
        return
      }

      return
    }

    switch (element.type) {
      case 'bullet_list_open':
      case 'ordered_list_open':
      case 'table_open':
        level++
    }

    if (element.type === 'inline') {
      element.content = renderInlineToken(markdown, markdownInline, element, markdownEnv)
    }

    if (level === 0) {
      switch (element.type) {
        case 'heading_open':
          tag = allowHeadingTokens ? element.tag : 'p'
          headingVersionMeta = allowHeadingTokens ? (element.meta?.headingVersion || null) : null
          break
        case 'paragraph_open':
        case 'list_item_open':
          tag = element.tag
          headingVersionMeta = null
          break
      }

      switch (element.type) {
        case 'inline': {
          const anchorId = getHeadingAnchorId(markdown, tag, element, markdownEnv, parserState)

          if (timelineMap.has(element.content.trim())) {
            const data = timelineMap.get(element.content.trim())

            tokens.push({
              tag: 'timeline',
              items: data.items.map((item, itemIndex) => {
                const itemTokens = tokenizePageSectionSource(item.content, {
                  allowHeadingTokens: false,
                  parserState,
                  codeToolbarDefault,
                  localizeHref
                })

                return {
                  date: item.date,
                  tags: item.tags,
                  anchorId: getTimelineItemAnchorId({
                    item,
                    itemTokens,
                    itemIndex,
                    parserState
                  }),
                  tokens: itemTokens
                }
              })
            })
            break
          }

          if (stepperMap.has(element.content.trim())) {
            const data = stepperMap.get(element.content.trim())

            tokens.push({
              tag: 'stepper',
              steps: data.steps.map((step) => ({
                title: step.title,
                icon: step.icon,
                activeIcon: step.activeIcon,
                doneIcon: step.doneIcon,
                errorIcon: step.errorIcon,
                tokens: tokenizePageSectionSource(step.content, {
                  allowHeadingTokens: false,
                  parserState,
                  codeToolbarDefault,
                  localizeHref
                })
              }))
            })
            break
          }

          if (expandableMap.has(element.content.trim())) {
            const data = expandableMap.get(element.content.trim())

            tokens.push({
              tag: 'expandable',
              title: data.title,
              titleHTML: renderExpandableTitle(markdownInline, data.title, markdownEnv),
              open: data.open,
              tokens: tokenizePageSectionSource(data.content, {
                allowHeadingTokens: false,
                parserState,
                codeToolbarDefault,
                localizeHref
              })
            })
            break
          }

          if (cardsMap.has(element.content.trim())) {
            const data = cardsMap.get(element.content.trim())

            tokens.push({
              tag: 'cards',
              title: data.title,
              items: typeof localizeHref === 'function'
                ? data.items.map(item => ({
                    ...item,
                    to: item.to ? localizeHref(item.to) : item.to,
                    href: item.href ? localizeHref(item.href) : item.href
                  }))
                : data.items
            })
            break
          }

          if (quickLinksMap.has(element.content.trim())) {
            const data = quickLinksMap.get(element.content.trim())

            tokens.push({
              tag: 'quick-links',
              title: data.title,
              items: typeof localizeHref === 'function'
                ? data.items.map(item => ({
                    ...item,
                    to: item.to ? localizeHref(item.to) : item.to,
                    href: item.href ? localizeHref(item.href) : item.href
                  }))
                : data.items
            })
            break
          }

          if (fileMap.has(element.content.trim())) {
            const data = fileMap.get(element.content.trim())

            tokens.push({
              tag: 'file',
              map: element.map,
              src: data.src,
              title: data.title || getFileTitleFromSrc(data.src),
              size: data.size,
              caption: data.caption !== ''
                ? markdownInline.renderInline(data.caption, markdownEnv)
                : ''
            })
            break
          }

          if (embeddedUrlMap.has(element.content.trim())) {
            const data = embeddedUrlMap.get(element.content.trim())

            tokens.push({
              tag: 'embedded-url',
              map: element.map,
              url: data.url,
              title: data.title,
              caption: data.caption !== ''
                ? markdownInline.renderInline(data.caption, markdownEnv)
                : ''
            })
            break
          }

          if (codeExampleMap.has(element.content.trim())) {
            const data = codeExampleMap.get(element.content.trim())

            tokens.push({
              tag: 'code-example',
              map: element.map,
              codeIndex: parserState.codeIndex++,
              src: data.src,
              title: data.title,
              expanded: data.expanded,
              codepen: data.codepen,
              scrollable: data.scrollable,
              overflow: data.overflow,
              height: data.height,
              caption: data.caption !== ''
                ? markdownInline.renderInline(data.caption, markdownEnv)
                : ''
            })
            break
          }

          if (terminalMap.has(element.content.trim())) {
            const data = terminalMap.get(element.content.trim())

            tokens.push({
              tag: 'terminal',
              map: element.map,
              codeIndex: parserState.codeIndex++,
              engine: data.engine,
              title: data.title,
              command: data.command,
              commands: data.commands,
              height: data.height,
              autorun: data.autorun,
              runLabel: data.runLabel,
              caption: data.caption !== ''
                ? markdownInline.renderInline(data.caption, markdownEnv)
                : ''
            })
            break
          }

          if (apiBlockMap.has(element.content.trim())) {
            const data = apiBlockMap.get(element.content.trim())

            tokens.push({
              tag: 'api',
              map: element.map,
              src: data.src,
              title: data.title,
              pageLink: data.pageLink
            })
            break
          }

          if (releasePagesMap.has(element.content.trim())) {
            const data = releasePagesMap.get(element.content.trim())

            tokens.push({
              tag: 'release-pages',
              map: element.map,
              version: data.version,
              title: data.title,
              subtitle: data.subtitle,
              books: data.books,
              expanded: data.expanded
            })
            break
          }

          if (tag === 'p') {
            const imageToken = parseStandaloneImageToken(element.content)

            if (imageToken !== null) {
              tokens.push({
                ...imageToken,
                map: element.map
              })
              break
            }
          }

          tokens.push({
            tag,
            map: element.map,
            anchorId,
            content: element.content,
            info: element.info,
            ...(headingVersionMeta || {})
          })
          headingVersionMeta = null
          break
        }

        case 'fence':
          pushSourceCodeToken(tokens, element, parserState, codeToolbarDefault)
          break

        case 'math_block':
          tokens.push({
            tag: 'html',
            content: renderBlockToken(markdown, element, markdownEnv)
          })
          break

        case 'html_block': {
          const figureImageToken = parseFigureImageToken(element.content)

          if (figureImageToken !== null) {
            tokens.push({
              ...figureImageToken,
              map: element.map
            })
            break
          }

          tokens.push({
            tag: 'html',
            // ? Balanced so the SSR string render can't leak an unclosed tag
            //   into sibling blocks (see balanceHtmlBlock)
            content: rewriteHtmlLinks(balanceHtmlBlock(element.content), localizeHref)
          })
          break
        }
      }
    } else if (level > 0) {
      const parent = tokens[tokens.length - 1]

      switch (element.type) {
        case 'bullet_list_open':
          if (level === 1) {
            const attributes = getTokenAttributes(element)

            tokens.push({
              tag: 'ul',
              content: '',
              ...(attributes !== null ? { attrs: attributes } : {})
            })
          } else {
            parent.content += `<ul${renderTokenAttributes(element)}>`
          }
          break

        case 'ordered_list_open':
          if (level === 1) {
            const attributes = getTokenAttributes(element)

            tokens.push({
              tag: 'ol',
              content: '',
              ...(attributes !== null ? { attrs: attributes } : {})
            })
          } else {
            parent.content += `<ol${renderTokenAttributes(element)}>`
          }
          break

        case 'table_open':
          if (level === 1) {
            tokens.push({
              tag: 'table',
              content: ''
            })
          } else {
            parent.content += TABLE_OPEN
          }
          break

        case 'list_item_open':
          parent.content += `<li${renderTokenAttributes(element)}>`
          break

        case 'thead_open':
          parent.content += '<thead>'
          break
        case 'tbody_open':
          parent.content += '<tbody>'
          break
        case 'tr_open':
          parent.content += '<tr>'
          break
        // ? a column's alignment (|:-|:-:|-:|) arrives as a text-align style
        case 'th_open':
          parent.content += `<th${renderTokenAttributes(element)}>`
          break
        case 'td_open':
          parent.content += `<td${renderTokenAttributes(element)}>`
          break

        case 'inline':
          parent.content += element.content
          break
        case 'math_block':
          parent.content += renderBlockToken(markdown, element, markdownEnv)
          break
        case 'html_inline':
        case 'html_block':
          parent.content += rewriteHtmlLinks(element.content, localizeHref)
          break

        case 'list_item_close':
          parent.content += '</li>'
          break

        case 'bullet_list_close':
          if (level > 1) {
            parent.content += '</ul>'
          }
          break

        case 'ordered_list_close':
          if (level > 1) {
            parent.content += '</ol>'
          }
          break

        case 'table_close':
          if (level > 1) {
            parent.content += TABLE_CLOSE
          }
          break

        case 'thead_close':
          parent.content += '</thead>'
          break
        case 'tbody_close':
          parent.content += '</tbody>'
          break
        case 'tr_close':
          parent.content += '</tr>'
          break
        case 'th_close':
          parent.content += '</th>'
          break
        case 'td_close':
          parent.content += '</td>'
          break
      }
    }

    switch (element.type) {
      case 'bullet_list_close':
      case 'ordered_list_close':
      case 'table_close':
        level--
    }
  })

  // @ Closing FAQ (page sources whose frontmatter declares one)
  if (faqItems.length > 0) {
    tokens.push(buildFaqToken(faqItems, { markdownInline, markdownEnv, parserState, codeToolbarDefault, localizeHref }))
  }

  return tokens
}