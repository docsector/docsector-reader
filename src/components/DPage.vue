<script setup>
import { ref, computed, defineAsyncComponent, inject, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useStore } from 'vuex'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import docsectorConfig from 'docsector.config.js'
import { homePageSourceMode } from 'virtual:docsector-homepage-override'

import useNavigator from '../composables/useNavigator'
import { getReadingProgressState } from '../composables/useReadingProgress'
import { ANCHOR_SCROLL_EXTRA_BOTTOM_PROPERTY } from '../composables/anchor-scroll-state'
import { HEADER_HEIGHT_KEY, resolvePageMinHeight } from '../composables/page-offset'
import { normalizeAiAssistantConfig } from '../ai-assistant/config'
import { getAssistantRightRailState } from '../ai-assistant/layout'
import { usesRemoteReadmeHomeContent } from '../home-page-mode'
import { isPageHistoryEnabled, resolvePageFileKey } from '../page-history/client.js'
import { resolveRoutePageLayout } from '../page-layout'
import { normalizeSponsorsConfig } from '../sponsors/config'
import { normalizeLocaleRouting, stripLocalePrefix } from '../i18n/routing'

import DPageAnchor from './DPageAnchor.vue'
import DFooterOutlet from './DFooterOutlet.vue'
import DPageMeta from './DPageMeta.vue'
import DPageSponsors from './DPageSponsors.vue'

// ? Async on purpose: the assistant graph (composer, markdown tokenizer for
//   LLM answers) loads only when the panel actually renders — it would
//   otherwise drag markdown-it into every page's critical path
const DAssistantPanel = defineAsyncComponent(() => import('./DAssistantPanel.vue'))
// ? Async on purpose: page changelog drawer stays out of initial page JS until clicked
const DPageChangelog = defineAsyncComponent(() => import('./DPageChangelog.vue'))

const store = useStore()
const router = useRouter()
const route = useRoute()
const $q = useQuasar()
const { locale } = useI18n()
const localeRouting = normalizeLocaleRouting(docsectorConfig)

const { scrolling, navigate, anchor: scrollToAnchor } = useNavigator()

const props = defineProps({
  disableNav: {
    type: Boolean,
    default: false
  },
  showBackToTopControl: {
    type: Boolean,
    default: false
  }
})

const pageContent = ref(null)
const pageContainer = ref(null)
const submenu = ref(null)
const readingProgress = ref(getReadingProgressState())
const routeHashScrollTimeout = ref(null)
const assistantConfig = normalizeAiAssistantConfig(docsectorConfig)
const assistantEnabled = assistantConfig.enabled === true
// ? static config — server and client normalize to the same markup
const sponsors = normalizeSponsorsConfig(docsectorConfig)
const pageLayout = computed(() => resolveRoutePageLayout(route))
const showSubmenu = computed(() => pageLayout.value.submenu)
const submenuHeight = ref(showSubmenu.value ? '36px' : '0px')
const showToc = computed(() => pageLayout.value.toc)
const usesRemoteReadmeHome = computed(() => usesRemoteReadmeHomeContent({
  pageBase: store.state.page.base,
  homePageSourceMode
}))
const showChangelog = computed(() => isPageHistoryEnabled(docsectorConfig) && !usesRemoteReadmeHome.value)
const changelogOpen = ref(false)
const changelogMounted = ref(false)
const showPageMeta = computed(() => !props.disableNav && pageLayout.value.footer)
const isFullwidthContent = computed(() => pageLayout.value.contentWidth === 'fullwidth')
// ? The first min-height (SSR and hydration) sits below the real header: a
//   guessed offset left the server-rendered page taller than the viewport, so
//   the root showed a scrollbar until the client measured the header
const headerHeight = inject(HEADER_HEIGHT_KEY, null)
const measuredHeaderHeight = ref(`${headerHeight?.value ?? 111}px`)
const pageMinHeight = ref(resolvePageMinHeight(headerHeight?.value, showSubmenu.value))

