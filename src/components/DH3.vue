<script setup>
import { watch, onMounted, onUpdated } from 'vue'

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

const { register, index, navigate, selected } = useNavigator()
const headingStatus = useHeadingStatus(props)

watch(() => props.value, (val) => {
  selected.value = val
}, { immediate: true })

onMounted(() => {
  register(props.id)
  index(props.id, true)
})

onUpdated(() => {
  register(props.id)
  index(props.id, true)
})
</script>

<template>
<h3 :id="id" class="d-h3" @click="navigate(id)">
  <span v-html="value"></span><template v-if="headingStatus">{{ ' ' }}<q-badge
    class="d-heading__status"
    align="middle"
    :text-color="headingStatus.textColor"
    :color="headingStatus.color"
    :label="headingStatus.label"
  >
    <q-tooltip :hide-delay="3">{{ headingStatus.tooltip }}</q-tooltip>
  </q-badge></template>
</h3>
</template>
