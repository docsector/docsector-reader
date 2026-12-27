import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import docsectorConfig from 'docsector.config.js'

import { localizeDocHref, normalizeLocaleRouting } from '../i18n/routing'
import { buildReleasePagesModel } from '../components/release-pages-model.js'

/**
 * Reactive controller for `DBlockReleasePages`: derives the release summary
 * model, localized copy/badges, and SSR-deterministic book group expansion.
 */
export function useReleasePages (props, {
  pageEntries = [],
  allBooks = [],
  versions = [],
  config = docsectorConfig
} = {}) {
  const { t, locale } = useI18n()
  const localeRouting = normalizeLocaleRouting(config)

  const model = computed(() => buildReleasePagesModel({
    pageEntries,
    allBooks,
    versions,
    version: props.version,
    books: props.books,
    locale: locale.value,
    defaultLocale: localeRouting.defaultLocale
  }))

  const hasPages = computed(() => model.value.totalCount > 0)

  const headingText = computed(() => {
    if (props.title) return props.title
    const key = model.value.isUpcoming
      ? 'releasePages.titleUpcoming'
      : 'releasePages.titleReleased'
    return t(key, { version: model.value.version })
  })

  const subtitleText = computed(() => {
    if (props.subtitle) return props.subtitle
    const single = model.value.totalCount === 1
    const key = model.value.isUpcoming
      ? (single ? 'releasePages.subtitleUpcomingSingle' : 'releasePages.subtitleUpcoming')
      : (single ? 'releasePages.subtitleReleasedSingle' : 'releasePages.subtitleReleased')
    return t(key, { count: model.value.totalCount, version: model.value.version })
  })

  const versionBadge = computed(() => {
    if (model.value.isUpcoming) {
      return {
        label: t('menu.version.status.development'),
        color: 'info',
        textColor: 'white'
      }
    }
    return {
      label: t('menu.version.status.released'),
      color: 'positive',
      textColor: 'white'
    }
  })

  const newSummaryBadge = computed(() => {
    const kind = model.value.newChipKind
    return {
      color: kind === 'soon' ? 'warning' : 'positive',
      textColor: kind === 'soon' ? 'dark' : 'white',
      label: `${model.value.newCount} ${t(`menu.status.${kind}._`)}`
    }
  })

  const updatedSummaryBadge = computed(() => {
    const kind = model.value.updatedChipKind
    return {
      color: kind === 'updating' ? 'deep-purple' : 'info',
      textColor: kind === 'updating' ? 'white' : 'dark',
      label: `${model.value.updatedCount} ${t(`menu.status.${kind}._`)}`
    }
  })

  const defaultGroupOpen = computed(() => {
    if (props.expanded !== null) {
      return props.expanded
    }
    return model.value.updatedCount <= 12
  })

  const openGroups = ref({})

  const syncDefaultOpenGroups = () => {
    const next = {}
    for (const group of model.value.bookGroups) {
      next[group.id] = defaultGroupOpen.value
    }
    openGroups.value = next
  }

  watch(
    () => [model.value.version, defaultGroupOpen.value, model.value.bookGroups.map(g => g.id).join(',')],
    syncDefaultOpenGroups,
    { immediate: true }
  )

  const allGroupsExpanded = computed(() => {
    const groups = model.value.bookGroups
    return groups.length > 0 && groups.every(group => openGroups.value[group.id] === true)
  })

  const toggleAllGroups = () => {
    const target = !allGroupsExpanded.value
    const next = {}
    for (const group of model.value.bookGroups) {
      next[group.id] = target
    }
    openGroups.value = next
  }

  const toggleGroup = (groupId) => {
    openGroups.value = {
      ...openGroups.value,
      [groupId]: !openGroups.value[groupId]
    }
  }

  const localizedTo = (path) => localizeDocHref(path, locale.value, localeRouting)

  const chipLabel = (chip) => t(chip.label)
  const chipTooltip = (chip) => t(chip.tooltip, { version: chip.version })

  return {
    t,
    model,
    hasPages,
    headingText,
    subtitleText,
    versionBadge,
    newSummaryBadge,
    updatedSummaryBadge,
    defaultGroupOpen,
    openGroups,
    allGroupsExpanded,
    toggleAllGroups,
    toggleGroup,
    localizedTo,
    chipLabel,
    chipTooltip
  }
}