const getDocumentScrollMetrics = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null
  }

  const docEl = document.documentElement
  const body = document.body

  return {
    scrollTop: window.scrollY || docEl.scrollTop || body?.scrollTop || 0,
    scrollHeight: Math.max(docEl.scrollHeight || 0, body?.scrollHeight || 0),
    clientHeight: window.innerHeight || docEl.clientHeight || 0
  }
}

const syncReadingProgress = (scrollTop = null) => {
  const metrics = getDocumentScrollMetrics()

  if (!metrics) {
    readingProgress.value = getReadingProgressState()
    return
  }

  readingProgress.value = getReadingProgressState({
    scrollTop: scrollTop ?? metrics.scrollTop,
    scrollHeight: metrics.scrollHeight,
    clientHeight: metrics.clientHeight
  })
}

const updatePageMinHeight = () => {
  const pageContainerEl = pageContainer.value?.$el || pageContainer.value
  const submenuEl = submenu.value?.$el || submenu.value

  if (!pageContainerEl) {
    return
  }

  const pageContainerStyles = window.getComputedStyle(pageContainerEl)
  const resolvedHeaderHeight = Math.max(0, Math.round(Number.parseFloat(pageContainerStyles.paddingTop) || 0))
  const measuredSubmenuHeight = showSubmenu.value ? (submenuEl?.offsetHeight || 0) : 0
  const totalOffset = Math.max(0, Math.round(resolvedHeaderHeight + (showSubmenu.value ? measuredSubmenuHeight : 0)))

  measuredHeaderHeight.value = `${resolvedHeaderHeight}px`
  pageMinHeight.value = `calc(100vh - ${totalOffset}px)`
  submenuHeight.value = `${showSubmenu.value ? Math.max(36, Math.round(measuredSubmenuHeight)) : 0}px`
  syncReadingProgress()
}

const schedulePageMinHeightUpdate = () => {
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      updatePageMinHeight()
    })
  })
}

const scheduleRouteHashScroll = () => {
  if (routeHashScrollTimeout.value) {
    clearTimeout(routeHashScrollTimeout.value)
    routeHashScrollTimeout.value = null
  }

  if (showToc.value || !route.hash) {
    return
  }

  routeHashScrollTimeout.value = setTimeout(() => {
    scrollToAnchor(route.hash, false)
    routeHashScrollTimeout.value = null
  }, 500)
}

