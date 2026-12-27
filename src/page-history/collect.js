/**
 * Build-time per-page git history collector.
 *
 * Walks `git log` in a single async NUL-delimited pass (`-z --first-parent
 * --relative -M --name-status`) across `src/pages/` and produces a compact,
 * deduplicated commit manifest that can be split per locale into
 * `page-history.<lang>.json` for lazy client loading.
 */

import { execFile as execFileCallback } from 'child_process'
import { existsSync, readdirSync } from 'fs'
import { resolve } from 'path'
import { promisify } from 'util'

import {
  isPageHistoryEnabled,
  isValidGitBranch,
  normalizePagesPath,
  parseGitHubRepoAndBranch
} from './client.js'

const execFile = promisify(execFileCallback)

export { isPageHistoryEnabled, parseGitHubRepoAndBranch }

export const PAGE_HISTORY_VERSION = 1
export const DEFAULT_MAX_COMMITS_PER_PAGE = 50

const SAFE_HASH_RE = /^[0-9a-f]{7,40}$/i
const PAGES_PREFIX = 'src/pages/'
const GIT_SHORT_TIMEOUT_MS = 10_000
const GIT_LOG_TIMEOUT_MS = 30_000
const GIT_UNSHALLOW_TIMEOUT_MS = 60_000

const pageHistoryCache = new Map()

function normalizePosixPath (value = '') {
  return String(value || '').replace(/\\/g, '/')
}

function buildGitEnv () {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes'
  }
}

function normalizeMaxCommits (raw) {
  if (raw === undefined || raw === null || raw === '' || typeof raw === 'boolean') {
    return DEFAULT_MAX_COMMITS_PER_PAGE
  }

  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_MAX_COMMITS_PER_PAGE
  }

  return Math.floor(parsed)
}

/**
 * Parse raw NUL-delimited `git log -z --format=%x00%H%x00%cI%x00%an%x00%s
 * --name-status -M --first-parent --relative -- src/pages` output into a
 * deduplicated commit table + per-file ordered short-hash list.
 *
 * NUL separation prevents delimiter injection from arbitrary commit subjects or
 * filenames, stops tracking at file creation (`A`/`C`), ignores deletions (`D`),
 * and follows renames (`Rxxx`) cleanly including same-commit filename swaps.
 *
 * @param {string} rawOutput
 * @param {Iterable<string>} existingRelKeys - Allowed `.md` paths relative to `src/pages/`
 * @param {Object} [options]
 * @param {number} [options.maxCommits=50] - Max commits per file (0 = unlimited)
 * @returns {{ commits: Record<string, [string, string, string, string]>, files: Record<string, string[]> }}
 */
