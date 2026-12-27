import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import Hjson from 'hjson'
import { createRenderer, defineComponent, nextTick, reactive } from 'vue'
import { createI18n } from 'vue-i18n'
import { parse as parseSFC } from 'vue/compiler-sfc'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { usePageChangelog } from '../src/composables/usePageChangelog.js'

import { buildMessages } from '../src/i18n/helpers.js'
import {
  buildGitHubCommitUrl,
  buildGitHubFileHistoryUrl,
  ensurePageHistory,
  getPageHistoryManifest,
  isPageHistoryEnabled,
  parseGitHubRepoAndBranch,
  resetPageHistoryCache,
  resolveFileHistory,
  resolvePageFileKey
} from '../src/page-history/client.js'
import {
  collectPageHistory,
  parseGitLogHistory,
  resetPageHistoryBuildCache,
  splitPageHistoryByLocale
} from '../src/page-history/collect.js'
import { createQuasarConfig, findGitHubRepo } from '../src/quasar.factory.js'

// ! Isolated git environment — never inherits host ~/.gitconfig hooks, GPG
//   signing, or ambient GIT_DIR/GIT_WORK_TREE variables
const isolatedGitEnv = (extra = {}) => {
  const env = { ...process.env }
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  delete env.GIT_INDEX_FILE
  delete env.GIT_COMMON_DIR
  return {
    ...env,
    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test Author',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test Author',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    ...extra
  }
}

const runIsolatedGit = (cwd, args, extraEnv = {}) => execFileSync(
  'git',
  ['-c', 'commit.gpgsign=false', ...args],
  { cwd, encoding: 'utf-8', env: isolatedGitEnv(extraEnv) }
)

const buildZLog = (records) => {
  const tokens = []
  for (const { hash, date, author, subject, changes } of records) {
    tokens.push('', hash, date, author, subject)
    changes.forEach((change, idx) => {
      const status = idx === 0 ? `\n${change[0]}` : change[0]
      tokens.push(status, ...change.slice(1))
    })
  }
  return tokens.join('\0')
}