const overview = computed(() => route.matched[0].path)
const overviewTo = computed(() => `${overview.value.replace(/\/+$/, '')}/overview/`)
const showcase = computed(() => {
  const showcase = route.matched[0].meta.subpages.showcase
  return showcase ? overview.value + '/showcase' : false
})
const showcaseTo = computed(() => showcase.value ? `${showcase.value.replace(/\/+$/, '')}/` : '')
const vs = computed(() => {
  const vs = route.matched[0].meta.subpages.vs
  return vs ? overview.value + '/vs' : false
})
const vsTo = computed(() => vs.value ? `${vs.value.replace(/\/+$/, '')}/` : '')
const layoutMeta = computed({
  get: () => store.state.layout.meta,
  set: (value) => store.commit('layout/setMeta', value)
})
const layoutAssistant = computed({
  get: () => store.state.layout.assistant,
  set: (value) => store.commit('layout/setAssistant', value)
})
const assistantWidth = computed(() => store.state.layout.assistantWidth || assistantConfig.ui.drawerWidth)
const main = computed(() => {
  switch (store.state.page.relative) {
    case '/showcase':
      return 'showcase'
    case '/vs':
      return 'vs'
    default:
      return 'overview'
  }
})
const shouldShowBackToTopControl = computed(() => {
  return props.showBackToTopControl && readingProgress.value.hasOverflow && readingProgress.value.isVisible
})
const rightRailState = computed(() => getAssistantRightRailState({
  tocOpen: showToc.value && layoutMeta.value,
  assistantOpen: assistantEnabled && layoutAssistant.value,
  // ? width 0 = Quasar's Screen hasn't measured (server render / hydration):
  //   assume desktop so SSR serializes the rail and its real paddings —
  //   pre-hydration CSS hides it on small screens (see app.sass)
  screenWidth: $q.screen.width || 1440,
  assistantWidth: assistantWidth.value,
  mobileBreakpoint: 768
}))
const rightRailOpen = computed(() => {
  return !rightRailState.value.isMobile && (rightRailState.value.showToc || rightRailState.value.showAssistant)
})
// ? Up to 1023px the rail overlays the page (QDrawer's mobile behavior). Width
//   0 (SSR, hydration) assumes desktop, like rightRailState: a drawer hydrated
//   as an open overlay takes the body's scroll lock on its mount tick — even
//   when the measured width unmounts it first, and then nothing releases it
const rightRailOverlay = computed(() => ($q.screen.width || 1440) <= 1023)
// ? The right rail's top offset depends on the header height, which QLayout
//   only learns after mount — rendering the drawer immediately paints it at
//   top: 0 and shifts it down a frame later (CLS). Mount it once the layout
//   has settled: it appears directly at its final position.
// ? SSR renders the settled (visible) state — a false init would serialize
//   `display:none` and the static HTML would paint nothing. When hydrating,
//   the client must start in that same serialized state (see boot/hydration).
//   The 2×rAF gate below only applies to plain SPA first loads.
const layoutSettled = ref(
  typeof window === 'undefined' || window.__DOCSECTOR_HYDRATING__ === true
)
onMounted(() => {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      layoutSettled.value = true
    })
  })
})
const mobileAssistantOpen = computed({
  get: () => assistantEnabled && rightRailState.value.isMobile && layoutAssistant.value,
  set: (value) => { layoutAssistant.value = value }
})
const mobileTocOpen = computed({
  get: () => showToc.value && rightRailState.value.isMobile && layoutMeta.value,
  set: (value) => { layoutMeta.value = showToc.value && value }
})
const backToTopRightOffset = computed(() => {
  return rightRailState.value.backToTopRightOffset
})
const currentMarkdownUrl = computed(() => {
  const origin = typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : String(docsectorConfig.siteUrl || '').replace(/\/+$/g, '')

  if (store.state.page.base === 'home') {
    return `${origin}/homepage.${locale.value}.md`
  }

  const path = stripLocalePrefix(route.path, localeRouting).replace(/\/+$/, '')
  const file = locale.value !== localeRouting.defaultLocale
    ? `${path || '/homepage'}.${locale.value}.md`
    : `${path || '/homepage'}.md`
  return `${origin}${file}`
})
const currentPageTitle = computed(() => {
  const data = route.matched?.[0]?.meta?.data || route.meta?.data || {}
  return data?.[locale.value]?.title || data?.['*']?.title || data?.['en-US']?.title || ''
})

const changelogFileKey = computed(() => resolvePageFileKey({
  route,
  store,
  lang: locale.value || localeRouting.defaultLocale
}))
const changelogFallbackFileKey = computed(() => resolvePageFileKey({
  route,
  store,
  lang: localeRouting.defaultLocale
}))

const toggleChangelog = () => {
  if (!showChangelog.value) return
  if (!changelogMounted.value) {
    changelogMounted.value = true
  }
  changelogOpen.value = !changelogOpen.value
}

const toggleSectionsTree = () => {
  if (!showToc.value) return
  layoutMeta.value = !layoutMeta.value
}

const closeAssistant = () => {
  layoutAssistant.value = false
}

const onAssistantResize = (value) => {
  const maxWidth = Math.max(320, Math.min(620, Math.round($q.screen.width - 480)))
  const clamped = Math.min(maxWidth, Math.max(320, Math.round(Number(value) || 0)))
  store.commit('layout/setAssistantWidth', clamped)
}

