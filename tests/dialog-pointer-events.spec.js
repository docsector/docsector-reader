import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as sass from 'sass'
import { parse as parseSFC } from 'vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

const engine = fileURLToPath(new URL('../src/', import.meta.url))

// @@ The elements each `<q-dialog>` of a component wraps directly
const collectPanels = (node, panels = []) => {
  for (const child of node.children ?? []) {
    if (child.tag === 'q-dialog') panels.push(...child.children.filter(({ type }) => type === 1))
    collectPanels(child, panels)
  }
  return panels
}

const classOf = (element) => element.props.find(({ name }) => name === 'class')?.value?.content.split(/\s+/)[0]

describe('dialog panels', () => {
  it('receive touches and clicks', () => {
    const panels = []

    for (const file of readdirSync(engine, { recursive: true }).filter(name => name.endsWith('.vue'))) {
      const { descriptor } = parseSFC(readFileSync(join(engine, file), 'utf-8'))
      if (!descriptor.template?.content.includes('<q-dialog')) continue

      for (const panel of collectPanels(descriptor.template.ast)) panels.push({ file, panel, styles: descriptor.styles })
    }
    expect(panels.length).toBeGreaterThanOrEqual(5)

    // ? Quasar turns pointer events back on for a direct `div` only (its own components
    //   render one). On any other element the panel looks right and is dead:
    //   it does not scroll, no link opens and every click closes it.
    for (const { file, panel, styles } of panels.filter(({ panel }) => panel.tag !== 'div' && !panel.tag.startsWith('q-'))) {
      const css = styles.map(({ content, lang }) => sass.compileString(content, { syntax: lang === 'sass' ? 'indented' : 'scss' }).css).join('\n')
      const rule = css.match(new RegExp(`(?:^|\\n)\\.${classOf(panel)} \\{([^}]*)\\}`))?.[1] ?? ''
      expect(rule, `${file}: <${panel.tag}>`).toMatch(/pointer-events: (?:auto|all);/)
    }
  })
})
