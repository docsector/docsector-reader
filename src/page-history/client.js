/**
 * Docsector Reader — Lazy per-locale page git history loader & shared helpers.
 *
 * Mirrors `src/search/content-index.js`: the build emits one compact,
 * deduplicated `page-history.<lang>.json` per configured locale and this module
 * fetches it only when a reader clicks the Changelog button, caching valid
 * manifests for the session without permanently caching transient errors.
 */

const manifests = new Map()
const pendingManifests = new Map()

const SAFE_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const SAFE_HASH_RE = /^[0-9a-f]{7,40}$/i
const SAFE_BRANCH_RE = /^[A-Za-z0-9._/-]+$/
const SAFE_LANG_RE = /^[A-Za-z0-9-]+$/
const SAFE_PATH_SEGMENT_RE = /^[A-Za-z0-9._-]+$/

export function isValidGitHubRepo (repo) {
  if (typeof repo !== 'string' || !SAFE_REPO_RE.test(repo)) return false
  const [owner, name] = repo.split('/')
  return owner !== '.' && owner !== '..' && name !== '.' && name !== '..'
}

export function isValidGitBranch (branch) {
  if (typeof branch !== 'string' || branch === '') return false
  if (!SAFE_BRANCH_RE.test(branch)) return false
  if (branch.startsWith('/') || branch.endsWith('/') || branch.includes('//') || branch.includes('..')) {
    return false
  }
  return branch.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..')
}