const setRightRailOpen = (value) => {
  if (!value) {
    // ? Ignore the synthetic close QDrawer emits while Quasar's Screen plugin
    //   hasn't measured yet ($q.screen.width === 0 — SSR hydration runs before
    //   onSSRHydrated starts it): persisting that close would permanently hide
    //   the rail panels even after the real width arrives.
    if ($q.screen.width === 0) {
      return
    }

    layoutMeta.value = false
    // ? Only an assistant on screen is closed: a tablet's rail starts with it
    //   closed for the visit, and persisting this close would overwrite the
    //   visitor's saved choice
    if (layoutAssistant.value) {
      layoutAssistant.value = false
    }
  }
}

const pActive = (relative) => {
  if (relative === '/' && (store.state.page.relative === relative || store.state.page.relative === '')) {
    return 'active'
  } else if (store.state.page.relative === relative) {
    return 'active'
  }
  return null
}

const normalizeRoutePath = (path) => {
  const normalized = String(path || '').trim()
  if (normalized === '' || normalized === '/') {
    return '/'
  }

  const sanitized = normalized.replace(/\/+$/, '')
  return sanitized === '' ? '/' : sanitized
}

const isSameEffectivePage = (from, to) => {
  return normalizeRoutePath(from?.path) === normalizeRoutePath(to?.path)
}

const onSubpageClick = (event, to) => {
  if (store.state.page.relative === to) {
    event?.preventDefault?.()
    router.push({ hash: '#0' })
  }
}

const resetPageScroll = () => {
  if (typeof document !== 'undefined') {
    document.documentElement.style.removeProperty(ANCHOR_SCROLL_EXTRA_BOTTOM_PROPERTY)
  }

  if (typeof window !== 'undefined') {
    window.scrollTo(0, 0)
  }
  syncReadingProgress(0)
}

const handleContentAnchorClick = (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return
  }

  const target = event.target
  if (!(target instanceof Element)) {
    return
  }

  const link = target.closest('a[href]')
  if (!link) {
    return
  }

  const href = link.getAttribute('href') || ''
  if (!href.startsWith('#') || href === '#') {
    return
  }

  event.preventDefault()
  navigate(href)
}

const handlePageScroll = (scrollState) => {
  scrolling(scrollState)
  syncReadingProgress(scrollState?.position?.top)
}

const scrollToTop = () => {
  navigate(0)
}

// ? Mobile shows the ToC as a tap-triggered dialog and tablets as an overlay
//   drawer; never auto-open either on page entry. Decided only once the Screen
//   plugin has MEASURED: during SSR
//   hydration components mount before onSSRHydrated, while width is still 0 —
//   acting on that transient "mobile" state would permanently hide the
//   desktop rail (layout.meta is a persisted store value).
let mobileTocRuleApplied = false
watch(() => $q.screen.width, (width) => {
  if (mobileTocRuleApplied || width === 0) {
    return
  }

  mobileTocRuleApplied = true
  if (rightRailState.value.isMobile || rightRailOverlay.value) {
    layoutMeta.value = false
  }
  // ? A tablet would open the assistant as an overlay too: close it for this
  //   visit before the drawer leaves desktop mode — the drawer's own close
  //   would persist and overwrite the visitor's saved choice
  if (!rightRailState.value.isMobile && rightRailOverlay.value && layoutAssistant.value) {
    store.commit('layout/setAssistantUnsaved', false)
  }
}, { immediate: true })

