<script setup>
import { allBooks, pageEntries, versions } from 'virtual:docsector-books'

import { useReleasePages } from '../composables/useReleasePages.js'

defineOptions({
  name: 'DBlockReleasePages'
})

const props = defineProps({
  version: {
    type: String,
    default: ''
  },
  title: {
    type: String,
    default: ''
  },
  subtitle: {
    type: String,
    default: ''
  },
  books: {
    type: Array,
    default: () => []
  },
  // Tri-state: true forces book groups open, false forces collapsed, null
  // auto-expands small releases (<= 12 updated pages) and collapses larger ones
  expanded: {
    type: Boolean,
    default: null
  }
})

const {
  t,
  model,
  hasPages,
  headingText,
  subtitleText,
  versionBadge,
  newSummaryBadge,
  updatedSummaryBadge,
  openGroups,
  allGroupsExpanded,
  toggleAllGroups,
  toggleGroup,
  localizedTo,
  chipLabel,
  chipTooltip
} = useReleasePages(props, { pageEntries, allBooks, versions })
</script>

<template>
<q-card v-if="hasPages" flat bordered class="d-release-pages">
  <div class="d-release-pages__header">
    <div class="d-release-pages__title-block">
      <div class="d-release-pages__eyebrow">
        <q-icon name="new_releases" size="18px" class="d-release-pages__icon" />
        <span class="d-release-pages__version">{{ model.version }}</span>
        <q-badge
          class="d-release-pages__version-badge"
          :color="versionBadge.color"
          :text-color="versionBadge.textColor"
          :label="versionBadge.label"
        />
      </div>
      <div class="d-release-pages__title">{{ headingText }}</div>
      <div v-if="subtitleText" class="d-release-pages__subtitle">{{ subtitleText }}</div>
    </div>

    <div class="d-release-pages__summary">
      <q-badge
        v-if="model.newCount > 0"
        class="d-release-pages__stat-badge"
        :color="newSummaryBadge.color"
        :text-color="newSummaryBadge.textColor"
        :label="newSummaryBadge.label"
      />
      <q-badge
        v-if="model.updatedCount > 0"
        class="d-release-pages__stat-badge"
        :color="updatedSummaryBadge.color"
        :text-color="updatedSummaryBadge.textColor"
        :label="updatedSummaryBadge.label"
      />
    </div>
  </div>

  <!-- Highlighted new / coming pages -->
  <div v-if="model.newPages.length > 0" class="d-release-pages__section">
    <div class="d-release-pages__section-bar">
      <span class="d-release-pages__section-label">
        {{ t(model.isUpcoming ? 'releasePages.newSectionUpcoming' : 'releasePages.newSectionReleased') }}
      </span>
    </div>

    <div class="d-release-pages__grid d-release-pages__grid--new">
      <router-link
        v-for="item in model.newPages"
        :key="item.id"
        :to="localizedTo(item.to)"
        class="d-release-pages__item d-release-pages__item--featured"
      >
        <q-icon :name="item.icon" size="18px" class="d-release-pages__item-icon" />
        <span class="d-release-pages__item-text">
          <span class="d-release-pages__item-title">{{ item.title }}</span>
          <span class="d-release-pages__item-meta">
            {{ item.context ? `${item.bookLabel} · ${item.context}` : item.bookLabel }}
          </span>
        </span>
        <q-badge
          class="d-release-pages__item-chip"
          :color="item.chip.color"
          :text-color="item.chip.textColor"
          :label="chipLabel(item.chip)"
        >
          <q-tooltip :hide-delay="3">{{ chipTooltip(item.chip) }}</q-tooltip>
        </q-badge>
      </router-link>
    </div>
  </div>

  <!-- Expandable updated / updating book groups -->
  <div v-if="model.bookGroups.length > 0" class="d-release-pages__section">
    <div class="d-release-pages__section-bar">
      <span class="d-release-pages__section-label">
        {{ t(model.isUpcoming ? 'releasePages.updatedSectionUpcoming' : 'releasePages.updatedSectionReleased') }}
      </span>
      <q-btn
        v-if="model.bookGroups.length > 1"
        flat
        dense
        no-caps
        size="sm"
        class="d-release-pages__toggle-all"
        :label="t(allGroupsExpanded ? 'releasePages.collapseAll' : 'releasePages.expandAll')"
        @click="toggleAllGroups"
      />
    </div>

    <div class="d-release-pages__groups">
      <div
        v-for="group in model.bookGroups"
        :key="group.id"
        class="d-release-pages__group"
        :class="{ 'd-release-pages__group--open': openGroups[group.id] }"
      >
        <button
          type="button"
          class="d-release-pages__group-header"
          :aria-expanded="openGroups[group.id] ? 'true' : 'false'"
          @click="toggleGroup(group.id)"
        >
          <span class="d-release-pages__group-left">
            <q-icon :name="group.icon" size="18px" class="d-release-pages__group-icon" />
            <span class="d-release-pages__group-title">{{ group.label }}</span>
            <span class="d-release-pages__group-count">{{ group.count }}</span>
          </span>
          <q-icon
            name="expand_more"
            size="20px"
            class="d-release-pages__group-chevron"
          />
        </button>

        <div v-if="openGroups[group.id]" class="d-release-pages__group-body">
          <div class="d-release-pages__grid">
            <router-link
              v-for="item in group.items"
              :key="item.id"
              :to="localizedTo(item.to)"
              class="d-release-pages__item"
            >
              <q-icon :name="item.icon" size="16px" class="d-release-pages__item-icon" />
              <span class="d-release-pages__item-text">
                <span class="d-release-pages__item-title">{{ item.title }}</span>
                <span v-if="item.context" class="d-release-pages__item-meta">{{ item.context }}</span>
              </span>
              <q-badge
                class="d-release-pages__item-chip"
                :color="item.chip.color"
                :text-color="item.chip.textColor"
                :label="chipLabel(item.chip)"
              >
                <q-tooltip :hide-delay="3">{{ chipTooltip(item.chip) }}</q-tooltip>
              </q-badge>
            </router-link>
          </div>
        </div>
      </div>
    </div>
  </div>
