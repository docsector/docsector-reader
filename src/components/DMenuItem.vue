<script setup>
// defineProps is a compiler macro in <script setup>, no import needed
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

import { buildI18nPath, namespacedLabelI18nPath, routeTitleI18nPath } from '../i18n/path'
import * as MenuLink from './menu-link.js'
import { menuSeparatorClass, normalizeMenuSeparators } from './menu-separators'
import { describe as describePageStatus, latest as latestReleased } from './page-version-status.js'
import { versions } from 'virtual:docsector-books'

const $route = useRoute()
const $router = useRouter()
const { t } = useI18n()

const props = defineProps({
  items: {
    type: Number,
    required: true
  },
  subitem: {
    type: Object,
    required: true
  },
  subindex: {
    type: Number,
    required: true
  },
  subpage: {
    type: String,
    required: true
  },
  founds: {
    type: [Boolean, Array, Object],
    required: true
  }
})

// Lines around the item — `separators.lineTop`/`lineBottom` (legacy `separator` = lineBottom)
const separators = computed(() => normalizeMenuSeparators(props.subitem?.meta?.menu))

// ? A shortcut (config.link.to) into another book gets an arrow: clicking it
//   leaves the current book's tree
const crossBook = computed(() => MenuLink.cross(props.subitem?.meta, $router))

const getMenuItemLabel = (item) => {
  if (!item) {
    return ''
  }

  if (Array.isArray(item.meta?.i18nSegments) && item.meta.i18nSegments.length > 0) {
    return t(buildI18nPath('_', ...item.meta.i18nSegments, '_'))
  }

  const routePath = item.meta?.canonicalPath || item.path
  if (!routePath) {
    return ''
  }

  return t(routeTitleI18nPath(routePath))
}

const getMenuItemSubheader = (meta = {}) => {
  const subheader = meta.menu?.subheader
  if (!subheader) {
    return ''
  }

  const book = meta.book ?? meta.type ?? 'manual'
  const path = namespacedLabelI18nPath(book, subheader)

  return t(path)
}

// ? Latest released docs version: the chips compare each page against it
const released = latestReleased(versions)

// @ The chip the page earns from its release facts (or its manual draft/empty status)
const pageStatus = computed(() => {
  const chip = describePageStatus(props.subitem?.meta, released)

  return chip === null
    ? null
    : { ...chip, label: t(chip.label), tooltip: t(chip.tooltip, { version: chip.version }) }
})

const normalizePath = (path) => {
  if (!path) {
    return '/'
  }

  const normalized = String(path).replace(/\/+$/, '')
  return normalized === '' ? '/' : normalized
}

const isMenuItemActive = (path) => {
  return normalizePath(path) === normalizePath($route.path)
}

const getMenuItemTargetPath = (path) => {
  return `${path}/overview/`
}

const getMenuItemTo = (path) => {
  return getMenuItemTargetPath(path)
}

const onMenuItemClick = (event, navigate, path, currentSubpage) => {
  // ? Let Cmd/Ctrl/Shift/Alt or middle-clicks open in a new tab/window natively
  if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (event.button !== undefined && event.button !== 0))) {
    return
  }

  const currentPath = `${path}${currentSubpage}`
  if (isMenuItemActive(currentPath)) {
    event?.preventDefault?.()
    event?.stopPropagation?.()

    if ($route.hash) {
      $router.replace({ path: $route.path, hash: '' })
    }
    return
  }

  return navigate(event)
}
</script>

<template>
<!-- Menu Separator - Subheader -->
<div v-if="subitem?.meta?.menu?.subheader" class="subheader-section">
  <div class="label subheader q-item__label q-item__label--header">
    {{ getMenuItemSubheader(subitem.meta) }}
  </div>
</div>

<!-- Menu Separator - line above the item -->
<hr
  v-if="separators.lineTop"
  class="q-separator q-separator--horizontal d-menu-separator"
  :class="menuSeparatorClass(separators.lineTop)"
  aria-orientation="horizontal"
>

<router-link
  v-if="subitem?.path"
  :to="getMenuItemTo(subitem.path)"
  custom
  v-slot="{ href, navigate }"
>
  <a
    :href="href"
    class="d-menu-item"
    :class="{
      'd-menu-item--active q-router-link--active': isMenuItemActive(subitem.path + subpage)
    }"
    @click="onMenuItemClick($event, navigate, subitem.path, subpage)"
    v-show="founds[subitem.path] || !founds"
  >
    <span v-if="subitem?.meta?.icon" class="d-menu-item__icon">
      <q-icon :name="subitem.meta.icon" />
    </span>
    <span class="d-menu-item__label">
      {{ getMenuItemLabel(subitem) }}
    </span>
    <span v-if="pageStatus" class="d-menu-item__status page-status">
      <q-badge
        :text-color="pageStatus.textColor"
        :color="pageStatus.color"
        :label="pageStatus.label"
      />
      <q-tooltip :hide-delay="3">{{ pageStatus.tooltip }}</q-tooltip>
    </span>
    <span v-if="crossBook" class="d-menu-item__cross">
      <q-icon name="arrow_forward" size="xs" />
    </span>
  </a>
</router-link>

<!-- Menu Separator - line below the item -->
<hr
  v-if="separators.lineBottom"
  class="q-separator q-separator--horizontal d-menu-separator"
  :class="menuSeparatorClass(separators.lineBottom)"
  aria-orientation="horizontal"
>
</template>

<style lang="sass">
.d-menu-item
  display: flex
  align-items: center
  gap: 12px
  min-height: 45px
  padding: 8px 12px
  margin-bottom: 2px
  color: inherit
  text-decoration: none
  background-color: rgba(0, 0, 0, var(--d-menu-item-opacity, 0.015))
  transition: background-color 0.2s ease

  &:hover
    background-color: rgba(0, 0, 0, 0.09)

  &:focus-visible
    outline: 2px solid var(--q-primary)
    outline-offset: -2px

  &__icon
    display: inline-flex
    align-items: center
    justify-content: center
    flex: 0 0 auto
    color: rgba(0, 0, 0, 0.54)
    font-size: 24px

  &__label
    flex: 1 1 auto
    min-width: 0
    line-height: 1.3

  &__status,
  &__cross
    display: inline-flex
    align-items: center
    flex: 0 0 auto

.d-menu-item--active
  cursor: pointer
  user-select: none
  -webkit-user-select: none
  color: black
  background-color: rgba(189, 189, 189, 0.7)

  &:hover
    background-color: rgba(189, 189, 189, 0.7)

  .d-menu-item__icon
    color: black

body.body--dark
  .d-menu-separator
    background: rgba(255, 255, 255, 0.28)

  .d-menu-item
    background-color: rgba(255, 255, 255, var(--d-menu-item-opacity, 0.03))

    &:hover
      background-color: rgba(255, 255, 255, 0.12)

    &__icon
      color: rgba(255, 255, 255, 0.7)

  .d-menu-item--active
    color: #fff
    background-color: rgba(255, 255, 255, 0.16)

    &:hover
      background-color: rgba(255, 255, 255, 0.16)

    .d-menu-item__icon
      color: #fff
</style>