onMounted(() => {
  window.addEventListener('resize', schedulePageMinHeightUpdate)
  nextTick(() => {
    schedulePageMinHeightUpdate()
    scheduleRouteHashScroll()
  })

  router.beforeEach((to, from, next) => {
    const sameEffectivePage = isSameEffectivePage(from, to)
    const hashOnlyNavigation = sameEffectivePage && to.hash !== ''

    if (!hashOnlyNavigation) {
      resetPageScroll()
    }

    if (to.hash === '' && !sameEffectivePage) {
      store.commit('page/resetAnchor')
      store.commit('page/resetAnchors')
      store.commit('page/resetNodes')
    }

    next()
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', schedulePageMinHeightUpdate)

  if (routeHashScrollTimeout.value) {
    clearTimeout(routeHashScrollTimeout.value)
  }
})

watch(() => route.fullPath, () => {
  changelogOpen.value = false

  // ? Close the mobile ToC dialog on navigation (including anchor taps);
  //   desktop keeps its rail (width 0 = Screen not measured yet — skip)
  if ($q.screen.width !== 0 && rightRailState.value.isMobile) {
    layoutMeta.value = false
  }

  nextTick(() => {
    schedulePageMinHeightUpdate()
    syncReadingProgress(0)
    scheduleRouteHashScroll()
  })
})
</script>

<template>
<q-page-container
  id="page-container"
  ref="pageContainer"
  :style="{
    '--d-page-min-height': pageMinHeight,
    '--d-submenu-height': submenuHeight,
    '--d-header-height': measuredHeaderHeight
  }"
  :class="[
    `d-page-layout--${pageLayout.mode}`,
    isFullwidthContent ? 'd-page-layout--fullwidth-content' : 'd-page-layout--contained-content'
  ]"
