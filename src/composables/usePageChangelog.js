import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import docsectorConfig from 'docsector.config.js'

import { normalizeLocaleRouting } from '../i18n/routing'
import { ensurePageHistory, resolveFileHistory } from '../page-history/client.js'

export const createEmptyChangelogState = () => ({
  entries: [],
  shallow: false,
  repo: null,
  branch: null,
  pagesPath: 'src/pages',
  fileHistoryUrl: null,
  usedFallbackLocale: false,
  loadFailed: false
})

/**
 * Reactive controller for `DPageChangelog`: lazy-fetches the per-locale git
 * history manifest on open, guards against out-of-order responses, resets state
 * on page change, falls back to the default locale when a translation has no
 * dedicated commits yet, and supports retry after transient load failures.
 */
export function usePageChangelog (props, emit, {
  config = docsectorConfig,
  fetchHistory = ensurePageHistory
} = {}) {
  const { t, locale } = useI18n()
  const localeRouting = normalizeLocaleRouting(config)

  const loading = ref(false)
  const state = ref(createEmptyChangelogState())

  let requestId = 0

  const open = computed({
    get: () => props.modelValue,
    set: (value) => emit('update:modelValue', Boolean(value))
  })

  const close = () => {
    open.value = false
  }

  const formatDate = (isoDate = '') => {
    const date = new Date(isoDate)
    if (Number.isNaN(date.getTime())) {
      return isoDate
    }

    return new Intl.DateTimeFormat(locale.value, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(date)
  }

  const formatFullDate = (isoDate = '') => {
    const date = new Date(isoDate)
    if (Number.isNaN(date.getTime())) {
      return isoDate
    }

    return new Intl.DateTimeFormat(locale.value, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date)
  }

  const loadHistory = async () => {
    const currentRequest = ++requestId
    const activeLocale = locale.value || localeRouting.defaultLocale
    const key = props.fileKey

    // ? Reset before fetching so navigating from Page A to Page B never shows
    //   Page A's shallow notice or GitHub footer link while Page B is loading
    state.value = createEmptyChangelogState()

    if (!key) {
      loading.value = false
      return
    }

    loading.value = true

    try {
      const manifest = await fetchHistory(activeLocale)
      if (currentRequest !== requestId) return

      if (manifest === null) {
        state.value = { ...createEmptyChangelogState(), loadFailed: true }
        return
      }

      let resolved = resolveFileHistory(manifest, key)
      let usedFallbackLocale = false

      // ? If a translated locale page hasn't been committed separately yet, fall
      //   back to the default locale's history so readers still see its timeline
      if (
        resolved.entries.length === 0 &&
        activeLocale !== localeRouting.defaultLocale &&
        props.fallbackFileKey &&
        props.fallbackFileKey !== key
      ) {
        const fallbackManifest = await fetchHistory(localeRouting.defaultLocale)
        if (currentRequest !== requestId) return

        if (fallbackManifest === null) {
          state.value = { ...createEmptyChangelogState(), loadFailed: true }
          return
        }

        const fallbackResolved = resolveFileHistory(fallbackManifest, props.fallbackFileKey)
        if (fallbackResolved.entries.length > 0) {
          resolved = fallbackResolved
          usedFallbackLocale = true
        }
      }

      state.value = {
        ...resolved,
        usedFallbackLocale,
        loadFailed: false
      }
    } finally {
      if (currentRequest === requestId) {
        loading.value = false
      }
    }
  }

  watch(
    () => [props.modelValue, props.fileKey, props.fallbackFileKey, locale.value],
    ([isOpen]) => {
      if (isOpen) {
        loadHistory()
      }
    },
    { immediate: true }
  )

  const commitCountLabel = computed(() => {
    const count = state.value.entries.length
    return count === 1
      ? t('page.changelog.commitSingle', { count })
      : t('page.changelog.commitPlural', { count })
  })

  return {
    t,
    open,
    loading,
    state,
    close,
    loadHistory,
    formatDate,
    formatFullDate,
    commitCountLabel
  }
}
