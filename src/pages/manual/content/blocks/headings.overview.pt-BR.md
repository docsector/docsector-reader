## Visão Geral

Títulos organizam o fluxo da leitura e alimentam o índice lateral da página.

No Docsector, cada heading escrito no corpo do Markdown vira uma âncora navegável automaticamente usando slug compatível com GitHub, mantendo hash da URL e ToC sincronizados.

## Níveis de Markdown

| Markdown | HTML | Uso típico |
|----------|------|------------|
| `#` | `<h1>` | Título da página gerado a partir dos metadados |
| `##` | `<h2>` | Seções principais |
| `###` | `<h3>` | Sub-seções |
| `####` | `<h4>` | Seções de detalhe |
| `#####` | `<h5>` | Divisões menores |
| `######` | `<h6>` | Divisões bem pequenas |

## Notas de Autoria

- No conteúdo da página, o primeiro heading costuma ser `##`, porque o título principal já é resolvido automaticamente.
- Sempre que possível, mantenha a hierarquia em ordem. Pular níveis deixa o ToC mais difícil de ler.
- Use títulos para quebrar páginas longas em partes que possam ser linkadas, revisitadas e referenciadas por um Table of Contents padrão de Markdown.

## O Que o Docsector Faz

- Registra os headings como âncoras no ToC da página
- Usa slugs compatíveis com GitHub nos hashes dos headings
- Mantém os hashes de navegação alinhados ao heading selecionado
- Monta a árvore de seções automaticamente a partir da estrutura do Markdown
- Avalia chips opcionais de versão inline (`em breve`, `novo`, `atualizado`, `atualizando`, `rascunho`) em `h2`–`h6` mantendo slugs e rótulos do ToC limpos

## Chips de Versão em Seções

Qualquer título do corpo (`h2`–`h6`) pode declarar metadados de versão ao final da linha usando a sintaxe `:attr;` do Docsector:

| Atributo | Finalidade |
|---|---|
| `:version="vX.Y.Z";` | Release que introduziu a seção (`em breve` antes do lançamento, `novo` durante sua minor) |
| `:updated="vX.Y.Z";` | Um ou mais releases separados por vírgula que atualizaram a seção (`atualizando` / `atualizado`) |
| `:status="draft";` | Status manual explícito (`draft`, `empty` ou o legado `new`) |

Tanto blocos combinados (`:version="v1.5.0" updated="v1.6.0";`) quanto repetidos (`:version="v1.5.0"; :updated="v1.6.0";`) são aceitos. O Docsector remove o bloco de atributos antes de gerar o slug da âncora e o rótulo do Índice da Página, e ignora dois-pontos em texto corrido ou código inline.

```markdown
## Respostas em streaming :version="v2.2.0";

### Retry backoff :updated="v2.1.0, v2.2.0";

#### Hooks experimentais :status="draft";
```

## Exemplo em Markdown

```markdown
## Instalação

Introdução curta.

### Variáveis de ambiente

Detalhes extras de setup.

#### Flags opcionais

Notas para leitores avançados.
```