>
  <!-- ? mobile/desktop submenu styling is media-query CSS (see style block) —
       $q.screen class bindings settle late on SSR and shift the bar -->
  <q-toolbar
    v-if="showSubmenu"
    id="submenu"
    ref="submenu"
    class="bg-grey-8 text-white"
  >
    <div class="d-submenu__content">
      <q-toolbar-title class="toolbar-container">
        <q-btn-group>
          <q-btn
            v-if="overview && (showcase || vs)"
            no-caps flat
            :class="pActive('/overview')"
            :label="$t('submenu.overview')" icon="pageview"
            :to="overviewTo"
            @click="onSubpageClick($event, '/overview')"
          />
          <q-btn
            v-if="showcase"
            no-caps flat
            :class="pActive('/showcase')"
            :label="$t('submenu.showcase')" icon="play_circle_filled"
            :to="showcaseTo"
            @click="onSubpageClick($event, '/showcase')"
          />
          <q-btn
            v-if="vs"
            no-caps flat
            :class="pActive('/vs')"
            :label="$t('submenu.versus')" icon="compare"
            :to="vsTo"
            @click="onSubpageClick($event, '/vs')"
          />
        </q-btn-group>
      </q-toolbar-title>
      <div v-if="showChangelog || showToc" class="d-submenu__actions">
        <q-btn
          v-if="showChangelog"
          class="d-submenu__toggle d-submenu__changelog"
          :class="changelogOpen ? 'active' : null"
          icon="history"
          :aria-label="$t('page.changelog.button')"
          @click="toggleChangelog"
        >
          <q-tooltip>{{ $t('page.changelog.button') }}</q-tooltip>
        </q-btn>
        <q-btn v-if="showToc" class="d-submenu__toggle" :class="layoutMeta ? 'active' : null" @click="toggleSectionsTree" icon="account_tree" :aria-label="$t('page.edit.anchor')">
          <q-tooltip>{{ $t('page.edit.anchor') }}</q-tooltip>
        </q-btn>
      </div>
    </div>
  </q-toolbar>

  <!-- ? Native document scroll (no 100vh QScrollArea trap): the article flows
       at full document height so mobile browsers and Googlebot Smartphone render
       the entire page instead of clipping at one viewport (412×732px). -->
  <!-- ? v-show pairs with the right rail's v-if: content and drawer appear in
       the same patch (Vue settles all layout math before the browser paints),
       so the page never paints wide and then re-wraps — zero layout shift -->
  <q-page id="page" v-show="layoutSettled">
    <div class="content d-page-content" :class="main" ref="pageContent">
      <div id="scroll-container" :class="isFullwidthContent ? 'd-scroll-container--fullwidth' : null" @click="handleContentAnchorClick">
        <slot />
      </div>
      <d-page-meta v-if="showPageMeta" />
      <d-footer-outlet />
    </div>
    <q-scroll-observer @scroll="handlePageScroll" :debounce="300" />
  </q-page>

  <div
    v-if="shouldShowBackToTopControl"
    class="d-back-to-top"
    :style="{ '--d-back-to-top-right': backToTopRightOffset }"
  >
    <q-circular-progress
      class="d-back-to-top__progress"
      :value="readingProgress.progressPercent"
      size="58px"
      :thickness="0.16"
      color="primary"
      track-color="grey-5"
    />
    <q-btn
      class="d-back-to-top__button"
      round
      dense
      unelevated
      color="dark"
      text-color="white"
      icon="north"
      :aria-label="$t('system.backToTop')"
      @click="scrollToTop"
    >
      <q-tooltip anchor="top middle" self="bottom middle" :offset="[10, 10]">{{ $t('system.backToTop') }}</q-tooltip>
    </q-btn>
  </div>

  <!-- ? No show-if-above: the rail hydrates in desktop mode, where it would open
       the drawer even with the model closed (a page without a ToC) — the model
       alone decides -->
  <q-drawer
    v-if="layoutSettled && !rightRailState.isMobile"
    elevated
    side="right"
    :behavior="rightRailOverlay ? 'mobile' : 'desktop'"
    :model-value="rightRailOpen"
    :width="rightRailState.totalWidth || 308"
    class="d-right-rail-drawer"
    @update:model-value="setRightRailOpen"
  >
    <div class="d-right-rail">
      <div v-if="showToc && rightRailState.showToc" class="d-right-rail__toc" :style="{ width: `${rightRailState.tocWidth}px` }">
        <q-scroll-area class="d-right-rail__toc-scroll">
          <d-page-anchor id="anchor" />
          <d-page-sponsors v-if="sponsors.visible" :sponsors="sponsors" />
        </q-scroll-area>
      </div>
      <q-separator v-if="showToc && rightRailState.showToc && rightRailState.showAssistant" vertical />
      <d-assistant-panel
        v-if="rightRailState.showAssistant"
        class="d-right-rail__assistant"
        :style="{ width: `${rightRailState.assistantWidth}px` }"
        :context-title="currentPageTitle"
        :markdown-url="currentMarkdownUrl"
        :width="rightRailState.assistantWidth"
        resizable
        @resize="onAssistantResize"
        @close="closeAssistant"
      />
    </div>
  </q-drawer>

  <q-dialog
    v-if="showToc"
    v-model="mobileTocOpen"
    position="right"
    square
    full-height
    class="d-mobile-anchor-dialog"
  >
    <div class="d-mobile-anchor-dialog__panel" :class="{ 'd-mobile-anchor-dialog__panel--sponsored': sponsors.visible }">
      <!-- ? #anchor wraps the tree only: its styles and scroll lookup stay as
           they were, and the sponsors below never inherit them -->
      <div id="anchor" class="d-mobile-anchor-dialog__tree">
        <d-page-anchor />
      </div>
      <d-page-sponsors v-if="sponsors.visible" :sponsors="sponsors" />
    </div>
  </q-dialog>

  <q-dialog
    v-if="assistantEnabled"
    v-model="mobileAssistantOpen"
    maximized
    no-backdrop-dismiss
    class="d-mobile-assistant-dialog"
  >
    <div
      class="d-mobile-assistant-dialog__panel-shell"
      @click.stop
      @mousedown.stop
      @touchstart.stop
    >
      <d-assistant-panel
        class="d-mobile-assistant-panel"
        :context-title="currentPageTitle"
        :markdown-url="currentMarkdownUrl"
        @close="closeAssistant"
      />
    </div>
  </q-dialog>
  <d-page-changelog
    v-if="showChangelog && changelogMounted"
    v-model="changelogOpen"
    :file-key="changelogFileKey"
    :fallback-file-key="changelogFallbackFileKey"
    :page-title="currentPageTitle"
  />
