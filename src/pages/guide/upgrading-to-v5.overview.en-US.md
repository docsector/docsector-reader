# Upgrading to v5

## Overview

Version 5 moves the engine to the current major versions of Quasar's build tool, vue-i18n and vue-router. Your pages and your books stay as they are, and most sites only edit `package.json`.

## 1. Check Node.js

Version 5 runs on **Node.js 22.22 or newer in the 22 line**, or on **Node.js 24**. Node.js 18 and 20 are no longer supported.

```bash
node --version
```

Set the same version where the site is built: in your CI, and in the hosting panel or its version file (`.nvmrc`, `NODE_VERSION`).

## 2. Update `package.json`

Change these versions:

| Package | v4 | v5 |
|---|---|---|
| `@docsector/docsector-reader` | `^4.0.0` | `^5.0.0` |
| `quasar` | `^2.16.6` | `^2.32.2` |
| `vue` | `^3.5.13` | `^3.5.34` |
| `vue-i18n` | `^9.0.0` | `^11.7.1` |
| `vue-router` | `^4.0.0` | `^5.7.7` |
| `@quasar/cli` (only if listed) | `^2.5.0` | `^5.0.10` |

If the file has an `engines.node` field, raise it too:

```json
"engines": {
  "node": "^24 || ^22.22.0"
}
```

> [!TIP]
> `@quasar/cli` comes with Docsector Reader. If your site lists it only to run `docsector`, you can remove it.

Then install again from a clean folder:

```bash
rm -rf node_modules package-lock.json
npm install
```

## 3. Update your own code

Skip this step if the command below prints nothing. It searches the Vue components, boot files and scripts that you wrote inside `src/`, and your configuration:

```bash
grep -rn "process\.env" src docsector.config.js
```

The build tool no longer fills `process.env` in browser code. In your Vue components and boot files, replace the values it used to provide:

| v4 | v5 |
|---|---|
| `process.env.DEV` | `import.meta.env.QUASAR_DEV` |
| `process.env.PROD` | `import.meta.env.QUASAR_PROD` |
| `process.env.CLIENT` | `import.meta.env.QUASAR_CLIENT` |
| `process.env.SERVER` | `import.meta.env.QUASAR_SERVER` |
| `process.env.MODE` | `import.meta.env.QUASAR_MODE` |

> [!WARNING]
> Do not use `import.meta.env` in `docsector.config.js` or in the page registries (`src/pages/*.index.js` and `*.book.js`). Node.js loads these files too, and the build stops with an error or loses its settings. Write the value in the file.

`quasar.config.js` and the files in `functions/` do not run in the browser, so `process.env` keeps working there.

### Variables of a `.env` file

v5 no longer copies the values of a `.env` file into `process.env`, neither in the browser nor in Node.js.

- **In `docsector.config.js` and the page registries** — write the values in the file. In the browser, `process.env.SITE_NAME` is `undefined`. `docsector dev` and `docsector build` warn when `docsector.config.js` mentions `process.env`.
- **In your own components** — rename the variable with the `QCLI_` prefix and read it from `import.meta.env`: `SITE_NAME` becomes `QCLI_SITE_NAME`, read as `import.meta.env.QCLI_SITE_NAME`. It becomes public, so never do this with a secret.
- **In `quasar.config.js` and in build variables such as `GITHUB_TOKEN`** — set the variable in the terminal, in the CI or in the hosting panel.

### vue-i18n and vue-router

If your components call one of them directly, read their own guides: [vue-i18n 10](https://vue-i18n.intlify.dev/guide/migration/breaking10), [vue-i18n 11](https://vue-i18n.intlify.dev/guide/migration/breaking11) and [vue-router 5](https://router.vuejs.org/guide/migration/v4-to-v5.html).

## 4. Build and check

```bash
npx docsector build
npx docsector serve
```

Open the site and visit a few pages in each language.

## What changes by itself

- **`src-ssr/`** — sites with `ssr.enabled` have this folder, written by the build. The first v5 build renews the files that are still as v4 wrote them. If you edited `src-ssr/server.js` or `src-ssr/middlewares/render.js`, your copy is kept: change its import from `#q-app/wrappers` to `#q-app` yourself, or delete the folder and build again to get the new one.
- **`quasar.config.js`** — the file written by v4 keeps working. New sites import `configure` from the engine, which you can also do:

```javascript
import { configure, createQuasarConfig } from '@docsector/docsector-reader/quasar-factory'
```

- **Diagrams and formulas** — they look the same. Mermaid stays on version 11.

## Reference

### Requirements

| Requirement | v4 | v5 |
|---|---|---|
| Node.js | 18, 20 or 22 | 22.22+ or 24 |
| `@quasar/app-vite` (installed by the engine) | 2 | 3 |
| Browsers | Chrome 115, Firefox 115, Safari 14 | the same |
