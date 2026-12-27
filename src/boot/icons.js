import { boot } from 'quasar/wrappers'

import iconMap from 'virtual:docsector-icons'

/**
 * Resolve dynamic material icon names (from configs and markdown blocks) to
 * the tree-shaken external SVG sprite (`svguse:/assets/icons.<hash>.svg#<name>`)
 * emitted at build time — no icon webfont and no inline `<path>` repetition in
 * prerendered SSR HTML. Quasar's own component icons come from `svg-material-icons`.
 */
export default boot(({ app }) => {
  const $q = app.config.globalProperties.$q

  $q.iconMapFn = (iconName) => {
    if (typeof iconName === 'string' && Object.prototype.hasOwnProperty.call(iconMap, iconName)) {
      const icon = iconMap[iconName]
      if (typeof icon === 'string' && icon.length > 0) {
        return { icon }
      }
    }

    // ? Only a plain name can be missing from the sprite: SVG paths and prefixed
    //   icons (`img:`, `svguse:`, …) are drawn by Quasar itself
    if (import.meta.env.QUASAR_DEV && /^\w+$/.test(iconName)) {
      console.warn(`[docsector] Unknown icon name: "${iconName}" — add it to docsector.config.js icons.include`)
    }
  }
})