</q-page-container>
</template>

<style lang="sass">
#page-container
  padding-bottom: 0 !important
  // ? One source for the submenu's height: the bar and the page's first
  //   min-height (server-rendered, before the client measures) both read it
  --d-submenu-min-height: 36px

.content
  --d-page-content-padding-x: 15px
  --d-page-content-padding-bottom: calc(15px + var(--d-anchor-scroll-extra-bottom, 0px) + env(safe-area-inset-bottom, 0px))
  --d-footer-outlet-padding-x: var(--d-page-content-padding-x)
  --d-footer-outlet-padding-bottom: var(--d-page-content-padding-bottom)
  min-height: var(--d-page-min-height, calc(100vh - 86px))
  max-width: 100%
  box-sizing: border-box

.content:not(.no-padding)
  padding: var(--d-page-content-padding-x)
  padding-bottom: var(--d-page-content-padding-bottom)

#page
  min-height: var(--d-page-min-height, calc(100vh - 86px)) !important

.d-back-to-top
  position: fixed
  right: var(--d-back-to-top-right, 24px)
  bottom: calc(24px + env(safe-area-inset-bottom, 0px))
  width: 58px
  height: 58px
  z-index: 1200
  filter: drop-shadow(0 8px 18px rgba(0,0,0,0.2))

  .d-back-to-top__progress,
  .d-back-to-top__button
    position: absolute
    inset: 0

  .d-back-to-top__button
    margin: auto
    width: 40px
    height: 40px

.d-mobile-assistant-dialog
  .q-dialog__inner
    padding: 0
    align-items: stretch
    justify-content: stretch

  &__panel-shell
    width: 100vw
    max-width: 100vw
    height: 100dvh
    max-height: 100dvh

  .d-mobile-assistant-panel
    width: 100vw
    max-width: 100vw
    height: 100dvh
    max-height: 100dvh
    margin: 0

// ! Mobile ToC glass — shared by the base panel and its sponsored variant
$d-mobile-toc-dim: 0.8
$d-mobile-toc-bg-alpha: 0.88
$d-mobile-toc-bg-alpha-dark: 0.9
$d-mobile-toc-shadow-alpha: 0.22

.d-mobile-anchor-dialog
  .q-dialog__inner
    padding: 0
    align-items: stretch
    justify-content: flex-end

  .q-dialog__backdrop
    background: rgba(15, 23, 42, 0.24)

  &__panel
    width: min(100vw, 340px)
    max-width: 100vw
    height: 100%
    max-height: 100dvh
    padding-top: env(safe-area-inset-top, 0px)
    padding-bottom: env(safe-area-inset-bottom, 0px)
    background: rgba(248, 250, 252, $d-mobile-toc-bg-alpha)
    backdrop-filter: blur(18px)
    -webkit-backdrop-filter: blur(18px)
    overflow: auto
    box-shadow: -16px 0 40px rgba(15, 23, 42, $d-mobile-toc-shadow-alpha)

.d-mobile-anchor-dialog__panel
  opacity: $d-mobile-toc-dim
body.body--dark
  .d-mobile-anchor-dialog__panel
    background: rgba(15, 23, 42, $d-mobile-toc-bg-alpha-dark)

// ? With sponsors the panel stays opaque and only the tree keeps the dim, so
//   logos render at full strength — the glass alphas absorb the dim instead
.d-mobile-anchor-dialog .d-mobile-anchor-dialog__panel--sponsored
  opacity: 1
  background: rgba(248, 250, 252, $d-mobile-toc-bg-alpha * $d-mobile-toc-dim)
  box-shadow: -16px 0 40px rgba(15, 23, 42, $d-mobile-toc-shadow-alpha * $d-mobile-toc-dim)

  .d-mobile-anchor-dialog__tree
    opacity: $d-mobile-toc-dim

