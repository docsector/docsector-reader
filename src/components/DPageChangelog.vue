<script setup>
import { usePageChangelog } from '../composables/usePageChangelog.js'

defineOptions({
  name: 'DPageChangelog'
})

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  fileKey: {
    type: String,
    default: ''
  },
  fallbackFileKey: {
    type: String,
    default: ''
  },
  pageTitle: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['update:modelValue'])

const {
  t,
  open,
  loading,
  state,
  close,
  loadHistory,
  formatDate,
  formatFullDate,
  commitCountLabel
} = usePageChangelog(props, emit)
</script>

<template>
<q-dialog
  v-model="open"
  position="right"
  square
  full-height
  class="d-page-changelog-dialog"
>
  <section
    class="d-page-changelog__panel"
    role="dialog"
    :aria-label="t('page.changelog.title')"
  >
    <header class="d-page-changelog__header">
      <div class="d-page-changelog__heading">
        <div class="d-page-changelog__title-row">
          <q-icon name="history" size="20px" class="d-page-changelog__title-icon" />
          <h2 class="d-page-changelog__title">{{ t('page.changelog.title') }}</h2>
          <span v-if="!loading && state.entries.length > 0" class="d-page-changelog__count">
            {{ commitCountLabel }}
          </span>
        </div>
        <div v-if="pageTitle" class="d-page-changelog__subtitle">{{ pageTitle }}</div>
      </div>

      <q-btn
        flat
        round
        dense
        icon="close"
        class="d-page-changelog__close"
        :aria-label="t('page.changelog.close')"
        @click="close"
      />
    </header>

    <div v-if="!loading && state.shallow" class="d-page-changelog__notice">
      <q-icon name="info" size="16px" class="d-page-changelog__notice-icon" />
      <span>{{ t('page.changelog.shallowNotice') }}</span>
    </div>

    <div v-if="!loading && state.usedFallbackLocale" class="d-page-changelog__notice d-page-changelog__notice--fallback">
      <q-icon name="info" size="16px" class="d-page-changelog__notice-icon" />
      <span>{{ t('page.changelog.fallbackNotice') }}</span>
    </div>

    <div class="d-page-changelog__body">
      <div v-if="loading" class="d-page-changelog__state">
        <q-spinner color="primary" size="28px" />
        <span>{{ t('page.changelog.loading') }}</span>
      </div>

      <div v-else-if="state.loadFailed" class="d-page-changelog__state d-page-changelog__state--error">
        <q-icon name="history" size="34px" class="d-page-changelog__empty-icon" />
        <span>{{ t('page.changelog.loadError') }}</span>
        <q-btn
          outline
          dense
          no-caps
          color="primary"
          :label="t('page.changelog.retry')"
          @click="loadHistory"
        />
      </div>

      <ol v-else-if="state.entries.length > 0" class="d-page-changelog__list">
        <li
          v-for="entry in state.entries"
          :key="entry.hash"
          class="d-page-changelog__entry"
        >
          <span class="d-page-changelog__dot" aria-hidden="true"></span>
          <div class="d-page-changelog__entry-card">
            <div class="d-page-changelog__entry-top">
              <time
                class="d-page-changelog__date"
                :datetime="entry.date"
                :title="formatFullDate(entry.date)"
              >
                {{ formatDate(entry.date) }}
              </time>

              <a
                v-if="entry.url"
                :href="entry.url"
                target="_blank"
                rel="noopener noreferrer"
                class="d-page-changelog__sha"
                :title="t('page.changelog.viewCommit')"
              >
                <code>{{ entry.shortHash }}</code>
                <q-icon name="open_in_new" size="12px" />
              </a>
              <code v-else class="d-page-changelog__sha d-page-changelog__sha--static">
                {{ entry.shortHash }}
              </code>
            </div>

            <div class="d-page-changelog__subject">{{ entry.subject }}</div>

            <div v-if="entry.author" class="d-page-changelog__author">
              {{ entry.author }}
            </div>
          </div>
        </li>
      </ol>

      <div v-else class="d-page-changelog__state d-page-changelog__state--empty">
        <q-icon name="history" size="34px" class="d-page-changelog__empty-icon" />
        <span>{{ t('page.changelog.empty') }}</span>
      </div>
    </div>

    <footer v-if="!loading && state.fileHistoryUrl" class="d-page-changelog__footer">
      <a
        :href="state.fileHistoryUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="d-page-changelog__github-link"
      >
        <span>{{ t('page.changelog.viewOnGitHub') }}</span>
        <q-icon name="open_in_new" size="15px" />
      </a>
    </footer>
  </section>
</q-dialog>
</template>

<style lang="sass">
body.body--light
  --d-changelog-bg: rgba(250, 250, 252, 0.96)
  --d-changelog-border: rgba(15, 23, 42, 0.12)
  --d-changelog-title: #18202c
  --d-changelog-text: #273242
  --d-changelog-muted: #5b6778
  --d-changelog-card-bg: #ffffff
  --d-changelog-card-border: rgba(15, 23, 42, 0.1)
  --d-changelog-rail: rgba(101, 85, 41, 0.25)
  --d-changelog-dot: var(--q-primary)
  --d-changelog-sha-bg: rgba(101, 85, 41, 0.09)
  --d-changelog-sha-text: #4d3f18
  --d-changelog-sha-hover: rgba(101, 85, 41, 0.17)
  --d-changelog-notice-bg: rgba(154, 103, 0, 0.1)
  --d-changelog-notice-text: #744c00