export function parseGitLogHistory (rawOutput = '', existingRelKeys = [], { maxCommits = DEFAULT_MAX_COMMITS_PER_PAGE } = {}) {
  const limit = normalizeMaxCommits(maxCommits)

  // ! Track live git path → Set<canonical current relKey> while walking newest → oldest
  const trackedPaths = new Map()
  for (const rawKey of existingRelKeys || []) {
    const relKey = normalizePosixPath(rawKey).replace(/^\/+/, '')
    if (!relKey || !relKey.endsWith('.md')) continue
    const gitPath = `${PAGES_PREFIX}${relKey}`
    let set = trackedPaths.get(gitPath)
    if (!set) {
      set = new Set()
      trackedPaths.set(gitPath, set)
    }
    set.add(relKey)
  }

  const commits = Object.create(null)
  const files = Object.create(null)

  if (trackedPaths.size === 0 || !rawOutput) {
    return { commits, files }
  }

  const fullToKey = new Map()
  const seenPerFile = new Map()

  const registerCommit = (hash, date, author, subject) => {
    const existingKey = fullToKey.get(hash)
    if (existingKey) return existingKey

    let len = 7
    let key = hash.slice(0, len)
    while (Object.hasOwn(commits, key) && commits[key][0] !== hash && len < hash.length) {
      len++
      key = hash.slice(0, len)
    }

    fullToKey.set(hash, key)
    commits[key] = [hash, date, author, subject]
    return key
  }

  const recordForTargets = (targets, hash, date, author, subject) => {
    let commitKey = null

    for (const relKey of targets) {
      let seen = seenPerFile.get(relKey)
      if (!seen) {
        seen = new Set()
        seenPerFile.set(relKey, seen)
      }

      if (seen.has(hash)) continue
      if (limit > 0 && seen.size >= limit) continue

      if (commitKey === null) {
        commitKey = registerCommit(hash, date, author, subject)
      }

      seen.add(hash)
      if (!Object.hasOwn(files, relKey)) {
        files[relKey] = []
      }
      files[relKey].push(commitKey)
    }
  }

  const parts = String(rawOutput).split('\0')
  let i = 0

  while (i < parts.length) {
    // ? Advance to the empty sentinel token preceding each commit header
    if (parts[i] !== '') {
      i++
      continue
    }

    if (i + 4 >= parts.length) {
      break
    }

    const hash = parts[i + 1].trim()
    const date = parts[i + 2].trim()
    const author = parts[i + 3].trim()
    const subject = parts[i + 4].trim()
    i += 5

    const validHeader = SAFE_HASH_RE.test(hash) && date !== '' && !Number.isNaN(Date.parse(date))
    const pendingRemovals = []
    const pendingRenames = []

    while (i < parts.length && parts[i] !== '') {
      const status = parts[i].replace(/^\r?\n/, '').trim()

      if ((status.startsWith('R') || status.startsWith('C')) && i + 2 < parts.length) {
        const oldPath = normalizePosixPath(parts[i + 1])
        const newPath = normalizePosixPath(parts[i + 2])
        i += 3

        if (!validHeader) continue
        const targets = trackedPaths.get(newPath)
        if (!targets || targets.size === 0) continue

        recordForTargets(targets, hash, date, author, subject)
        if (status.startsWith('R')) {
          pendingRenames.push([oldPath, newPath, [...targets]])
        } else {
          // ? Copied file begins its own history at this commit
          pendingRemovals.push([newPath, [...targets]])
        }
        continue
      }

      if (i + 1 >= parts.length) {
        i++
        break
      }

      const filePath = normalizePosixPath(parts[i + 1])
      i += 2

      if (!validHeader || !filePath || status === 'D') continue

      const targets = trackedPaths.get(filePath)
      if (!targets || targets.size === 0) continue

      recordForTargets(targets, hash, date, author, subject)
      if (status === 'A') {
        // ? Stop walking past file birth so deleted+recreated or
        //   renamed+recreated paths never inherit unrelated older commits
        pendingRemovals.push([filePath, [...targets]])
      }
    }

    // @ Apply removals first, then rename removals, then rename additions so
    //   same-commit swaps and re-creations never clobber one another
    for (const [filePath, removedKeys] of pendingRemovals) {
      const currentSet = trackedPaths.get(filePath)
      if (!currentSet) continue
      for (const key of removedKeys) {
        currentSet.delete(key)
      }
      if (currentSet.size === 0) {
        trackedPaths.delete(filePath)
      }
    }

    for (const [, newPath, movedKeys] of pendingRenames) {
      const currentSet = trackedPaths.get(newPath)
      if (!currentSet) continue
      for (const key of movedKeys) {
        currentSet.delete(key)
      }
      if (currentSet.size === 0) {
        trackedPaths.delete(newPath)
      }
    }

    for (const [oldPath, , movedKeys] of pendingRenames) {
      let oldSet = trackedPaths.get(oldPath)
      if (!oldSet) {
        oldSet = new Set()
        trackedPaths.set(oldPath, oldSet)
      }
      for (const key of movedKeys) {
        oldSet.add(key)
      }
    }
  }

  return { commits, files }
}

/**
 * Split a full page-history manifest into per-locale manifests containing only
 * the files and commits referenced by that locale.
 */
export function splitPageHistoryByLocale (history = {}, langs = []) {
  const result = Object.create(null)
  const allCommits = history?.commits || Object.create(null)
  const allFiles = history?.files || Object.create(null)
  const baseMeta = {
    v: history?.v ?? PAGE_HISTORY_VERSION,
    shallow: history?.shallow === true,
    repo: history?.repo ?? null,
    branch: history?.branch ?? null,
    pagesPath: normalizePagesPath(history?.pagesPath)
  }

  for (const lang of langs) {
    if (typeof lang !== 'string' || !/^[A-Za-z0-9-]+$/.test(lang)) continue
    const suffix = `.${lang}.md`
    const files = Object.create(null)
    const commits = Object.create(null)

    for (const relKey of Object.keys(allFiles)) {
      if (!relKey.endsWith(suffix)) continue
      const keys = allFiles[relKey]
      if (!Array.isArray(keys)) continue
      files[relKey] = keys

      for (const commitKey of keys) {
        if (Object.hasOwn(allCommits, commitKey) && !Object.hasOwn(commits, commitKey)) {
          commits[commitKey] = allCommits[commitKey]
        }
      }
    }

    result[lang] = {
      ...baseMeta,
      commits,
      files
    }
  }

  return result
}

function walkMarkdownRelKeys (pagesDir) {
  const keys = []
  const prefixLen = pagesDir.length + 1

  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = resolve(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath)
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        keys.push(normalizePosixPath(fullPath.slice(prefixLen)))
      }
    }
  }

  walk(pagesDir)
  return keys
}

async function runGit (projectRoot, args, { timeout = GIT_SHORT_TIMEOUT_MS, maxBuffer = 1024 * 1024 } = {}) {
  const { stdout } = await execFile('git', args, {
    cwd: projectRoot,
    encoding: 'utf-8',
    timeout,
    maxBuffer,
    env: buildGitEnv()
  })
  return stdout
}