body.body--dark .d-mobile-anchor-dialog .d-mobile-anchor-dialog__panel--sponsored
  background: rgba(15, 23, 42, $d-mobile-toc-bg-alpha-dark * $d-mobile-toc-dim)

#scroll-container
  width: 100%
  max-width: 1200px
  margin: auto

#page-container.d-page-layout--fullwidth-content
  #scroll-container,
  #d-page-meta
    max-width: none

  #d-page-meta > .row,
  #d-page-meta > #d-page-nav
    padding-left: 15px
    padding-right: 15px
    box-sizing: border-box

#submenu
  min-height: var(--d-submenu-min-height)
  position: sticky
  top: var(--d-header-height, 111px)
  z-index: 100
  padding: 0
  box-shadow: 0 2px 4px -1px rgba(0,0,0,0.2), 0 4px 5px rgba(0,0,0,0.14), 0 1px 6px rgba(0,0,0,0.12)
  overflow: visible

  .d-submenu__content
    width: calc(100% - 30px)
    max-width: 1200px
    min-height: inherit
    margin: 0 auto
    display: flex
    align-items: center
    align-self: stretch

  .d-submenu__actions
    display: inline-flex
    align-items: stretch
    flex: 0 0 auto
    align-self: stretch

  .d-submenu__toggle
    flex: 0 0 auto
    align-self: stretch
    min-height: inherit
    border-radius: 0
    margin-right: 0

    &.active
      background: rgba(255, 255, 255, 0.16)

  .on-left
    margin-right: 5px
  .toolbar-container
    overflow: visible

.d-right-rail-drawer
  .q-drawer__content
    overflow: hidden

.d-right-rail
  height: 100%
  display: flex
  min-width: 0
  overflow: hidden

  &__toc
    height: 100%
    min-width: 0
    overflow: hidden

  &__toc-scroll
    width: 100%
    height: 100%

  &__assistant
    height: 100%
    min-width: 320px
    flex: 0 0 auto
    padding: 0
  .q-btn-group
    box-shadow: none
    // ? icons-only below the desktop breakpoint — media query on purpose:
    //   it holds from the very first (server-rendered) paint
    @media (max-width: 1023px)
      .q-btn-inner
        div
          display: none
  .q-btn-inner
    .q-icon
      margin: 0
    div
      &:not(.focus-helper)
        margin-left: 6px

// ? Media query (not a JS class binding): the mobile submenu styling must
//   hold from the server-rendered first paint — $q.screen breakpoints only
//   settle after Screen measures, shifting the bar (CLS)
@media (max-width: 1023px)
  #page-container
    --d-submenu-min-height: 40px

  #submenu
    .d-submenu__content
      width: 100%
      max-width: none
      margin: 0
      align-items: stretch

    .toolbar-container
      display: flex
      align-items: stretch

    .q-btn-group
      align-self: stretch
      box-shadow: none

      .q-btn
        height: auto

    .d-submenu__toggle
      margin-right: 0
      padding-right: 12px

#submenu a,
#submenu button
  border-radius: 0
  padding: 6px 12px

// * Coloring
// Light
body.body--light
  #submenu a.active,
  #submenu button.active
    background-color: #fff !important
    color: #000
    box-shadow: 0 10px 0 0 #fff
// Dark
body.body--dark
  #submenu a.active,
  #submenu button.active
    background-color: var(--q-dark-page) !important
    color: #fff
    box-shadow: 0 10px 0 0 var(--q-dark-page)

body.mobile.body--dark
  .q-drawer--right
    background: rgba(18, 0, 0, 0.7)
body.mobile
  .q-drawer--right
    background: rgba(255, 255, 255, 0.7)

body.body--light
  .d-back-to-top__progress
    color: var(--q-primary)

body.body--dark
  .d-back-to-top__progress
    color: #58d1a8
</style>
