/**
 * Release pages summary model — derives the list of new/coming and
 * updated/updating pages for an upcoming or released docs version straight
 * from the page registry (`virtual:docsector-books`) and `page-version-status.js`.
 *
 * Pure and deterministic so SSR prerendering and client hydration always emit
 * the exact same structure.
 */

import {
  current as currentDocsVersion,
  describe as describePageStatus,
  latest as latestReleased,
  normalize as normalizeUpdated,
  parse as parseVersion,
  upcoming as isUpcomingVersion
} from './page-version-status.js'

const compareMinor = (a, b) => (a.major - b.major) || (a.minor - b.minor)

const comparePrerelease = (a, b) => {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1

  const left = a.split('.')
  const right = b.split('.')
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if (left[i] === undefined) return -1
    if (right[i] === undefined) return 1
    if (left[i] === right[i]) continue

    const x = /^\d+$/.test(left[i]) ? Number(left[i]) : null
    const y = /^\d+$/.test(right[i]) ? Number(right[i]) : null
    if (x !== null && y !== null) {
      if (x !== y) return x - y
      continue
    }
    if (x !== null) return -1
    if (y !== null) return 1
    return left[i] < right[i] ? -1 : 1
  }

  return 0
}

const compareFull = (a, b) => compareMinor(a, b) || (a.patch - b.patch) || comparePrerelease(a.prerelease, b.prerelease)

const formatVersion = (parsed) => `v${parsed.major}.${parsed.minor}.${parsed.patch}${parsed.prerelease ? `-${parsed.prerelease}` : ''}`

const isEligibleEntry = (entry) => {
  if (!entry || entry.versionCurrent !== true) return false
  const config = entry.page?.config
  if (!config || typeof config !== 'object') return false
  if (config.status === 'draft' || config.status === 'empty') return false
  if (config.menu?.hidden === true) return false
  if (typeof config.link?.to === 'string' && config.link.to.trim() !== '') return false
  return true
}

const extractReleaseMeta = (entry) => {
  const config = entry.page?.config || {}
  const rawVersion = config.version ?? config.pageVersion ?? config.since ?? null
  const pageVersion = typeof rawVersion === 'string' ? rawVersion.trim() : null
  const pageUpdated = normalizeUpdated(config.updated)

  return {
    version: entry.version,
    status: config.status || 'done',
    pageVersion: pageVersion || null,
    pageUpdated
  }
}

const resolveEntryTitle = (entry, locale, defaultLocale) => {
  const data = entry.page?.data || {}
  const fromLocale = data?.[locale]?.title
    || data?.['*']?.title
    || data?.[defaultLocale]?.title
    || data?.['en-US']?.title

  if (typeof fromLocale === 'string' && fromLocale.trim() !== '') {
    return fromLocale.trim()
  }

  const segments = String(entry.pagePath || '').split('/').filter(Boolean)
  return segments.at(-1) || entry.book || ''
}

const resolveEntryContext = (entry) => {
  const segments = String(entry.pagePath || '').split('/').filter(Boolean)
  if (segments.length <= 1) {
    return ''
  }

  return segments.slice(0, -1).join(' / ')
}

const matchesVersion = (candidate, targetParsed, { upcomingMode, isPending }) => {
  const parsed = parseVersion(candidate)
  if (!parsed || !targetParsed) return false

  if (upcomingMode) {
    // ? A prerelease of the target that is not out yet ships with the target
    return compareFull(parsed, targetParsed) === 0 || (
      parsed.prerelease !== null &&
      compareMinor(parsed, targetParsed) === 0 &&
      parsed.patch === targetParsed.patch &&
      compareFull(parsed, targetParsed) < 0 &&
      isPending(parsed)
    )
  }

  return compareMinor(parsed, targetParsed) === 0 && compareFull(parsed, targetParsed) <= 0
}

/**
 * Collect distinct parseable release versions named directly by eligible
 * current pages, sorted newest first.
 */
const collectPageVersions = (metas) => {
  const found = []

  for (const meta of metas) {
    for (const candidate of [meta.pageVersion, ...meta.pageUpdated]) {
      if (typeof candidate !== 'string') continue
      const parsed = parseVersion(candidate)
      if (parsed === null) continue

      if (!found.some(other => compareFull(other, parsed) === 0)) {
        found.push(parsed)
      }
    }
  }

  return found.sort((a, b) => compareFull(b, a))
}

/**
 * The version still in development, for docs with no released SemVer: the
 * current docs id, or the lowest unreleased entry when that id is a name
 * (`latest`) instead of a SemVer.
 */