</q-card>
</template>

<style lang="sass">
body.body--light
  --d-release-bg: #fffdf8
  --d-release-border: rgba(123, 94, 45, 0.2)
  --d-release-shadow: rgba(94, 73, 37, 0.08)
  --d-release-divider: rgba(123, 94, 45, 0.14)
  --d-release-title: #1a1610
  --d-release-muted: #57606a
  --d-release-surface: rgba(101, 85, 41, 0.045)
  --d-release-surface-hover: rgba(101, 85, 41, 0.1)
  --d-release-featured-bg: rgba(101, 85, 41, 0.07)
  --d-release-featured-border: rgba(101, 85, 41, 0.24)
  --d-release-count-bg: rgba(101, 85, 41, 0.12)
  --d-release-count-text: #4c3e18

body.body--dark
  --d-release-bg: rgba(255, 248, 235, 0.035)
  --d-release-border: rgba(255, 235, 194, 0.14)
  --d-release-shadow: rgba(0, 0, 0, 0.28)
  --d-release-divider: rgba(255, 235, 194, 0.1)
  --d-release-title: #f5efe2
  --d-release-muted: rgba(255, 255, 255, 0.7)
  --d-release-surface: rgba(255, 255, 255, 0.035)
  --d-release-surface-hover: rgba(255, 255, 255, 0.08)
  --d-release-featured-bg: rgba(193, 166, 103, 0.09)
  --d-release-featured-border: rgba(193, 166, 103, 0.26)
  --d-release-count-bg: rgba(193, 166, 103, 0.18)
  --d-release-count-text: #efe0b8

