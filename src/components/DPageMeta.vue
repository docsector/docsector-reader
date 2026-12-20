<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useStore } from 'vuex'
import { openURL } from 'quasar'
import { useI18n } from 'vue-i18n'
import { fabGithub } from '@quasar/extras/fontawesome-v5'

import docsectorConfig from 'docsector.config.js'
import { isFeedbackVisible } from '../feedback/config.js'
import { routeTitleI18nPath } from '../i18n/path'
import { normalizeLocaleRouting, stripLocalePrefix } from '../i18n/routing'
import DPageFeedback from './DPageFeedback.vue'

const store = useStore()
const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()
const localeRouting = normalizeLocaleRouting(docsectorConfig)

function normalizeEditBaseUrl (url = '') {
  const normalized = String(url).trim().replace(/\/+$/, '')
  return normalized.replace(/(github\.com\/[^/]+\/[^/]+)\/(blob|tree)\//, '$1/edit/')
}

const base = normalizeEditBaseUrl(docsectorConfig.github?.editBaseUrl || '')

function getCurrentSubpageName () {
  const relative = store.state.page.relative || '/overview'
  return String(relative).replace(/^\/+|\/+$/g, '') || 'overview'
}

function routePathToSourcePath (path = '') {
  if (route.matched?.[0]?.meta?.isHomeRoute === true || store.state.page.base === 'home') {
    return '/Homepage'
  }

  const sourcePathBase = route.matched?.[0]?.meta?.sourcePathBase
  if (typeof sourcePathBase === 'string' && sourcePathBase.length > 0) {
    return `/${sourcePathBase}.${getCurrentSubpageName()}`
  }

  const cleanPath = stripLocalePrefix(String(path), localeRouting)
    .replace(/\/index\.html$/, '')
    .replace(/\/+$/, '')

  if (cleanPath === '' || cleanPath === '/') {
    return '/Homepage'
  }

  const segments = cleanPath.replace(/^\//, '').split('/').filter(Boolean)
  if (segments.length < 2) {
    return `/${segments.join('/')}`
  }

  const subpage = segments.pop()
  return `/${segments.join('/')}.${subpage}`
}

const status = computed(() => route.meta.status)
const showFeedback = computed(() => isFeedbackVisible(docsectorConfig, status.value))
const URL = computed(() => {
  const path = routePathToSourcePath(route.path)
  return `${base}${path}.${locale.value}.md`
})
const color = computed(() => {
  if (status.value === 'done' || status.value === 'new') {
    return 'white'
  } else if (status.value === 'draft') {
    return 'warning'
  } else {
    return 'red-6'
  }
})
const icon = computed(() => {
  if (status.value === 'done' || status.value === 'new') {
    return 'edit'
  } else if (status.value === 'draft') {
    return 'border_color'
  } else {
    return 'note_add'
  }
})

const normalizeRoutePath = (path) => {
  const normalized = String(path || '').trim()
  if (normalized === '' || normalized === '/') {
    return '/'
  }

  const sanitized = normalized.replace(/\/+$/, '')
  return sanitized === '' ? '/' : sanitized
}

const getVersionSiblingPath = (offset) => {
  const versionId = route.matched?.[0]?.meta?.version ?? null
  const activeLocale = route.matched?.[0]?.meta?.locale ?? locale.value
  const currentPath = normalizeRoutePath(route.matched?.[0]?.path || `/${store.state.page.base}`)
  const routes = router.options.routes
    .filter(item => item?.meta?.isPageRoute === true && (!item.meta?.locale || item.meta.locale === activeLocale))
    .filter(item => item?.meta?.menu?.hidden !== true)
    .filter(item => !versionId || item?.meta?.version === versionId)

  const index = routes.findIndex(item => normalizeRoutePath(item.path) === currentPath)
  if (index < 0) return ''

  const sibling = routes[index + offset]
  if (!sibling) return ''

  return sibling.path
}

const prev = computed(() => {
  return getVersionSiblingPath(-1)
})

const next = computed(() => {
  return getVersionSiblingPath(1)
})

const hideRemoteHomeFooterMeta = computed(() => {
  const homePage = docsectorConfig.homePage || {}
  const isRemoteHome = homePage.source === 'remote-readme' && typeof homePage.remoteReadmeUrl === 'string' && homePage.remoteReadmeUrl.length > 0
  const isHomePage = route.matched?.[0]?.meta?.isHomeRoute === true || route.path === '/' || store.state.page.base === 'home'

  return isRemoteHome && isHomePage
})

const getRouteTitle = (path) => {
  return t(routeTitleI18nPath(stripLocalePrefix(path, localeRouting)))
}
</script>

<template>
<div id="d-page-meta">
  <div v-if="!hideRemoteHomeFooterMeta" class="row justify-between items-center q-mt-lg">
    <div id="d-page-edit" class="col">
      <q-btn dense no-caps text-color="black" :color="color" @click="openURL(URL)">
        <q-icon class="q-mr-xs" :name="fabGithub" size="20px" />
        <span class="hm" v-if="status === 'done' || status === 'new'">{{ $t('page.edit.github.edit') }}</span>
        <span class="hm" v-else-if="status === 'draft'">{{ $t('page.edit.github.complete') }}</span>
        <span class="hm" v-else-if="status === 'empty'">{{ $t('page.edit.github.start') }}</span>
      </q-btn>
    </div>
    <div v-if="showFeedback" id="d-page-feedback" class="col-auto">
      <d-page-feedback />
    </div>
  </div>

  <nav id="d-page-nav" class="row">
    <router-link class="link col" v-if="prev" :to="`${prev}/overview/`">
      <div class="text-caption">{{ $t('page.nav.prev') }}</div>
      <q-icon name="navigate_before" />
      <span>{{ getRouteTitle(prev) }}</span>
    </router-link>
    <router-link class="link col" v-if="next" :to="`${next}/overview/`">
      <div class="text-caption">{{ $t('page.nav.next') }}</div>
      <span>{{ getRouteTitle(next) }}</span>
      <q-icon name="navigate_next" />
    </router-link>
  </nav>
</div>
</template>

<style lang="sass">
#d-page-meta
  max-width: 1200px
  display: block
  width: 100%
  min-height: 36px
  margin: 24px auto 40px auto
  border-top: 3px solid #e0e0e0

  #d-page-nav
    &:first-child
      margin-top: calc(100vh - 200px)

    .link
      margin-top: 20px
      border: 1px solid #e0e0e0
      padding: 15px !important
</style>
