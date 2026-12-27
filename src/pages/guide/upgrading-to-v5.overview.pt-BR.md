# Atualizando para a v5

## Visão Geral

A versão 5 leva o motor para as versões maiores atuais da ferramenta de build do Quasar, do vue-i18n e do vue-router. Suas páginas e seus livros continuam como estão, e a maioria dos sites só edita o `package.json`.

## 1. Confira o Node.js

A versão 5 roda no **Node.js 22.22 ou mais novo da linha 22**, ou no **Node.js 24**. O Node.js 18 e o 20 deixaram de ser suportados.

```bash
node --version
```

Use a mesma versão onde o site é gerado: no seu CI e no painel da hospedagem, ou no arquivo de versão dela (`.nvmrc`, `NODE_VERSION`).

## 2. Atualize o `package.json`

Troque estas versões:

| Pacote | v4 | v5 |
|---|---|---|
| `@docsector/docsector-reader` | `^4.0.0` | `^5.0.0` |
| `quasar` | `^2.16.6` | `^2.32.2` |
| `vue` | `^3.5.13` | `^3.5.34` |
| `vue-i18n` | `^9.0.0` | `^11.7.1` |
| `vue-router` | `^4.0.0` | `^5.7.7` |
| `@quasar/cli` (só se estiver listado) | `^2.5.0` | `^5.0.10` |

Se o arquivo tiver o campo `engines.node`, suba também:

```json
"engines": {
  "node": "^24 || ^22.22.0"
}
```

> [!TIP]
> O `@quasar/cli` já vem com o Docsector Reader. Se o seu site o lista só para rodar o `docsector`, você pode remover.

Depois instale de novo, com a pasta limpa:

```bash
rm -rf node_modules package-lock.json
npm install
```

## 3. Atualize o seu próprio código

Pule este passo se o comando abaixo não mostrar nada. Ele procura nos componentes Vue, nos arquivos de boot e nos scripts que você escreveu dentro de `src/`, e na sua configuração:

```bash
grep -rn "process\.env" src docsector.config.js
```

A ferramenta de build não preenche mais o `process.env` no código do navegador. Nos seus componentes Vue e arquivos de boot, troque os valores que ela fornecia:

| v4 | v5 |
|---|---|
| `process.env.DEV` | `import.meta.env.QUASAR_DEV` |
| `process.env.PROD` | `import.meta.env.QUASAR_PROD` |
| `process.env.CLIENT` | `import.meta.env.QUASAR_CLIENT` |
| `process.env.SERVER` | `import.meta.env.QUASAR_SERVER` |
| `process.env.MODE` | `import.meta.env.QUASAR_MODE` |

> [!WARNING]
> Não use `import.meta.env` no `docsector.config.js` nem nos registros de páginas (`src/pages/*.index.js` e `*.book.js`). O Node.js também carrega esses arquivos, e o build para com erro ou perde as configurações. Escreva o valor no arquivo.

O `quasar.config.js` e os arquivos de `functions/` não rodam no navegador, então o `process.env` continua funcionando neles.

### Variáveis de um arquivo `.env`

A v5 não copia mais os valores de um arquivo `.env` para o `process.env`, nem no navegador nem no Node.js.

- **No `docsector.config.js` e nos registros de páginas** — escreva os valores no arquivo. No navegador, `process.env.SITE_NAME` é `undefined`. O `docsector dev` e o `docsector build` avisam quando o `docsector.config.js` menciona `process.env`.
- **Nos seus componentes** — renomeie a variável com o prefixo `QCLI_` e leia de `import.meta.env`: `SITE_NAME` vira `QCLI_SITE_NAME`, lida como `import.meta.env.QCLI_SITE_NAME`. Ela fica pública, então nunca faça isso com um segredo.
- **No `quasar.config.js` e em variáveis do build, como `GITHUB_TOKEN`** — defina a variável no terminal, no CI ou no painel da hospedagem.

### vue-i18n e vue-router

Se os seus componentes chamam um deles diretamente, leia os guias deles: [vue-i18n 10](https://vue-i18n.intlify.dev/guide/migration/breaking10), [vue-i18n 11](https://vue-i18n.intlify.dev/guide/migration/breaking11) e [vue-router 5](https://router.vuejs.org/guide/migration/v4-to-v5.html).

## 4. Gere e confira

```bash
npx docsector build
npx docsector serve
```

Abra o site e visite algumas páginas em cada idioma.

## O que muda sozinho

- **`src-ssr/`** — sites com `ssr.enabled` têm esta pasta, escrita pelo build. O primeiro build da v5 renova os arquivos que continuam como a v4 os escreveu. Se você editou `src-ssr/server.js` ou `src-ssr/middlewares/render.js`, a sua cópia é mantida: troque o import de `#q-app/wrappers` para `#q-app`, ou apague a pasta e gere de novo para receber a nova.
- **`quasar.config.js`** — o arquivo escrito pela v4 continua funcionando. Sites novos importam `configure` do motor, e você pode fazer o mesmo:

```javascript
import { configure, createQuasarConfig } from '@docsector/docsector-reader/quasar-factory'
```

- **Diagramas e fórmulas** — continuam com a mesma aparência. O Mermaid permanece na versão 11.

## Referência

### Requisitos

| Requisito | v4 | v5 |
|---|---|---|
| Node.js | 18, 20 ou 22 | 22.22+ ou 24 |
| `@quasar/app-vite` (instalado pelo motor) | 2 | 3 |
| Navegadores | Chrome 115, Firefox 115, Safari 14 | os mesmos |