.d-release-pages
  margin: 0 auto 28px
  border-radius: 18px
  background: var(--d-release-bg)
  border-color: var(--d-release-border)
  box-shadow: 0 12px 28px var(--d-release-shadow)
  overflow: hidden

  &__header
    display: flex
    flex-wrap: wrap
    align-items: flex-start
    justify-content: space-between
    gap: 14px
    padding: 18px 20px 16px

  &__title-block
    min-width: 0
    flex: 1 1 280px

  &__eyebrow
    display: flex
    flex-wrap: wrap
    align-items: center
    gap: 8px
    margin-bottom: 6px

  &__icon
    color: var(--q-primary)

  &__version
    font-size: 0.86rem
    font-weight: 700
    letter-spacing: 0.02em
    color: var(--q-primary)

  &__version-badge,
  &__stat-badge
    font-weight: 600
    padding: 4px 8px

  &__title
    font-size: 1.15rem
    font-weight: 700
    line-height: 1.3
    color: var(--d-release-title)

  &__subtitle
    margin-top: 4px
    font-size: 0.92rem
    line-height: 1.45
    color: var(--d-release-muted)

  &__summary
    display: flex
    flex-wrap: wrap
    align-items: center
    gap: 8px
    padding-top: 2px

  &__section
    border-top: 1px solid var(--d-release-divider)
    padding: 14px 20px 16px

  &__section-bar
    display: flex
    align-items: center
    justify-content: space-between
    gap: 10px
    margin-bottom: 10px

  &__section-label
    font-size: 0.76rem
    font-weight: 700
    letter-spacing: 0.06em
    text-transform: uppercase
    color: var(--d-release-muted)

  &__toggle-all
    font-size: 0.8rem
    color: var(--d-release-muted)

  &__grid
    display: grid
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr))
    gap: 8px

    &--new
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr))

  &__groups
    display: grid
    gap: 8px

  &__group
    border: 1px solid var(--d-release-divider)
    border-radius: 12px
    overflow: hidden
    background: var(--d-release-surface)

  &__group-header
    width: 100%
    display: flex
    align-items: center
    justify-content: space-between
    gap: 10px
    padding: 10px 14px
    border: 0
    background: transparent
    color: var(--d-release-title)
    cursor: pointer
    text-align: left
    font: inherit
    transition: background-color 150ms ease

    &:hover
      background: var(--d-release-surface-hover)

    &:focus-visible
      outline: 2px solid var(--q-primary)
      outline-offset: -2px

  &__group-left
    display: inline-flex
    align-items: center
    gap: 8px
    min-width: 0

  &__group-icon
    color: var(--q-primary)
    flex: 0 0 auto

  &__group-title
    font-size: 0.94rem
    font-weight: 600

  &__group-count
    display: inline-flex
    align-items: center
    justify-content: center
    min-width: 24px
    padding: 1px 8px
    border-radius: 999px
    background: var(--d-release-count-bg)
    color: var(--d-release-count-text)
    font-size: 0.76rem
    font-weight: 700

  &__group-chevron
    color: var(--d-release-muted)
    transition: transform 180ms ease

  &__group--open &__group-chevron
    transform: rotate(180deg)

  &__group-body
    border-top: 1px solid var(--d-release-divider)
    padding: 12px

  // ? Beat `.content a:not(...)` specificity (0,7,2) cleanly in both light & dark themes
  a.d-release-pages__item
    display: flex
    align-items: center
    gap: 10px
    padding: 9px 12px !important
    border-radius: 10px
    border: 1px solid var(--d-release-divider) !important
    background: var(--d-release-bg) !important
    color: var(--d-release-title) !important
    text-decoration: none
    font-weight: 500 !important
    transition: background-color 150ms ease, border-color 150ms ease, transform 150ms ease

    &:hover,
    &:focus-visible
      background: var(--d-release-surface-hover) !important
      border-color: var(--d-release-featured-border) !important
      color: var(--d-release-title) !important
      transform: translateY(-1px)

    &:focus-visible
      outline: 2px solid var(--q-primary)
      outline-offset: 1px

  a.d-release-pages__item--featured
    background: var(--d-release-featured-bg) !important
    border-color: var(--d-release-featured-border) !important

  &__item-icon
    color: var(--q-primary)
    flex: 0 0 auto
    opacity: 0.88

  &__item-text
    display: flex
    flex-direction: column
    min-width: 0
    flex: 1 1 auto

  &__item-title
    font-size: 0.9rem
    font-weight: 600
    line-height: 1.3
    overflow-wrap: anywhere

  &__item-meta
    font-size: 0.74rem
    line-height: 1.3
    color: var(--d-release-muted)
    overflow-wrap: anywhere

  &__item-chip
    flex: 0 0 auto
    font-weight: 600

body.body--dark
  .d-release-pages
    &__icon,
    &__version,
    &__group-icon,
    &__item-icon
      color: var(--q-primary-in-dark-bg)

@media (max-width: 599px)
  .d-release-pages
    &__header
      padding: 14px 14px 12px

    &__section
      padding: 12px 14px 14px

    &__grid,
    &__grid--new
      grid-template-columns: 1fr
</style>