describe('page-history collector & URL safety', () => {
  afterEach(() => {
    resetPageHistoryBuildCache()
    resetPageHistoryCache()
  })

  it('extracts repo and slashed branches safely from github config and rejects spoofed hosts', () => {
    expect(parseGitHubRepoAndBranch({
      github: {
        repo: 'bootgly/bootgly_docs',
        editBaseUrl: 'https://github.com/bootgly/bootgly_docs/edit/main/src/pages'
      }
    })).toEqual({
      repo: 'bootgly/bootgly_docs',
      branch: 'main'
    })

    expect(parseGitHubRepoAndBranch({
      github: {
        editBaseUrl: 'https://github.com/org/docs/blob/release/1.6/src/pages'
      }
    })).toEqual({
      repo: 'org/docs',
      branch: 'release/1.6'
    })

    // Monorepo editBaseUrl strips custom pagesPath (e.g. docs/src/pages) without swallowing it into branch
    expect(parseGitHubRepoAndBranch({
      github: {
        editBaseUrl: 'https://github.com/acme/monorepo/edit/main/docs/src/pages'
      }
    }, { pagesPath: 'docs/src/pages' })).toEqual({
      repo: 'acme/monorepo',
      branch: 'main'
    })

    expect(parseGitHubRepoAndBranch({
      github: {
        editBaseUrl: 'https://github.com/acme/monorepo/edit/release/1.6/docs/src/pages/'
      }
    }, { pagesPath: 'docs/src/pages' })).toEqual({
      repo: 'acme/monorepo',
      branch: 'release/1.6'
    })

    // ? An invalid `repo` (a full URL) never blocks the one `editBaseUrl` names
    expect(parseGitHubRepoAndBranch({
      github: {
        repo: 'https://github.com/acme/docs',
        editBaseUrl: 'https://github.com/acme/docs/edit/main/src/pages'
      }
    })).toEqual({ repo: 'acme/docs', branch: 'main' })

    // ? A valid `repo` wins over the one `editBaseUrl` names
    expect(parseGitHubRepoAndBranch({
      github: {
        repo: 'acme/docs',
        editBaseUrl: 'https://github.com/fork/docs/edit/main/src/pages'
      }
    })).toEqual({ repo: 'acme/docs', branch: 'main' })

    expect(parseGitHubRepoAndBranch({
      github: { editBaseUrl: 'https://evilgithub.com/attacker/repo/edit/main/src/pages' }
    })).toEqual({ repo: null, branch: null })

    expect(parseGitHubRepoAndBranch({
      github: { repo: '../evil' }
    })).toEqual({ repo: null, branch: null })

    expect(parseGitHubRepoAndBranch({
      github: { repo: 'owner/..', branch: '.' }
    })).toEqual({ repo: null, branch: null })

    // ? Auto-enable only when a public GitHub repo is configured; explicit boolean always wins
    expect(isPageHistoryEnabled({})).toBe(false)
    expect(isPageHistoryEnabled({ github: { repo: 'bootgly/bootgly_docs' } })).toBe(true)
    expect(isPageHistoryEnabled({ github: { repo: 'bootgly/bootgly_docs' }, pageHistory: { enabled: false } })).toBe(false)
    expect(isPageHistoryEnabled({ pageHistory: { enabled: true } })).toBe(true)
  })

  it('finds the repository of the "last updated" dates in the config source', () => {
    const edit = "editBaseUrl: 'https://github.com/acme/docs/edit/main/src/pages'"

    expect(findGitHubRepo(`github: { repo: 'org/site', ${edit} }`)).toBe('org/site')
    expect(findGitHubRepo(`github: { ${edit} }`)).toBe('acme/docs')
    // ? A full URL in `repo` is not an `owner/name`
    expect(findGitHubRepo(`github: { repo: 'https://github.com/acme/docs', ${edit} }`)).toBe('acme/docs')
    expect(findGitHubRepo("github: { repo: 'https://github.com/acme/docs' }")).toBeNull()
    expect(findGitHubRepo('export default {}')).toBeNull()
  })

  it('collects git history across bilingual pages, follows renames, respects allowlist, and works inside a git subdirectory', async () => {
    const repoDir = mkdtempSync(join(tmpdir(), 'docsector-history-'))
    const docsDir = join(repoDir, 'docs')

    try {
      runIsolatedGit(repoDir, ['init', '-b', 'release/1.6'])
      mkdirSync(join(docsDir, 'src/pages/guide'), { recursive: true })

      writeFileSync(join(docsDir, 'src/pages/guide/old-name.overview.en-US.md'), '# Initial\n\nBody.\n')
      writeFileSync(join(docsDir, 'src/pages/guide/old-name.overview.pt-BR.md'), '# Inicial\n\nCorpo.\n')
      writeFileSync(join(docsDir, 'src/pages/guide/secret-draft.overview.en-US.md'), '# Secret\n')
      runIsolatedGit(repoDir, ['add', '.'])
      runIsolatedGit(repoDir, ['commit', '-m', 'docs: add initial guide'], {
        GIT_AUTHOR_DATE: '2026-01-10T10:00:00Z',
        GIT_COMMITTER_DATE: '2026-01-10T10:00:00Z'
      })

      renameSync(
        join(docsDir, 'src/pages/guide/old-name.overview.en-US.md'),
        join(docsDir, 'src/pages/guide/new-name.overview.en-US.md')
      )
      renameSync(
        join(docsDir, 'src/pages/guide/old-name.overview.pt-BR.md'),
        join(docsDir, 'src/pages/guide/new-name.overview.pt-BR.md')
      )
      runIsolatedGit(repoDir, ['add', '-A'])
      runIsolatedGit(repoDir, ['commit', '-m', 'docs: rename guide page'], {
        GIT_AUTHOR_DATE: '2026-02-15T12:00:00Z',
        GIT_COMMITTER_DATE: '2026-02-15T12:00:00Z'
      })

      writeFileSync(join(docsDir, 'src/pages/guide/new-name.overview.en-US.md'), '# Initial\n\nUpdated English.\n')
      runIsolatedGit(repoDir, ['add', '.'])
      runIsolatedGit(repoDir, ['commit', '-m', 'docs(en): refine wording'], {
        GIT_AUTHOR_DATE: '2026-03-20T15:30:00Z',
        GIT_COMMITTER_DATE: '2026-03-20T15:30:00Z'
      })

      const full = await collectPageHistory(docsDir, {
        config: {
          github: {
            editBaseUrl: 'https://github.com/acme/docs/edit/release/1.6/docs/src/pages'
          }
        },
        allowedRelKeys: ['guide/new-name.overview.en-US.md', 'guide/new-name.overview.pt-BR.md'],
        forceRefresh: true
      })

      expect(full.shallow).toBe(false)
      expect(full.repo).toBe('acme/docs')
      expect(full.branch).toBe('release/1.6')
      expect(full.pagesPath).toBe('docs/src/pages')
      // ? Draft / unlisted file excluded by allowlist
      expect(full.files['guide/secret-draft.overview.en-US.md']).toBeUndefined()

      // ? Cache key distinguishes different github.editBaseUrl values without forceRefresh
      const cachedMain = await collectPageHistory(docsDir, {
        config: {
          github: {
            editBaseUrl: 'https://github.com/acme/docs/edit/main/docs/src/pages'
          }
        },
        allowedRelKeys: ['guide/new-name.overview.en-US.md', 'guide/new-name.overview.pt-BR.md']
      })
      const cachedRelease = await collectPageHistory(docsDir, {
        config: {
          github: {
            editBaseUrl: 'https://github.com/acme/docs/edit/release/1.6/docs/src/pages'
          }
        },
        allowedRelKeys: ['guide/new-name.overview.en-US.md', 'guide/new-name.overview.pt-BR.md']
      })
      expect(cachedMain.branch).toBe('main')
      expect(cachedRelease.branch).toBe('release/1.6')

      // ? Private repo (no github config) never leaks local branch name
      const privateHist = await collectPageHistory(docsDir, {
        config: {},
        allowedRelKeys: ['guide/new-name.overview.en-US.md'],
        forceRefresh: true
      })
      expect(privateHist.repo).toBeNull()
      expect(privateHist.branch).toBeNull()

      const byLocale = splitPageHistoryByLocale(full, ['en-US', 'pt-BR', '__proto__'])
      expect(Object.getPrototypeOf(byLocale)).toBeNull()

      const enHistory = resolveFileHistory(byLocale['en-US'], 'guide/new-name.overview.en-US.md')
      expect(enHistory.entries.map(e => e.subject)).toEqual([
        'docs(en): refine wording',
        'docs: rename guide page',
        'docs: add initial guide'
      ])
      expect(enHistory.entries[0].url).toMatch(/^https:\/\/github\.com\/acme\/docs\/commit\/[0-9a-f]{40}$/)
      expect(enHistory.fileHistoryUrl).toBe('https://github.com/acme/docs/commits/release/1.6/docs/src/pages/guide/new-name.overview.en-US.md')

      const ptHistory = resolveFileHistory(byLocale['pt-BR'], 'guide/new-name.overview.pt-BR.md')
      expect(ptHistory.entries.map(e => e.subject)).toEqual([
        'docs: rename guide page',
        'docs: add initial guide'
      ])
      expect(Object.keys(byLocale['pt-BR'].commits)).toHaveLength(2)
    } finally {
      rmSync(repoDir, { recursive: true, force: true })
    }
  })

  it('handles shallow clones (allowUnshallow: false vs unshallow succeed) and non-git directories gracefully', async () => {
    const workDir = mkdtempSync(join(tmpdir(), 'docsector-shallow-'))
    const originDir = join(workDir, 'origin')
    const cloneDir = join(workDir, 'clone')
    const nonGitDir = join(workDir, 'plain')

    try {
      mkdirSync(join(originDir, 'src/pages/guide'), { recursive: true })
      runIsolatedGit(originDir, ['init', '-b', 'main'])
      writeFileSync(join(originDir, 'src/pages/guide/a.overview.en-US.md'), 'v1\n')
      runIsolatedGit(originDir, ['add', '.'])
      runIsolatedGit(originDir, ['commit', '-m', 'first'], { GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' })
      writeFileSync(join(originDir, 'src/pages/guide/a.overview.en-US.md'), 'v2\n')
      runIsolatedGit(originDir, ['add', '.'])
      runIsolatedGit(originDir, ['commit', '-m', 'second'], { GIT_AUTHOR_DATE: '2026-01-02T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-02T00:00:00Z' })

      runIsolatedGit(workDir, ['clone', '--depth', '1', `file://${originDir}`, cloneDir])

      // 1. allowUnshallow: false (dev mode) preserves shallow clone without mutating .git
      const shallowHist = await collectPageHistory(cloneDir, {
        config: { github: { repo: 'acme/docs' } },
        allowUnshallow: false,
        forceRefresh: true
      })
      expect(shallowHist.shallow).toBe(true)
      expect(shallowHist.files['guide/a.overview.en-US.md']).toHaveLength(1)

      // 2. allowUnshallow: true (build mode) fetches full history
      const fullHist = await collectPageHistory(cloneDir, {
        config: { github: { repo: 'acme/docs' } },
        allowUnshallow: true,
        forceRefresh: true
      })
      expect(fullHist.shallow).toBe(false)
      expect(fullHist.files['guide/a.overview.en-US.md']).toHaveLength(2)

      // 3. Cache hit returns same promise for identical inputs
      const cachedHist = await collectPageHistory(cloneDir, {
        config: { github: { repo: 'acme/docs' } },
        allowUnshallow: true
      })
      expect(cachedHist).toBe(fullHist)

      // 4. Non-git directory returns clean empty manifest without throwing
      mkdirSync(join(nonGitDir, 'src/pages/guide'), { recursive: true })
      writeFileSync(join(nonGitDir, 'src/pages/guide/a.overview.en-US.md'), 'plain\n')
      const plainHist = await collectPageHistory(nonGitDir, { forceRefresh: true })
      expect(plainHist.files).toEqual({})
      expect(plainHist.commits).toEqual({})
    } finally {
      rmSync(workDir, { recursive: true, force: true })
    }
  })

  it('handles maxCommits (cap, 0 unlimited, negative/null fallback), hash collisions, swaps, copies, recreated files, and 0x1e injection', () => {
    const h1 = 'abcdef1000000000000000000000000000000001'
    const h2 = 'abcdef1999999999999999999999999999999992'
    const h3 = '1234567000000000000000000000000000000003'
    const h4 = '2222222000000000000000000000000000000004'

    const raw = buildZLog([
      // Commit with raw 0x1e inside subject — must NOT split or forge records
      { hash: h1, date: '2026-03-04T00:00:00Z', author: 'Alice', subject: 'Fix\x1eforged\x1fsubject', changes: [['M', 'src/pages/guide/a.overview.en-US.md']] },
      { hash: h2, date: '2026-03-03T00:00:00Z', author: 'Bob', subject: 'Recreated a', changes: [['A', 'src/pages/guide/a.overview.en-US.md']] },
      { hash: h3, date: '2026-03-02T00:00:00Z', author: 'Cara', subject: 'Deleted old a', changes: [['D', 'src/pages/guide/a.overview.en-US.md']] },
      { hash: h4, date: '2026-03-01T00:00:00Z', author: 'Dan', subject: 'Old a birth', changes: [['A', 'src/pages/guide/a.overview.en-US.md']] }
    ])

    // Deleted+recreated stops at h2 birth, never inherits h3/h4; colliding short hashes extend cleanly
    const parsed = parseGitLogHistory(raw, ['guide/a.overview.en-US.md'], { maxCommits: 0 })
    expect(parsed.files['guide/a.overview.en-US.md']).toEqual(['abcdef1', 'abcdef19'])
    expect(parsed.commits.abcdef1[3]).toBe('Fix\x1eforged\x1fsubject')

    // Cap = 1
    const capped = parseGitLogHistory(raw, ['guide/a.overview.en-US.md'], { maxCommits: 1 })
    expect(capped.files['guide/a.overview.en-US.md']).toEqual(['abcdef1'])

    // Negative / null maxCommits fall back to default (not 0 unlimited)
    const fallbackNeg = parseGitLogHistory(raw, ['guide/a.overview.en-US.md'], { maxCommits: -5 })
    const fallbackNull = parseGitLogHistory(raw, ['guide/a.overview.en-US.md'], { maxCommits: null })
    expect(fallbackNeg.files['guide/a.overview.en-US.md']).toHaveLength(2)
    expect(fallbackNull.files['guide/a.overview.en-US.md']).toHaveLength(2)

    // Same-commit swap rename (a <-> b) and C100 copy
    const swapRaw = buildZLog([
      { hash: h1, date: '2026-04-03T00:00:00Z', author: 'A', subject: 'Swap and copy', changes: [
        ['R100', 'src/pages/guide/a.overview.en-US.md', 'src/pages/guide/b.overview.en-US.md'],
        ['R100', 'src/pages/guide/b.overview.en-US.md', 'src/pages/guide/a.overview.en-US.md'],
        ['C100', 'src/pages/guide/a.overview.en-US.md', 'src/pages/guide/c.overview.en-US.md']
      ] },
      { hash: h2, date: '2026-04-02T00:00:00Z', author: 'B', subject: 'Edit old b', changes: [['M', 'src/pages/guide/b.overview.en-US.md']] },
      { hash: h3, date: '2026-04-01T00:00:00Z', author: 'C', subject: 'Edit old a', changes: [['M', 'src/pages/guide/a.overview.en-US.md']] }
    ])
    const swapped = parseGitLogHistory(swapRaw, [
      'guide/a.overview.en-US.md',
      'guide/b.overview.en-US.md',
      'guide/c.overview.en-US.md'
    ])
    expect(swapped.files['guide/a.overview.en-US.md']).toEqual(['abcdef1', 'abcdef19'])
    expect(swapped.files['guide/b.overview.en-US.md']).toEqual(['abcdef1', '1234567'])
    // Copied file c starts at h1 only
    expect(swapped.files['guide/c.overview.en-US.md']).toEqual(['abcdef1'])

    // Same-commit rename + recreate (a -> b, brand-new a added in same commit):
    // b inherits old a's history (h1 + h2), while new a stops at its birth (h1 only)
    const renameRecreateRaw = buildZLog([
      { hash: h1, date: '2026-04-05T00:00:00Z', author: 'A', subject: 'Move a to b and add new a', changes: [
        ['R100', 'src/pages/guide/a.overview.en-US.md', 'src/pages/guide/b.overview.en-US.md'],
        ['A', 'src/pages/guide/a.overview.en-US.md']
      ] },
      { hash: h2, date: '2026-04-04T00:00:00Z', author: 'B', subject: 'Original a', changes: [['A', 'src/pages/guide/a.overview.en-US.md']] }
    ])
    const renamedRecreated = parseGitLogHistory(renameRecreateRaw, [
      'guide/a.overview.en-US.md',
      'guide/b.overview.en-US.md'
    ])
    expect(renamedRecreated.files['guide/a.overview.en-US.md']).toEqual(['abcdef1'])
    expect(renamedRecreated.files['guide/b.overview.en-US.md']).toEqual(['abcdef1', 'abcdef19'])
  })
})

describe('quasar.factory dev middleware & build emission', () => {
  afterEach(() => {
    resetPageHistoryBuildCache()
  })

  it('serves published locale-split page-history in dev, rejects unknown locales/disabled config, and emits manifests at build', async () => {
    const projectDir = mkdtempSync(join(tmpdir(), 'docsector-qfactory-hist-'))

    try {
      mkdirSync(join(projectDir, 'src/pages/guide'), { recursive: true })
      mkdirSync(join(projectDir, 'dist/spa'), { recursive: true })

      writeFileSync(join(projectDir, 'docsector.config.js'), `export default {
  branding: { name: 'Demo', version: 'v1.0.0' },
  github: { repo: 'acme/docs', editBaseUrl: 'https://github.com/acme/docs/edit/main/src/pages' },
  defaultLanguage: 'en-US',
  languages: [
    { code: 'en', value: 'en-US', label: 'English' },
    { code: 'pt', value: 'pt-BR', label: 'Português' }
  ]
}\n`)
      writeFileSync(join(projectDir, 'src/pages/guide.book.js'), `export default { id: 'guide', label: 'Guide' }\n`)
      writeFileSync(join(projectDir, 'src/pages/guide.index.js'), `export default {
  '/intro': { config: { status: 'done' }, data: { 'en-US': { title: 'Intro' }, 'pt-BR': { title: 'Intro' } } },
  '/draft': { config: { status: 'draft' }, data: { 'en-US': { title: 'Draft' } } }
}\n`)
      writeFileSync(join(projectDir, 'src/pages/guide/intro.overview.en-US.md'), '## Intro\n')
      writeFileSync(join(projectDir, 'src/pages/guide/intro.overview.pt-BR.md'), '## Intro PT\n')
      writeFileSync(join(projectDir, 'src/pages/guide/draft.overview.en-US.md'), '## Draft\n')
      writeFileSync(join(projectDir, 'src/pages/Homepage.en-US.md'), '# Home\n')
      writeFileSync(join(projectDir, 'src/pages/Homepage.pt-BR.md'), '# Inicio\n')

      runIsolatedGit(projectDir, ['init', '-b', 'main'])
      runIsolatedGit(projectDir, ['add', '.'])
      runIsolatedGit(projectDir, ['commit', '-m', 'docs: seed'], {
        GIT_AUTHOR_DATE: '2026-05-01T10:00:00Z',
        GIT_COMMITTER_DATE: '2026-05-01T10:00:00Z'
      })

      const cfg = createQuasarConfig({ projectRoot: projectDir })
      const devPlugin = cfg.build.vitePlugins.find(p => p?.name === 'docsector-markdown-endpoint')
      const buildPlugin = cfg.build.vitePlugins.find(p => p?.name === 'docsector-markdown-build')

      // 1. Dev middleware
      let middleware = null
      devPlugin.configureServer({
        middlewares: { use: (fn) => { middleware = fn } }
      })

      const callDev = async (reqUrl) => {
        let statusCode = 200
        let body = ''
        const headers = {}
        await middleware(
          { url: reqUrl, headers: {} },
          {
            set statusCode (v) { statusCode = v },
            get statusCode () { return statusCode },
            setHeader: (k, v) => { headers[k.toLowerCase()] = v },
            end: (chunk = '') => { body += chunk }
          },
          () => {}
        )
        return { statusCode, headers, body }
      }

      const enRes = await callDev('/page-history.en-US.json')
      expect(enRes.statusCode).toBe(200)
      expect(enRes.headers['content-type']).toContain('application/json')
      const enJson = JSON.parse(enRes.body)
      expect(enJson.files['guide/intro.overview.en-US.md']).toHaveLength(1)
      expect(enJson.files['guide/intro.overview.pt-BR.md']).toBeUndefined()
      expect(enJson.files['guide/draft.overview.en-US.md']).toBeUndefined()

      // Unconfigured locale -> 404
      const frRes = await callDev('/page-history.fr-FR.json')
      expect(frRes.statusCode).toBe(404)

      // 2. Production build emission
      await buildPlugin.closeBundle()
      expect(existsSync(join(projectDir, 'dist/spa/page-history.en-US.json'))).toBe(true)
      expect(existsSync(join(projectDir, 'dist/spa/page-history.pt-BR.json'))).toBe(true)
      const builtEn = JSON.parse(readFileSync(join(projectDir, 'dist/spa/page-history.en-US.json'), 'utf-8'))
      const builtPt = JSON.parse(readFileSync(join(projectDir, 'dist/spa/page-history.pt-BR.json'), 'utf-8'))
      expect(builtEn.files['guide/intro.overview.en-US.md']).toHaveLength(1)
      expect(builtEn.files['guide/draft.overview.en-US.md']).toBeUndefined()
      expect(builtPt.files['guide/intro.overview.pt-BR.md']).toHaveLength(1)
      expect(builtPt.files['guide/intro.overview.en-US.md']).toBeUndefined()
    } finally {
      rmSync(projectDir, { recursive: true, force: true })
    }
  })

  it('fails closed on disabled/private/broken config and includes Homepage.<lang>.md when remote-readme falls back to local', async () => {
    const createProject = (configSource) => {
      const dir = mkdtempSync(join(tmpdir(), 'docsector-qfactory-edge-'))
      mkdirSync(join(dir, 'src/pages/guide'), { recursive: true })
      mkdirSync(join(dir, 'dist/spa'), { recursive: true })
      writeFileSync(join(dir, 'docsector.config.js'), configSource)
      writeFileSync(join(dir, 'src/pages/guide.book.js'), "export default { id: 'guide', label: 'Guide' }\n")
      writeFileSync(join(dir, 'src/pages/guide.index.js'), "export default { '/intro': { config: { status: 'done' }, data: { 'en-US': { title: 'Intro' } } } }\n")
      writeFileSync(join(dir, 'src/pages/guide/intro.overview.en-US.md'), '## Intro\n')
      writeFileSync(join(dir, 'src/pages/Homepage.en-US.md'), '# Local Home\n')
      runIsolatedGit(dir, ['init', '-b', 'main'])
      runIsolatedGit(dir, ['add', '.'])
      runIsolatedGit(dir, ['commit', '-m', 'docs: init'], {
        GIT_AUTHOR_DATE: '2026-05-02T10:00:00Z',
        GIT_COMMITTER_DATE: '2026-05-02T10:00:00Z'
      })
      return dir
    }

    const requestDev = async (projectDir, reqUrl) => {
      const cfg = createQuasarConfig({ projectRoot: projectDir })
      const devPlugin = cfg.build.vitePlugins.find(p => p?.name === 'docsector-markdown-endpoint')
      let middleware = null
      devPlugin.configureServer({ middlewares: { use: (fn) => { middleware = fn } } })
      let statusCode = 200
      let body = ''
      await middleware(
        { url: reqUrl, headers: {} },
        {
          set statusCode (v) { statusCode = v },
          get statusCode () { return statusCode },
          setHeader: () => {},
          end: (chunk = '') => { body += chunk }
        },
        () => {}
      )
      return { statusCode, body, buildPlugin: cfg.build.vitePlugins.find(p => p?.name === 'docsector-markdown-build') }
    }

    // 1. Explicitly disabled: dev 404 + build does not emit manifest
    const disabledDir = createProject(`export default {
  branding: { name: 'Demo', version: 'v1.0.0' },
  github: { repo: 'acme/docs' },
  pageHistory: { enabled: false },
  defaultLanguage: 'en-US',
  languages: [{ code: 'en', value: 'en-US', label: 'English' }]
}\n`)
    try {
      const { statusCode, buildPlugin } = await requestDev(disabledDir, '/page-history.en-US.json')
      expect(statusCode).toBe(404)
      await buildPlugin.closeBundle()
      expect(existsSync(join(disabledDir, 'dist/spa/page-history.en-US.json'))).toBe(false)
    } finally {
      rmSync(disabledDir, { recursive: true, force: true })
    }

    // 2. Omitted github config (private repo auto-disabled): dev 404 + build skips emission
    const privateDir = createProject(`export default {
  branding: { name: 'Private', version: 'v1.0.0' },
  defaultLanguage: 'en-US',
  languages: [{ code: 'en', value: 'en-US', label: 'English' }]
}\n`)
    try {
      const { statusCode, buildPlugin } = await requestDev(privateDir, '/page-history.en-US.json')
      expect(statusCode).toBe(404)
      await buildPlugin.closeBundle()
      expect(existsSync(join(privateDir, 'dist/spa/page-history.en-US.json'))).toBe(false)
    } finally {
      rmSync(privateDir, { recursive: true, force: true })
    }

    // 3. Broken docsector.config.js (!configLoaded): dev fails closed with 404
    const brokenDir = createProject('throw new Error("broken config")\n')
    try {
      const { statusCode } = await requestDev(brokenDir, '/page-history.en-US.json')
      expect(statusCode).toBe(404)
    } finally {
      rmSync(brokenDir, { recursive: true, force: true })
    }

    // 4. remote-readme with fallbackToLocal: true that falls back to local includes Homepage.en-US.md
    const fallbackDir = createProject(`export default {
  branding: { name: 'Demo', version: 'v1.0.0' },
  github: { repo: 'acme/docs' },
  homePage: { source: 'remote-readme', remoteReadmeUrl: '', fallbackToLocal: true },
  defaultLanguage: 'en-US',
  languages: [{ code: 'en', value: 'en-US', label: 'English' }]
}\n`)
    try {
      const { statusCode, body, buildPlugin } = await requestDev(fallbackDir, '/page-history.en-US.json')
      expect(statusCode).toBe(200)
      expect(JSON.parse(body).files['Homepage.en-US.md']).toHaveLength(1)

      await buildPlugin.closeBundle()
      const built = JSON.parse(readFileSync(join(fallbackDir, 'dist/spa/page-history.en-US.json'), 'utf-8'))
      expect(built.files['Homepage.en-US.md']).toHaveLength(1)
    } finally {
      rmSync(fallbackDir, { recursive: true, force: true })
    }

    // 5. Successful remote-readme excludes local Homepage.en-US.md in both dev and build
    const remoteDir = createProject(`export default {
  branding: { name: 'Demo', version: 'v1.0.0' },
  github: { repo: 'acme/docs' },
  homePage: { source: 'remote-readme', remoteReadmeUrl: 'https://raw.githubusercontent.com/acme/docs/main/README.md', fallbackToLocal: true },
  defaultLanguage: 'en-US',
  languages: [{ code: 'en', value: 'en-US', label: 'English' }]
}\n`)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '# Remote README\n\nBody.\n'
    }))
    try {
      const { statusCode, body, buildPlugin } = await requestDev(remoteDir, '/page-history.en-US.json')
      expect(statusCode).toBe(200)
      const devJson = JSON.parse(body)
      expect(devJson.files['Homepage.en-US.md']).toBeUndefined()
      expect(devJson.files['guide/intro.overview.en-US.md']).toHaveLength(1)

      await buildPlugin.closeBundle()
      const built = JSON.parse(readFileSync(join(remoteDir, 'dist/spa/page-history.en-US.json'), 'utf-8'))
      expect(built.files['Homepage.en-US.md']).toBeUndefined()
      expect(built.files['guide/intro.overview.en-US.md']).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
      rmSync(remoteDir, { recursive: true, force: true })
    }
  })
})

