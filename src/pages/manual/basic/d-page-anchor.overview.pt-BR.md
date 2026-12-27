## Visão Geral

Índice da Página é a **árvore de navegação lateral direita** que lista os títulos da página atual.

Na implementação, esse comportamento é sustentado por `DPageAnchor`.

## Como Funciona

1. `DPageSection` tokeniza a subpágina atual e reconstrói a árvore de títulos na ordem do conteúdo
2. `DPageAnchor` lê o getter `page/nodes` para renderizar a árvore
3. Quando o usuário faz scroll, o observador de scroll no `DPage` atualiza a âncora selecionada
4. Clicar em um nó da árvore navega até o título correspondente

## Integração com Store

A implementação interage com estes estados/getters da store:

- `page/nodes` — A estrutura em árvore dos títulos
- `page/nodesExpanded` — Quais nós da árvore estão expandidos
- `page/anchor` — ID do título atualmente selecionado
- `layout/metaToggle` — Controla visibilidade do drawer

## Renderização da Árvore

Usa o componente `QTree` do Quasar com `default-expand-all`. A chave do nó é o `id` do título, e o label é o texto do título. Tokens H2 viram entradas de primeiro nível, e tokens H3 ficam aninhados no H2 anterior mais próximo.

O nó raiz (do DH1) mostra o título da página do i18n quando nenhum label é definido:

```html
<template v-slot:default-header="props">
  <b v-if="props.node.label">
    &#123;&#123; props.node.label &#125;&#125;
  </b>
  <b v-else>
    &#123;&#123; $t('_.' + $store.state.i18n.base + '._') &#125;&#125;
  </b>
</template>
```

## Sincronização de Scroll

Quando o usuário faz scroll no conteúdo da página, o observador de scroll do `DPage` chama `useNavigator().scrolling()`, que seleciona o último heading registrado que cruzou o limite superior da área de conteúdo. Âncoras ausentes ou obsoletas são ignoradas para manter o índice sincronizado com a seção realmente visível, sem saltar adiante.

## Ciclo de Vida

- **onMounted** — Habilita toggle de meta, inicia rastreamento de scroll após 1s de delay, ancora no hash da URL se presente
- **onBeforeUnmount** — Limpa timers locais e desabilita o toggle do drawer meta sem apagar o estado do índice da página durante desmontagens responsivas da UI

## Patrocinadores

Quando os [Patrocinadores](/manual/basic/sponsors/overview/) estão ativos, os logos ficam logo abaixo da árvore, na mesma coluna, e seguem a visibilidade dela.

## Histórico da Página

Ao lado do botão de alternância do Índice da Página (`account_tree`) na barra de submenu fica o botão **Histórico da página** (`history`). Ao clicar, abre um painel lateral direito com o histórico de commits Git do arquivo Markdown localizado da página atual (data, resumo do commit, autor e links diretos para o commit no GitHub quando `github.repo` ou `github.editBaseUrl` está configurado).

No build, o Docsector extrai o histórico de commits das páginas publicadas em `src/pages/` em uma única passagem `git log -M --first-parent --relative` (acompanhando renomeações de arquivos e funcionando em subdiretórios de monorepo) e gera manifestos compactos e deduplicados por idioma (`page-history.<lang>.json`), carregados sob demanda apenas quando o leitor abre o painel — mantendo o bundle inicial intacto. Em clones rasos onde o unshallow falha, o painel informa o histórico parcial e oferece um link direto para o histórico completo do arquivo no GitHub.

O Histórico da Página ativa automaticamente sempre que `github.repo` ou `github.editBaseUrl` estiver configurado (evitando que repositórios privados sem configuração GitHub publiquem metadados de commits sem querer). Sobrescreva via `pageHistory` em `docsector.config.js`:

```javascript
pageHistory: &#123;
  enabled: true,    // ativo automaticamente com github.repo / editBaseUrl; defina true/false para forçar
  maxCommits: 50    // máximo de commits retidos por arquivo de página (0 = ilimitado)
&#125;
```

## Estilização

A árvore usa a estilização padrão de árvore do Quasar com cores customizadas para modos claro/escuro. Nós selecionados recebem fundo com a cor primária. O texto dos títulos é exibido em negrito a 15px.
