/**
 * Docsector Reader — the src-ssr/ folder of a site.
 */

import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// sha256 of the src-ssr/ files every v4 release scaffolded
const V4_SSR_SCAFFOLD_HASHES = Object.freeze({
  'server.js': 'e57269107bb41424fdfd8eb1e00403ff04f4c956a4116dc604d8797f6034f507',
  'middlewares/render.js': 'a2d881be126d49aefef4e87dd976431d134c14f97f9736c94e34b181db5bc070'
})

/**
 * Quasar's SSR mode requires a src-ssr/ dir in the project — scaffold the
 * reader's minimal webserver surface there when the consumer has none.
 */
export function ensureSsrScaffold ({ projectRoot, packageRoot }) {
  const sourceDir = resolve(packageRoot, 'src-ssr')
  const targetDir = resolve(projectRoot, 'src-ssr')

  if (!existsSync(targetDir)) {
    cpSync(sourceDir, targetDir, { recursive: true })
    console.log('\x1b[36m[docsector]\x1b[0m Scaffolded src-ssr/ (Quasar SSR webserver surface — build-only, never deployed)')
  } else if (targetDir !== sourceDir) {
    // @@ A folder left by v4: renew the files still as v4 wrote them, keep the rest
    for (const [file, v4Hash] of Object.entries(V4_SSR_SCAFFOLD_HASHES)) {
      const target = resolve(targetDir, file)
      if (!existsSync(target)) continue
      if (createHash('sha256').update(readFileSync(target)).digest('hex') !== v4Hash) continue

      cpSync(resolve(sourceDir, file), target)
      console.log(`\x1b[36m[docsector]\x1b[0m Renewed src-ssr/${file} (written by docsector v4)`)
    }

    if (!existsSync(resolve(targetDir, 'package.json'))) {
      cpSync(resolve(sourceDir, 'package.json'), resolve(targetDir, 'package.json'))
    }
  }

  // ! Quasar runs a package install in src-ssr/ when it has no node_modules, and
  //   writes a package.json with a webserver when it has none. The engine only
  //   renders, so it needs neither: nothing is downloaded during a build.
  mkdirSync(resolve(targetDir, 'node_modules'), { recursive: true })
}
