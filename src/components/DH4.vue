<script setup>
import { watch } from 'vue'

import useHeadingStatus from '../composables/useHeadingStatus'
import useNavigator from '../composables/useNavigator'

const props = defineProps({
  id: {
    type: [String, Number],
    required: true
  },
  value: {
    type: String,
    required: true
  },
  version: {
    type: String,
    default: ''
  },
  updated: {
    type: [Array, String],
    default: null
  },
  status: {
    type: String,
    default: ''
  }
})

const { navigate, selected } = useNavigator()
const headingStatus = useHeadingStatus(props)

watch(() => props.value, (val) => {
  selected.value = val
}, { immediate: true })
</script>

<template>
<h4 :id="id" class="d-h4" @click="navigate(id)">
  <span v-html="value"></span><template v-if="headingStatus">{{ ' ' }}<q-badge
    class="d-heading__status"
    align="middle"
    :text-color="headingStatus.textColor"
    :color="headingStatus.color"
    :label="headingStatus.label"
  >
    <q-tooltip :hide-delay="3">{{ headingStatus.tooltip }}</q-tooltip>
  </q-badge></template>
</h4>
</template>
