<template>
<q-page-container>
  <q-page class="row" padding>
    <q-scroll-area class="content col text-center">
      <p>
        <img src="/sad.svg" alt="404 illustration" style="width:30vw;max-width:150px;" />
      </p>
      <p class="text-faded">Sorry, nothing here...
        <strong>(404)</strong>
      </p>
      <q-btn color="secondary" style="width:200px;" :to="homePath">Go home</q-btn>
      <d-footer-outlet />
    </q-scroll-area>
  </q-page>
</q-page-container>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import docsectorConfig from 'docsector.config.js'

import DFooterOutlet from 'components/DFooterOutlet.vue'
import { localizePath, normalizeLocaleRouting } from '../i18n/routing'

const { locale } = useI18n()
const localeRouting = normalizeLocaleRouting(docsectorConfig)
const homePath = computed(() => localizePath('/', locale.value, localeRouting))
</script>