const resolveDevelopment = (versions) => {
  const current = parseVersion(currentDocsVersion(versions))
  if (current !== null) return current

  return (Array.isArray(versions) ? versions : [])
    .filter(entry => entry?.released === false)
    .map(entry => parseVersion(entry.id))
    .filter(parsed => parsed !== null)
    .sort(compareFull)[0] ?? null
}

const isCandidateUpcoming = (parsed, released, currentDocs) => {
  if (released !== null) {
    return isUpcomingVersion(formatVersion(parsed), released)
  }

  // ? When no released SemVer exists in `branding.versions` (e.g. a single
  //   `released: false` current docs entry like `v1.6.0-dev`), compare at
  //   (major, minor, patch) granularity so prereleases of that unreleased
  //   version (`-alpha`/`-beta`) stay upcoming while older versions stay released.
  //   With no SemVer to compare against (only `latest`, `v1.x`, no versions at all)
  //   nothing tells a version is still to come, so it counts as released.
  return currentDocs !== null && (
    compareMinor(parsed, currentDocs) > 0 ||
    (compareMinor(parsed, currentDocs) === 0 && parsed.patch >= currentDocs.patch)
  )
}

/**
 * Pick the release version a `<d-block-release-pages>` block summarizes:
 * explicit `version` attribute first (an unparseable explicit value yields
 * `null` rather than silently showing another release), otherwise the highest
 * upcoming release named by the current docs, else the latest released version
 * (or highest historical page version when no released SemVer is configured).
 */
export const resolveTargetRelease = ({ version = '', pageEntries = [], versions = [] } = {}) => {
  const released = latestReleased(versions)
  const currentDocs = resolveDevelopment(versions)
  const explicit = typeof version === 'string' ? version.trim() : ''

  if (explicit !== '') {
    const explicitParsed = parseVersion(explicit)
    if (explicitParsed === null) {
      return {
        version: null,
        released,
        isUpcoming: false,
        explicit: true
      }
    }

    return {
      version: explicit,
      released,
      isUpcoming: isCandidateUpcoming(explicitParsed, released, currentDocs),
      explicit: true
    }
  }

  const metas = (Array.isArray(pageEntries) ? pageEntries : [])
    .filter(isEligibleEntry)
    .map(extractReleaseMeta)

  const candidates = collectPageVersions(metas)
  const upcomingCandidates = candidates.filter(parsed => isCandidateUpcoming(parsed, released, currentDocs))
  if (upcomingCandidates.length > 0) {
    return {
      version: formatVersion(upcomingCandidates[0]),
      released,
      isUpcoming: true,
      explicit: false
    }
  }

  if (released !== null) {
    return {
      version: released,
      released,
      isUpcoming: false,
      explicit: false
    }
  }

  if (candidates.length > 0) {
    return {
      version: formatVersion(candidates[0]),
      released: null,
      isUpcoming: false,
      explicit: false
    }
  }

  return {
    version: null,
    released: null,
    isUpcoming: false,
    explicit: false
  }
}

const describeTargetChip = ({ status, isNewMatch, matchedVersion, target }) => {
  // ? When no released version exists yet (e.g. a brand-new site whose only
  //   branding.versions entry is `released: false`), synthesize the upcoming
  //   chip directly with the same colours and i18n keys as `describe()`
  if (target.isUpcoming && target.released === null) {
    const kind = isNewMatch ? 'soon' : 'updating'
    return {
      kind,
      color: isNewMatch ? 'warning' : 'deep-purple',
      textColor: isNewMatch ? 'dark' : 'white',
      label: `menu.status.${kind}._`,
      tooltip: `menu.status.${kind}.tooltipVersion`,
      version: matchedVersion
    }
  }

  return describePageStatus(
    {
      status: isNewMatch ? status : 'done',
      pageVersion: isNewMatch ? matchedVersion : null,
      pageUpdated: isNewMatch ? [] : [matchedVersion]
    },
    target.isUpcoming ? target.released : target.version
  )
}

/**
 * Build the structured release-pages summary for rendering.
 */