export function normalizePagesPath (pagesPath) {
  const raw = typeof pagesPath === 'string' ? pagesPath.trim().replace(/^\/+|\/+$/g, '') : ''
  if (!raw || raw.includes('\\') || raw.includes('..')) {
    return 'src/pages'
  }
  const segments = raw.split('/')
  if (segments.some(segment => !segment || !SAFE_PATH_SEGMENT_RE.test(segment) || segment === '.' || segment === '..')) {
    return 'src/pages'
  }
  return segments.join('/')
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const isPlainRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Extract validated GitHub `owner/repo` and `branch` from Docsector config.
 * Parses `github.editBaseUrl` via `URL` so only `github.com` / `www.github.com`
 * hosts are accepted, branches containing `/` (e.g. `release/1.6`) are
 * preserved intact, and monorepo subdirectories (e.g. `docs/src/pages`) are
 * stripped from the branch segment.
 *
 * @param {Object} [config]
 * @param {{ pagesPath?: string }} [options]
 * @returns {{ repo: string | null, branch: string | null }}
 */
export function parseGitHubRepoAndBranch (config = {}, { pagesPath = 'src/pages' } = {}) {
  const github = config?.github || {}
  let repo = typeof github.repo === 'string' ? github.repo.trim().replace(/^\/+|\/+$/g, '') : ''
  let branch = typeof github.branch === 'string' ? github.branch.trim() : ''

  const editBaseUrl = typeof github.editBaseUrl === 'string' ? github.editBaseUrl.trim() : ''
  if (editBaseUrl) {
    try {
      const parsedUrl = new URL(editBaseUrl)
      const host = parsedUrl.hostname.toLowerCase()
      if (
        (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') &&
        (host === 'github.com' || host === 'www.github.com')
      ) {
        const safePagesPath = normalizePagesPath(pagesPath)
        const pathSuffixes = safePagesPath !== 'src/pages'
          ? `${escapeRegExp(safePagesPath)}|src\\/pages`
          : 'src\\/pages'
        const pattern = new RegExp(`^\\/([^/]+\\/[^/]+)\\/(?:edit|blob|tree)\\/(.+?)(?:\\/(?:${pathSuffixes})(?:\\/.*)?|\\/?)$`, 'i')
        const match = parsedUrl.pathname.match(pattern)
        if (match) {
          if (!isValidGitHubRepo(repo)) repo = match[1]
          if (!branch) {
            const candidate = match[2].replace(/\/+$/, '')
            branch = isValidGitBranch(candidate) ? candidate : candidate.split('/')[0]
          }
        }
      }
    } catch {
      // Invalid URL — ignore editBaseUrl
    }
  }

  return {
    repo: isValidGitHubRepo(repo) ? repo : null,
    branch: isValidGitBranch(branch) ? branch : null
  }
}

/**
 * Determine whether per-page git changelog is enabled for a Docsector config.
 * Explicit boolean `pageHistory.enabled` wins; when omitted, auto-enables only
 * when a public GitHub repository is configured so private repos without
 * `github.repo` / `github.editBaseUrl` never publish git history unintentionally.
 */
export function isPageHistoryEnabled (config = {}) {
  if (typeof config?.pageHistory?.enabled === 'boolean') {
    return config.pageHistory.enabled
  }

  return parseGitHubRepoAndBranch(config).repo !== null
}

/**
 * Resolve the `src/pages/`-relative Markdown file key for the active route.
 */
export function resolvePageFileKey ({ route, store, lang } = {}) {
  if (!lang || !SAFE_LANG_RE.test(lang)) {
    return ''
  }

  if (route?.matched?.[0]?.meta?.isHomeRoute === true || store?.state?.page?.base === 'home') {
    return `Homepage.${lang}.md`
  }

  const relative = store?.state?.page?.relative
  const subpage = typeof relative === 'string' && relative.replace(/^\/+|\/+$/g, '') !== ''
    ? relative.replace(/^\/+|\/+$/g, '')
    : 'overview'

  const sourcePathBase = route?.matched?.[0]?.meta?.sourcePathBase
  if (typeof sourcePathBase === 'string' && sourcePathBase.length > 0) {
    return `${sourcePathBase}.${subpage}.${lang}.md`
  }

  const base = store?.state?.page?.base
  if (!base) return ''
  return `${base}.${subpage}.${lang}.md`
}

export function getPageHistoryManifest (lang) {
  return manifests.get(lang) ?? null
}

export function ensurePageHistory (lang, options = {}) {
  const {
    base = import.meta.env?.BASE_URL || '/',
    fetcher = typeof fetch !== 'undefined' ? fetch : null
  } = options

  if (typeof lang !== 'string' || !SAFE_LANG_RE.test(lang)) {
    return Promise.resolve(null)
  }
  if (manifests.has(lang)) {
    return Promise.resolve(manifests.get(lang))
  }
  if (pendingManifests.has(lang)) {
    return pendingManifests.get(lang)
  }
  if (!fetcher) {
    return Promise.resolve(null)
  }

  const rawBase = String(base || '/')
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`

  const loading = fetcher(`${normalizedBase}page-history.${lang}.json`)
    .then((response) => (response?.ok ? response.json() : null))
    .catch(() => null)
    .then((manifest) => {
      pendingManifests.delete(lang)

      // ? Only cache valid manifests — transient network/5xx failures or
      //   corrupt payloads must never stick for the session
      if (isPlainRecord(manifest) && isPlainRecord(manifest.files) && isPlainRecord(manifest.commits)) {
        manifests.set(lang, manifest)
        return manifest
      }

      return null
    })

  pendingManifests.set(lang, loading)

  return loading
}

export function buildGitHubCommitUrl (repo, hash) {
  if (!isValidGitHubRepo(repo)) return null
  if (typeof hash !== 'string' || !SAFE_HASH_RE.test(hash)) return null
  return `https://github.com/${repo}/commit/${hash}`
}

export function buildGitHubFileHistoryUrl (repo, branch, fileKey, pagesPath = 'src/pages') {
  if (!isValidGitHubRepo(repo)) return null
  const safeBranch = isValidGitBranch(branch) ? branch : 'main'
  const cleanKey = String(fileKey || '').replace(/^\/+/, '')
  if (!cleanKey || cleanKey.includes('..') || cleanKey.includes('\\')) return null

  const safePagesPath = normalizePagesPath(pagesPath)
  const encodedBranch = safeBranch.split('/').map(segment => encodeURIComponent(segment)).join('/')
  const encodedPath = cleanKey.split('/').map(segment => encodeURIComponent(segment)).join('/')
  return `https://github.com/${repo}/commits/${encodedBranch}/${safePagesPath}/${encodedPath}`
}

/**
 * Expand commit records for one page file key from a loaded history manifest.
 */
export function resolveFileHistory (manifest, fileKey) {
  const repo = isValidGitHubRepo(manifest?.repo) ? manifest.repo : null
  const branch = isValidGitBranch(manifest?.branch) ? manifest.branch : null
  const pagesPath = normalizePagesPath(manifest?.pagesPath)
  const shallow = manifest?.shallow === true
  const fileHistoryUrl = repo
    ? buildGitHubFileHistoryUrl(repo, branch || 'main', fileKey, pagesPath)
    : null

  const filesTable = manifest?.files
  const commitKeys = (filesTable && Object.hasOwn(filesTable, fileKey) && Array.isArray(filesTable[fileKey]))
    ? filesTable[fileKey]
    : []
  const commitTable = manifest?.commits || null
  const entries = []

  for (const key of commitKeys) {
    if (!commitTable || !Object.hasOwn(commitTable, key)) continue
    const tuple = commitTable[key]
    if (!Array.isArray(tuple) || tuple.length < 4) continue

    const [hash, date, author, subject] = tuple
    if (typeof hash !== 'string' || !SAFE_HASH_RE.test(hash) || typeof date !== 'string') continue

    entries.push({
      hash,
      shortHash: hash.slice(0, 7),
      date,
      author: typeof author === 'string' ? author : '',
      subject: typeof subject === 'string' ? subject : '',
      url: buildGitHubCommitUrl(repo, hash)
    })
  }

  return {
    entries,
    shallow,
    repo,
    branch,
    pagesPath,
    fileHistoryUrl
  }
}

export function resetPageHistoryCache () {
  manifests.clear()
  pendingManifests.clear()
}
