import { readFileSync } from 'node:fs'

import { compileString } from 'sass'
import { parse } from 'vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

import { countRenderedCodeLines } from '../src/components/source-code-lines.js'

describe('source-code-lines', () => {
  it('counts every visible line when the source has no trailing newline', () => {
    expect(countRenderedCodeLines('line 1\nline 2\nline 3')).toBe(3)
  })

  it('ignores a single terminal newline that does not render as an extra code line', () => {
    expect(countRenderedCodeLines('line 1\nline 2\n')).toBe(2)
  })

  it('keeps intentional trailing blank lines beyond the terminal break', () => {
    expect(countRenderedCodeLines('line 1\n\n')).toBe(2)
  })

  it('normalizes CRLF source files before counting visible lines', () => {
    expect(countRenderedCodeLines('line 1\r\nline 2\r\nline 3')).toBe(3)
  })

  it('counts a single blank line as one rendered line', () => {
    expect(countRenderedCodeLines('\n')).toBe(1)
  })
})

describe('code font sizing', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf-8')

  it('scales inline code relative to the surrounding text', () => {
    const css = compileString(read('../src/css/app.sass'), { syntax: 'indented', style: 'compressed' }).css

    expect(css).toMatch(/\.content code:not\(pre>code\)\{[^}]*font-size:\.?85em/)
  })

  it('scales code blocks proportionally with locked line heights on desktop and mobile', () => {
    const { descriptor } = parse(read('../src/components/DBlockSourceCode.vue'))
    const css = compileString(descriptor.styles[0].content, { syntax: 'indented', style: 'compressed' }).css

    expect(css).toMatch(/\.source-code \.code\{[^}]*--d-code-line-height:\s*1\.46em[^}]*font-size:\.?9em[^}]*text-size-adjust:100%/)
    expect(css).toMatch(/\.source-code \.code \.lines\{[^}]*line-height:var\(--d-code-line-height\)/)
    expect(css).toMatch(/\.source-code \.code \.lines a\{[^}]*min-height:var\(--d-code-line-height\)/)
    expect(css).not.toMatch(/\.source-code \.code \.lines a\{[^}]*font-size:90%/)
    expect(css).toMatch(/\.source-code \.code \.lines a>span\{[^}]*font-size:90%\s*!important/)
    expect(css).toMatch(/\.source-code \.code pre\{[^}]*font-size:1em[^}]*line-height:var\(--d-code-line-height\)/)
    expect(css).toMatch(/\.source-code \.code pre>code\{[^}]*font-size:1em/)
    expect(css).toMatch(/@media\(max-width:\s*600px\)\{\.source-code \.code\{font-size:\.?82em\}\}/)
  })
})