body.body--dark
  --d-changelog-bg: rgba(22, 27, 34, 0.96)
  --d-changelog-border: rgba(255, 255, 255, 0.12)
  --d-changelog-title: #f3f5f8
  --d-changelog-text: #d7dde6
  --d-changelog-muted: #98a4b5
  --d-changelog-card-bg: rgba(255, 255, 255, 0.04)
  --d-changelog-card-border: rgba(255, 255, 255, 0.09)
  --d-changelog-rail: rgba(193, 166, 103, 0.3)
  --d-changelog-dot: var(--q-primary-in-dark-bg)
  --d-changelog-sha-bg: rgba(193, 166, 103, 0.15)
  --d-changelog-sha-text: #e6d19c
  --d-changelog-sha-hover: rgba(193, 166, 103, 0.25)
  --d-changelog-notice-bg: rgba(210, 153, 34, 0.14)
  --d-changelog-notice-text: #f0cf85

.d-page-changelog-dialog
  .q-dialog__inner
    padding: 0
    align-items: stretch
    justify-content: flex-end

  .q-dialog__backdrop
    background: rgba(15, 23, 42, 0.28)

.d-page-changelog
  &__panel
    // ! QDialog turns pointer events off and back on only for a direct `div`:
    //   without this, every touch and click falls through to the backdrop
    pointer-events: auto
    width: min(100vw, 420px)
    max-width: 100vw
    height: 100%
    max-height: 100dvh
    display: flex
    flex-direction: column
    padding-top: env(safe-area-inset-top, 0px)
    padding-bottom: env(safe-area-inset-bottom, 0px)
    background: var(--d-changelog-bg)
    backdrop-filter: blur(18px)
    -webkit-backdrop-filter: blur(18px)
    box-shadow: -16px 0 40px rgba(15, 23, 42, 0.24)
    color: var(--d-changelog-text)

  &__header
    display: flex
    align-items: flex-start
    justify-content: space-between
    gap: 12px
    padding: 16px 16px 14px 18px
    border-bottom: 1px solid var(--d-changelog-border)
    flex: 0 0 auto

  &__heading
    min-width: 0
    flex: 1 1 auto

  &__title-row
    display: flex
    align-items: center
    flex-wrap: wrap
    gap: 8px

  &__title-icon
    color: var(--d-changelog-dot)

  &__title
    margin: 0
    font-size: 1.05rem
    font-weight: 700
    line-height: 1.3
    color: var(--d-changelog-title)

  &__count
    font-size: 0.74rem
    font-weight: 600
    padding: 2px 8px
    border-radius: 999px
    background: var(--d-changelog-sha-bg)
    color: var(--d-changelog-sha-text)

  &__subtitle
    margin-top: 4px
    font-size: 0.84rem
    color: var(--d-changelog-muted)
    overflow-wrap: anywhere

  &__close
    color: var(--d-changelog-muted)
    flex: 0 0 auto

  &__notice
    display: flex
    align-items: flex-start
    gap: 8px
    padding: 10px 16px
    font-size: 0.82rem
    line-height: 1.4
    background: var(--d-changelog-notice-bg)
    color: var(--d-changelog-notice-text)
    border-bottom: 1px solid var(--d-changelog-border)
    flex: 0 0 auto

  &__notice-icon
    margin-top: 2px
    flex: 0 0 auto

  &__body
    flex: 1 1 auto
    overflow-y: auto
    padding: 16px 18px

  &__state
    display: flex
    flex-direction: column
    align-items: center
    justify-content: center
    gap: 12px
    min-height: 180px
    text-align: center
    font-size: 0.9rem
    color: var(--d-changelog-muted)

  &__empty-icon
    opacity: 0.55

  &__list
    list-style: none
    margin: 0
    padding: 0 0 0 18px
    position: relative

    &:before
      content: ''
      position: absolute
      left: 5px
      top: 10px
      bottom: 10px
      width: 2px
      background: var(--d-changelog-rail)

  &__entry
    position: relative
    margin-bottom: 12px

    &:last-child
      margin-bottom: 0

  &__dot
    position: absolute
    left: -17px
    top: 14px
    width: 10px
    height: 10px
    border-radius: 50%
    background: var(--d-changelog-dot)
    box-shadow: 0 0 0 3px var(--d-changelog-bg)

  &__entry-card
    padding: 10px 12px
    border-radius: 10px
    border: 1px solid var(--d-changelog-card-border)
    background: var(--d-changelog-card-bg)

  &__entry-top
    display: flex
    align-items: center
    justify-content: space-between
    gap: 8px
    margin-bottom: 6px

  &__date
    font-size: 0.78rem
    font-weight: 600
    color: var(--d-changelog-muted)

  &__sha
    display: inline-flex
    align-items: center
    gap: 4px
    padding: 2px 7px
    border-radius: 6px
    background: var(--d-changelog-sha-bg)
    color: var(--d-changelog-sha-text)
    font-size: 0.76rem
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace
    text-decoration: none
    transition: background-color 150ms ease

    code
      font: inherit
      background: transparent
      border: 0
      padding: 0
      color: inherit

    &:hover
      background: var(--d-changelog-sha-hover)

  &__subject
    font-size: 0.88rem
    font-weight: 500
    line-height: 1.45
    color: var(--d-changelog-title)
    overflow-wrap: anywhere

  &__author
    margin-top: 5px
    font-size: 0.76rem
    color: var(--d-changelog-muted)

  &__footer
    padding: 12px 18px
    border-top: 1px solid var(--d-changelog-border)
    flex: 0 0 auto

  &__github-link
    display: inline-flex
    align-items: center
    justify-content: center
    gap: 6px
    width: 100%
    padding: 9px 14px
    border-radius: 10px
    border: 1px solid var(--d-changelog-border)
    background: var(--d-changelog-card-bg)
    color: var(--d-changelog-title)
    font-size: 0.85rem
    font-weight: 600
    text-decoration: none
    transition: background-color 150ms ease

    &:hover
      background: var(--d-changelog-sha-bg)
</style>