export const buildReleasePagesModel = ({
  pageEntries = [],
  allBooks = [],
  versions = [],
  version = '',
  books = [],
  locale = 'en-US',
  defaultLocale = 'en-US'
} = {}) => {
  const target = resolveTargetRelease({ version, pageEntries, versions })

  if (!target.version) {
    return {
      version: null,
      released: target.released,
      isUpcoming: false,
      totalCount: 0,
      newCount: 0,
      updatedCount: 0,
      newChipKind: 'new',
      updatedChipKind: 'updated',
      newPages: [],
      updatedPages: [],
      bookGroups: []
    }
  }

  const targetParsed = parseVersion(target.version)
  const currentDocs = resolveDevelopment(versions)
  const matching = {
    upcomingMode: target.isUpcoming,
    isPending: (parsed) => isCandidateUpcoming(parsed, target.released, currentDocs)
  }
  const allowedBooks = Array.isArray(books) && books.length > 0
    ? new Set(books.map(book => String(book).trim()).filter(Boolean))
    : null

  // ! Ordered book descriptors — preserve the docs' own book tab ordering
  const sortedBooks = [...(Array.isArray(allBooks) ? allBooks : [])]
    .filter(book => book && typeof book.id === 'string' && book.id !== '')
    .sort((a, b) => {
      const orderA = Number.isFinite(a.order) ? a.order : Number.MAX_SAFE_INTEGER
      const orderB = Number.isFinite(b.order) ? b.order : Number.MAX_SAFE_INTEGER
      return orderA - orderB
    })

  const bookMap = new Map()
  const bookOrder = new Map()
  sortedBooks.forEach((book, index) => {
    bookMap.set(book.id, book)
    bookOrder.set(book.id, index)
  })

  const newPages = []
  const updatedPages = []
  const groupsByBook = new Map()

  for (const entry of Array.isArray(pageEntries) ? pageEntries : []) {
    if (!isEligibleEntry(entry)) continue

    const bookId = entry.book || entry.page?.config?.book || entry.page?.config?.type || 'manual'
    if (allowedBooks && !allowedBooks.has(bookId)) continue

    const meta = extractReleaseMeta(entry)
    const isNewMatch = meta.pageVersion !== null && matchesVersion(meta.pageVersion, targetParsed, matching)
    const matchedUpdated = isNewMatch
      ? []
      : meta.pageUpdated.filter(id => matchesVersion(id, targetParsed, matching))
    const isUpdatedMatch = matchedUpdated.length > 0

    if (!isNewMatch && !isUpdatedMatch) continue

    // ? Always resolve the chip from the release fact that matched `target`,
    //   never from unrelated older/newer releases on the same page
    const matchedVersion = isNewMatch ? meta.pageVersion : matchedUpdated.at(-1)
    const chip = describeTargetChip({
      status: meta.status,
      isNewMatch,
      matchedVersion,
      target
    })

    if (chip === null) continue

    const bookConfig = bookMap.get(bookId) || entry.bookConfig || {
      id: bookId,
      label: bookId.charAt(0).toUpperCase() + bookId.slice(1),
      icon: 'menu_book'
    }

    const basePath = `/${bookId}${entry.pagePath || ''}`.replace(/\/+$/, '')
    const item = {
      id: basePath,
      book: bookId,
      bookLabel: bookConfig.label || bookId,
      bookIcon: bookConfig.icon || 'menu_book',
      icon: entry.page?.config?.icon || 'description',
      title: resolveEntryTitle(entry, locale, defaultLocale),
      context: resolveEntryContext(entry),
      to: `${basePath}/overview/`,
      category: isNewMatch ? 'new' : 'updated',
      chip
    }

    if (isNewMatch) {
      newPages.push(item)
    } else {
      updatedPages.push(item)

      if (!groupsByBook.has(bookId)) {
        groupsByBook.set(bookId, {
          id: bookId,
          label: bookConfig.label || bookId,
          icon: bookConfig.icon || 'menu_book',
          order: bookOrder.has(bookId) ? bookOrder.get(bookId) : Number.MAX_SAFE_INTEGER,
          items: []
        })
      }
      groupsByBook.get(bookId).items.push(item)
    }
  }

  newPages.sort((a, b) => {
    const orderA = bookOrder.has(a.book) ? bookOrder.get(a.book) : Number.MAX_SAFE_INTEGER
    const orderB = bookOrder.has(b.book) ? bookOrder.get(b.book) : Number.MAX_SAFE_INTEGER
    return orderA - orderB
  })

  const bookGroups = Array.from(groupsByBook.values())
    .sort((a, b) => a.order - b.order)
    .map((group) => ({
      id: group.id,
      label: group.label,
      icon: group.icon,
      items: group.items,
      count: group.items.length
    }))

  return {
    version: target.version,
    released: target.released,
    isUpcoming: target.isUpcoming,
    totalCount: newPages.length + updatedPages.length,
    newCount: newPages.length,
    updatedCount: updatedPages.length,
    newChipKind: target.isUpcoming ? 'soon' : 'new',
    updatedChipKind: target.isUpcoming ? 'updating' : 'updated',
    newPages,
    updatedPages,
    bookGroups
  }
}
