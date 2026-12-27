/* eslint-env node */

import { configure, createQuasarConfig } from './src/quasar.factory.js'

export default configure((/* ctx */) => {
  return createQuasarConfig({
    projectRoot: import.meta.dirname
  })
})
