<script setup>
import { computed, onMounted, onUpdated } from 'vue'
import { useRoute } from 'vue-router'
import { useStore } from 'vuex'
import { useI18n } from "vue-i18n";

import { versions } from 'virtual:docsector-books'
import useNavigator from '../composables/useNavigator'
import { pageTitleI18nPath } from '../i18n/path'
import { describe as describePageStatus, latest as latestReleased } from './page-version-status.js'

const props = defineProps({
  id: {
    type: Number,
    required: true
  }
})

const route = useRoute()
const store = useStore()
const { register, navigate } = useNavigator()
const { t } = useI18n()

const heading = computed(() => {
  const base = store.state.i18n.base
  const absolute = store.state.i18n.absolute

  let h = ''
  if (base && absolute) {
    h = t(pageTitleI18nPath(base))
  }

  return h
})

// ? Latest released docs version: the chips compare each page against it
const released = latestReleased(versions)

// @ The chip the page earns from its release facts (or its manual draft/empty status)
const pageStatus = computed(() => {
  const chip = describePageStatus(route.meta, released)

  return chip === null
    ? null
    : { ...chip, label: t(chip.label), tooltip: t(chip.tooltip, { version: chip.version }) }
})

onMounted(() => {
  register(props.id)
})

onUpdated(() => {
  register(props.id)
})
</script>

<template>
<h1 :id="id" class="d-h1" @click="navigate(id)">
  <span v-html="heading"></span><template v-if="pageStatus">{{ ' ' }}<q-badge
    class="d-h1__status"
    align="middle"
    :text-color="pageStatus.textColor"
    :color="pageStatus.color"
    :label="pageStatus.label"
  >
    <q-tooltip :hide-delay="3">{{ pageStatus.tooltip }}</q-tooltip>
  </q-badge></template>
</h1>
</template>