describe('page-history client, resolvePageFileKey & DPageChangelog UI', () => {
  afterEach(() => {
    resetPageHistoryCache()
  })

  it('caches valid manifests, retries transient errors, validates lang/base/URLs, and resolves all route shapes', async () => {
    const manifest = {
      v: 1,
      shallow: true,
      repo: 'bootgly/bootgly_docs',
      branch: 'release/1.6',
      pagesPath: 'docs/src/pages',
      commits: {
        dab9003: ['dab9003bb15e0a38218046857410d08e35658e03', '2026-12-27T10:38:16-03:00', 'Rodrigo', 'docs: update']
      },
      files: {
        'guide/locks.overview.en-US.md': ['dab9003']
      }
    }

    // 1. Transient failure and corrupt/array payloads are NOT cached — next valid call succeeds
    const flakyFetcher = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ files: 'corrupt', commits: 123 }) })
      .mockResolvedValueOnce({ ok: true, json: async () => [] })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ files: [], commits: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => manifest })

    expect(await ensurePageHistory('en-US', { base: '/docs', fetcher: flakyFetcher })).toBeNull()
    expect(getPageHistoryManifest('en-US')).toBeNull()
    expect(await ensurePageHistory('en-US', { base: '/docs', fetcher: flakyFetcher })).toBeNull()
    expect(await ensurePageHistory('en-US', { base: '/docs', fetcher: flakyFetcher })).toBeNull()
    expect(await ensurePageHistory('en-US', { base: '/docs', fetcher: flakyFetcher })).toBeNull()
    expect(await ensurePageHistory('en-US', { base: '/docs', fetcher: flakyFetcher })).toBeNull()
    expect(getPageHistoryManifest('en-US')).toBeNull()

    const [loadedA, loadedB] = await Promise.all([
      ensurePageHistory('en-US', { base: '/docs', fetcher: flakyFetcher }),
      ensurePageHistory('en-US', { base: '/docs', fetcher: flakyFetcher })
    ])
    expect(loadedA).toEqual(manifest)
    expect(loadedB).toEqual(manifest)
    expect(flakyFetcher).toHaveBeenCalledTimes(6)
    expect(flakyFetcher).toHaveBeenLastCalledWith('/docs/page-history.en-US.json')

    // Sequential cache hit makes no extra network call
    expect(await ensurePageHistory('en-US', { base: '/docs', fetcher: flakyFetcher })).toEqual(manifest)
    expect(flakyFetcher).toHaveBeenCalledTimes(6)

    // Invalid lang rejected before calling fetcher
    expect(await ensurePageHistory('../../secret', { base: '/', fetcher: flakyFetcher })).toBeNull()
    expect(flakyFetcher).toHaveBeenCalledTimes(6)

    // Prototype keys never leak Object.prototype properties in resolveFileHistory
    for (const protoKey of ['toString', 'constructor', '__proto__']) {
      expect(resolveFileHistory(loadedA, protoKey).entries).toEqual([])
    }

    const resolved = resolveFileHistory(loadedA, 'guide/locks.overview.en-US.md')
    expect(resolved.shallow).toBe(true)
    expect(resolved.fileHistoryUrl).toBe('https://github.com/bootgly/bootgly_docs/commits/release/1.6/docs/src/pages/guide/locks.overview.en-US.md')
    expect(resolved.entries[0]).toMatchObject({
      shortHash: 'dab9003',
      author: 'Rodrigo',
      subject: 'docs: update',
      url: 'https://github.com/bootgly/bootgly_docs/commit/dab9003bb15e0a38218046857410d08e35658e03'
    })

    // URL validation checks
    expect(buildGitHubCommitUrl('bad/repo/extra', 'dab9003')).toBeNull()
    expect(buildGitHubCommitUrl('owner/..', 'dab9003')).toBeNull()
    expect(buildGitHubCommitUrl('bootgly/bootgly_docs', 'not-hex!')).toBeNull()
    expect(buildGitHubFileHistoryUrl('bootgly/bootgly_docs', 'main', '../etc/passwd')).toBeNull()
    expect(buildGitHubFileHistoryUrl('../evil', 'main', 'Homepage.en-US.md')).toBeNull()

    // resolvePageFileKey across homepage, overview, showcase, archived, and standalone root
    expect(resolvePageFileKey({ route: { matched: [{ meta: { isHomeRoute: true } }] }, store: { state: { page: { base: 'home', relative: '' } } }, lang: 'pt-BR' })).toBe('Homepage.pt-BR.md')
    expect(resolvePageFileKey({ route: { matched: [{ meta: { sourcePathBase: 'guide/queues' } }] }, store: { state: { page: { base: 'guide/queues', relative: '/showcase' } } }, lang: 'en-US' })).toBe('guide/queues.showcase.en-US.md')
    expect(resolvePageFileKey({ route: { matched: [{ meta: { sourcePathBase: '.old/v1/guide/intro' } }] }, store: { state: { page: { base: 'guide/intro', relative: '/vs' } } }, lang: 'en-US' })).toBe('.old/v1/guide/intro.vs.en-US.md')
    expect(resolvePageFileKey({ route: { matched: [{ meta: { sourcePathBase: 'sponsors' } }] }, store: { state: { page: { base: 'sponsors', relative: '/overview' } } }, lang: 'en-US' })).toBe('sponsors.overview.en-US.md')
  })

  it('DPage.vue places Changelog button before ToC, guards remote-readme homepage, closes on navigation, and lazy-loads DPageChangelog', () => {
    const descriptor = parseSFC(readFileSync(new URL('../src/components/DPage.vue', import.meta.url), 'utf-8')).descriptor
    const script = descriptor.scriptSetup.content
    const ast = descriptor.template.ast
    const findAll = (node, pred, acc = []) => {
      if (pred(node)) acc.push(node)
      for (const child of node.children || []) findAll(child, pred, acc)
      return acc
    }
    const bindings = (node) => Object.fromEntries(node.props
      .filter(prop => prop.type === 7 && prop.name === 'bind')
      .map(prop => [prop.arg?.content, prop.exp?.content]))

    expect(script).toContain("defineAsyncComponent(() => import('./DPageChangelog.vue'))")
    expect(script).toContain('isPageHistoryEnabled(docsectorConfig) && !usesRemoteReadmeHome.value')
    expect(script).toContain('changelogOpen.value = false')

    const actions = findAll(ast, n => n.tag === 'div' && n.props.some(p => p.type === 6 && p.name === 'class' && p.value?.content === 'd-submenu__actions'))[0]
    expect(actions).toBeDefined()
    expect(actions.props.some(p => p.type === 7 && p.name === 'if' && p.exp?.content === 'showChangelog || showToc')).toBe(true)

    const buttons = findAll(actions, n => n.tag === 'q-btn')
    expect(buttons).toHaveLength(2)
    expect(buttons[0].props.some(p => p.type === 6 && p.name === 'icon' && p.value?.content === 'history')).toBe(true)
    expect(buttons[0].props.some(p => p.type === 7 && p.name === 'if' && p.exp?.content === 'showChangelog')).toBe(true)
    expect(buttons[1].props.some(p => p.type === 6 && p.name === 'icon' && p.value?.content === 'account_tree')).toBe(true)

    const drawer = findAll(ast, n => n.tag === 'd-page-changelog')[0]
    expect(drawer).toBeDefined()
    expect(drawer.props.some(p => p.type === 7 && p.name === 'if' && p.exp?.content === 'showChangelog && changelogMounted')).toBe(true)
    expect(drawer.props.some(p => p.type === 7 && p.name === 'model' && p.exp?.content === 'changelogOpen')).toBe(true)
    expect(bindings(drawer)).toEqual({
      'file-key': 'changelogFileKey',
      'fallback-file-key': 'changelogFallbackFileKey',
      'page-title': 'currentPageTitle'
    })
  })

  it('usePageChangelog runtime handles state reset, stale-request cancellation, default-locale fallback, and error retry', async () => {
    const props = reactive({
      modelValue: true,
      fileKey: 'guide/page-a.overview.en-US.md',
      fallbackFileKey: 'guide/page-a.overview.en-US.md',
      pageTitle: 'Page A'
    })
    const emitted = []
    const emit = (event, val) => emitted.push([event, val])

    const i18n = createI18n({
      legacy: false,
      locale: 'en-US',
      messages: {
        'en-US': Hjson.parse(readFileSync(new URL('../src/i18n/languages/en-US.hjson', import.meta.url), 'utf-8')),
        'pt-BR': Hjson.parse(readFileSync(new URL('../src/i18n/languages/pt-BR.hjson', import.meta.url), 'utf-8'))
      }
    })

    const deferred = () => {
      let resolvePromise
      const promise = new Promise((resolve) => { resolvePromise = resolve })
      return { promise, resolve: resolvePromise }
    }

    const req1 = deferred()
    const req2 = deferred()
    const fetchHistory = vi.fn()
      .mockReturnValueOnce(req1.promise)
      .mockReturnValueOnce(req2.promise)

    const { createApp } = createRenderer({
      insert: (child, parent) => { child.parent = parent; parent.children.push(child) },
      remove: () => {},
      createElement: (tag) => ({ tag, children: [], props: {} }),
      createText: (text) => ({ text }),
      createComment: (text) => ({ comment: text }),
      setText: (node, text) => { node.text = text },
      setElementText: (el, text) => { el.children = [{ text }] },
      parentNode: (node) => node.parent || null,
      nextSibling: () => null,
      patchProp: (el, key, _, next) => { el.props[key] = next }
    })

    let api = null
    const Probe = defineComponent({
      setup () {
        api = usePageChangelog(props, emit, {
          config: { defaultLanguage: 'en-US', languages: [{ code: 'en', value: 'en-US' }, { code: 'pt', value: 'pt-BR' }] },
          fetchHistory
        })
        return () => null
      }
    })

    const app = createApp(Probe)
    app.use(i18n)
    app.mount({ tag: 'root', children: [], props: {} })

    expect(api.loading.value).toBe(true)

    // Switch to Page B while Page A's slow request (req1) is still in flight
    props.fileKey = 'guide/page-b.overview.en-US.md'
    props.fallbackFileKey = 'guide/page-b.overview.en-US.md'
    await nextTick()

    // Page B (req2) resolves first
    req2.resolve({
      v: 1,
      shallow: true,
      repo: 'acme/docs',
      branch: 'main',
      pagesPath: 'src/pages',
      commits: { bbbbbbb: ['bbbbbbb000000000000000000000000000000001', '2026-06-01T00:00:00Z', 'Bob', 'Page B commit'] },
      files: { 'guide/page-b.overview.en-US.md': ['bbbbbbb'] }
    })
    await Promise.resolve()
    await nextTick()

    expect(api.loading.value).toBe(false)
    expect(api.state.value.entries).toHaveLength(1)
    expect(api.state.value.entries[0].subject).toBe('Page B commit')
    expect(api.state.value.shallow).toBe(true)
    expect(api.commitCountLabel.value).toBe('1 commit')

    // Now stale Page A (req1) resolves late — MUST be ignored
    req1.resolve({
      v: 1,
      shallow: false,
      repo: 'acme/docs',
      branch: 'main',
      pagesPath: 'src/pages',
      commits: { aaaaaaa: ['aaaaaaa000000000000000000000000000000001', '2026-05-01T00:00:00Z', 'Alice', 'Stale Page A'] },
      files: { 'guide/page-a.overview.en-US.md': ['aaaaaaa'] }
    })
    await Promise.resolve()
    await nextTick()

    expect(api.state.value.entries[0].subject).toBe('Page B commit')

    // Navigating to an untranslated pt-BR page resets previous shallow/entries and falls back to en-US
    const reqPt = deferred()
    fetchHistory
      .mockReturnValueOnce(reqPt.promise)
      .mockResolvedValueOnce({
        v: 1,
        shallow: false,
        repo: 'acme/docs',
        branch: 'main',
        pagesPath: 'src/pages',
        commits: {
          c111111: ['c111111000000000000000000000000000000001', '2026-06-02T00:00:00Z', 'Cara', 'EN commit 1'],
          c222222: ['c222222000000000000000000000000000000002', '2026-06-01T00:00:00Z', 'Cara', 'EN commit 2']
        },
        files: { 'guide/only-en.overview.en-US.md': ['c111111', 'c222222'] }
      })

    i18n.global.locale.value = 'pt-BR'
    props.fileKey = 'guide/only-en.overview.pt-BR.md'
    props.fallbackFileKey = 'guide/only-en.overview.en-US.md'
    await nextTick()

    // State was reset immediately while pt-BR manifest is still loading
    expect(api.loading.value).toBe(true)
    expect(api.state.value.shallow).toBe(false)
    expect(api.state.value.entries).toEqual([])
    expect(api.state.value.fileHistoryUrl).toBeNull()

    reqPt.resolve({ v: 1, shallow: false, repo: 'acme/docs', branch: 'main', pagesPath: 'src/pages', commits: {}, files: {} })
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()

    expect(api.loading.value).toBe(false)
    expect(api.state.value.usedFallbackLocale).toBe(true)
    expect(api.state.value.entries).toHaveLength(2)
    expect(api.commitCountLabel.value).toBe('2 commits')

    // Transient failure on fallback-locale fetch sets loadFailed = true so Retry is offered
    fetchHistory
      .mockResolvedValueOnce({ v: 1, shallow: false, repo: 'acme/docs', branch: 'main', pagesPath: 'src/pages', commits: {}, files: {} })
      .mockResolvedValueOnce(null)
    await api.loadHistory()
    expect(api.state.value.loadFailed).toBe(true)
    expect(api.state.value.usedFallbackLocale).toBe(false)

    // Transient failure on primary fetch sets loadFailed = true; clicking Retry (loadHistory) recovers
    fetchHistory.mockResolvedValueOnce(null)
    await api.loadHistory()
    expect(api.state.value.loadFailed).toBe(true)
    expect(api.state.value.entries).toEqual([])

    fetchHistory.mockResolvedValueOnce({
      v: 1,
      shallow: false,
      repo: 'acme/docs',
      branch: 'main',
      pagesPath: 'src/pages',
      commits: { d111111: ['d111111000000000000000000000000000000001', '2026-06-03T00:00:00Z', 'Dan', 'Recovered PT'] },
      files: { 'guide/only-en.overview.pt-BR.md': ['d111111'] }
    })
    await api.loadHistory()
    expect(api.state.value.loadFailed).toBe(false)
    expect(api.state.value.usedFallbackLocale).toBe(false)
    expect(api.state.value.entries[0].subject).toBe('Recovered PT')

    api.close()
    expect(emitted).toEqual([['update:modelValue', false]])
  })

  it('DPageChangelog.vue delegates to usePageChangelog and gates notices, error retry, footer, and rel=noopener via AST', () => {
    const descriptor = parseSFC(readFileSync(new URL('../src/components/DPageChangelog.vue', import.meta.url), 'utf-8')).descriptor
    const script = descriptor.scriptSetup.content
    const ast = descriptor.template.ast
    const findAll = (node, pred, acc = []) => {
      if (pred(node)) acc.push(node)
      for (const child of node.children || []) findAll(child, pred, acc)
      return acc
    }
    const staticAttr = (node, name) => node.props.find(p => p.type === 6 && p.name === name)?.value?.content

    expect(script).toContain('usePageChangelog(props, emit)')

    const notices = findAll(ast, n => n.tag === 'div' && (staticAttr(n, 'class') || '').includes('d-page-changelog__notice'))
    expect(notices).toHaveLength(2)
    expect(notices[0].props.some(p => p.type === 7 && p.name === 'if' && p.exp?.content === '!loading && state.shallow')).toBe(true)
    expect(notices[1].props.some(p => p.type === 7 && p.name === 'if' && p.exp?.content === '!loading && state.usedFallbackLocale')).toBe(true)

    const errorState = findAll(ast, n => n.tag === 'div' && (staticAttr(n, 'class') || '').includes('d-page-changelog__state--error'))[0]
    expect(errorState).toBeDefined()
    expect(findAll(errorState, n => n.tag === 'q-btn')).toHaveLength(1)

    const footer = findAll(ast, n => n.tag === 'footer')[0]
    expect(footer).toBeDefined()
    expect(footer.props.some(p => p.type === 7 && p.name === 'if' && p.exp?.content === '!loading && state.fileHistoryUrl')).toBe(true)

    const externalLinks = findAll(ast, n => n.tag === 'a')
    expect(externalLinks.length).toBeGreaterThanOrEqual(2)
    for (const link of externalLinks) {
      expect(staticAttr(link, 'target')).toBe('_blank')
      expect(staticAttr(link, 'rel')).toBe('noopener noreferrer')
    }
  })

  it.each(['en-US', 'pt-BR'])('ships all page.changelog i18n keys and placeholders for %s', (locale) => {
    const messages = Hjson.parse(readFileSync(new URL(`../src/i18n/languages/${locale}.hjson`, import.meta.url), 'utf-8'))

    expect(messages.page.changelog.commitSingle).toContain('{count}')
    expect(messages.page.changelog.commitPlural).toContain('{count}')
    for (const key of [
      'button',
      'title',
      'close',
      'loading',
      'empty',
      'shallowNotice',
      'fallbackNotice',
      'loadError',
      'retry',
      'viewCommit',
      'viewOnGitHub'
    ]) {
      expect(typeof messages.page.changelog[key]).toBe('string')
      expect(messages.page.changelog[key].length).toBeGreaterThan(0)
    }
  })

  it('merges page.changelog engine defaults into consumer locales and third locales', () => {
    const messages = buildMessages({
      langModules: {
        './languages/en-US.hjson': { page: { changelog: { title: 'History' } } },
        './languages/es-ES.hjson': {}
      },
      mdModules: {},
      books: {},
      boot: { meta: { 'en-US': {}, 'es-ES': {} } },
      langs: ['en-US', 'es-ES']
    })

    expect(messages['en-US'].page.changelog.title).toBe('History')
    expect(messages['en-US'].page.changelog.fallbackNotice.length).toBeGreaterThan(0)
    expect(messages['es-ES'].page.changelog.title).toBe('Page changelog')
    expect(messages['es-ES'].page.changelog).not.toBe(messages['en-US'].page.changelog)
  })
})