async function checkAndTryUnshallow (projectRoot, { allowUnshallow = true } = {}) {
  try {
    const isShallow = (await runGit(projectRoot, ['rev-parse', '--is-shallow-repository'])).trim()

    if (isShallow === 'true') {
      if (!allowUnshallow) {
        return { gitAvailable: true, shallow: true }
      }

      try {
        await runGit(projectRoot, ['fetch', '--unshallow'], { timeout: GIT_UNSHALLOW_TIMEOUT_MS })
        return { gitAvailable: true, shallow: false }
      } catch {
        return { gitAvailable: true, shallow: true }
      }
    }

    return { gitAvailable: true, shallow: false }
  } catch {
    return { gitAvailable: false, shallow: false }
  }
}

async function detectCurrentBranch (projectRoot) {
  try {
    const branch = (await runGit(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim()
    if (branch && branch !== 'HEAD' && isValidGitBranch(branch)) {
      return branch
    }
  } catch {
    // detached HEAD or git unavailable
  }

  return null
}

async function detectPagesPath (projectRoot) {
  try {
    const prefix = normalizePosixPath((await runGit(projectRoot, ['rev-parse', '--show-prefix'])).trim())
    const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '')
    return normalizePagesPath(cleanPrefix ? `${cleanPrefix}/src/pages` : 'src/pages')
  } catch {
    return 'src/pages'
  }
}

/**
 * Collect per-file git commit history for published Markdown files under `src/pages/`.
 */
export async function collectPageHistory (projectRoot, {
  config = {},
  maxCommits,
  allowedRelKeys = null,
  allowUnshallow = true,
  forceRefresh = false
} = {}) {
  const resolvedRoot = resolve(projectRoot)
  const effectiveMax = normalizeMaxCommits(maxCommits ?? config?.pageHistory?.maxCommits)
  const githubKey = `${config?.github?.repo || ''}|${config?.github?.branch || ''}|${config?.github?.editBaseUrl || ''}`
  const allowlistKey = Array.isArray(allowedRelKeys) ? [...allowedRelKeys].sort().join('\n') : '*'
  const cacheKey = `${resolvedRoot}::${effectiveMax}::${githubKey}::${allowUnshallow ? '1' : '0'}::${allowlistKey}`

  if (!forceRefresh && pageHistoryCache.has(cacheKey)) {
    return pageHistoryCache.get(cacheKey)
  }

  const job = (async () => {
    const pagesDir = resolve(resolvedRoot, 'src', 'pages')
    const initialGitHub = parseGitHubRepoAndBranch(config)
    const emptyBase = {
      v: PAGE_HISTORY_VERSION,
      shallow: false,
      repo: initialGitHub.repo,
      branch: initialGitHub.repo ? (initialGitHub.branch || 'main') : null,
      pagesPath: 'src/pages',
      commits: Object.create(null),
      files: Object.create(null)
    }

    if (!existsSync(pagesDir)) {
      return emptyBase
    }

    const existingKeys = Array.isArray(allowedRelKeys)
      ? allowedRelKeys
        .map(key => normalizePosixPath(key).replace(/^\/+/, ''))
        .filter(key => key.endsWith('.md') && !key.includes('..') && existsSync(resolve(pagesDir, key)))
      : walkMarkdownRelKeys(pagesDir)

    const { gitAvailable, shallow } = await checkAndTryUnshallow(resolvedRoot, { allowUnshallow })
    const pagesPath = gitAvailable ? await detectPagesPath(resolvedRoot) : 'src/pages'
    // ? Resolve editBaseUrl branch AFTER pagesPath so monorepo prefixes
    //   (e.g. `docs/src/pages`) are stripped rather than swallowed into branch
    const { repo, branch: configBranch } = parseGitHubRepoAndBranch(config, { pagesPath })
    // ? Only expose branch when a public GitHub repo is configured
    const branch = repo
      ? (configBranch || (gitAvailable ? await detectCurrentBranch(resolvedRoot) : null) || 'main')
      : null

    if (!gitAvailable || existingKeys.length === 0) {
      return {
        ...emptyBase,
        shallow,
        repo,
        branch,
        pagesPath
      }
    }

    try {
      const rawOutput = await runGit(
        resolvedRoot,
        [
          '-c', 'core.quotePath=false',
          'log',
          '-z',
          '--first-parent',
          '--relative',
          '--format=%x00%H%x00%cI%x00%an%x00%s',
          '--name-status',
          '-M',
          '--',
          'src/pages'
        ],
        {
          timeout: GIT_LOG_TIMEOUT_MS,
          maxBuffer: 64 * 1024 * 1024
        }
      )

      const { commits, files } = parseGitLogHistory(rawOutput, existingKeys, { maxCommits: effectiveMax })

      return {
        v: PAGE_HISTORY_VERSION,
        shallow,
        repo,
        branch,
        pagesPath,
        commits,
        files
      }
    } catch (error) {
      console.warn(`[docsector] Could not collect page history: ${error?.message || String(error)}`)
      return {
        ...emptyBase,
        shallow,
        branch,
        pagesPath
      }
    }
  })()

  pageHistoryCache.set(cacheKey, job)
  return job
}

export function resetPageHistoryBuildCache () {
  pageHistoryCache.clear()
}
