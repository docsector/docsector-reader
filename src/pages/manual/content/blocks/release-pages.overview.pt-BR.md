## Visão Geral

O bloco Páginas do Release renderiza um cartão-resumo automático com as páginas da documentação adicionadas (`version`) ou atualizadas (`updated`) em um release futuro ou recém-lançado, completo com chips de versão dinâmicos (`em breve` / `novo` e `atualizando` / `atualizado`) e links localizados.

Como o cartão deriva os itens diretamente dos registros de páginas e de `branding.versions`, ele permanece sincronizado em todos os idiomas configurados sem manutenção manual.

## Uso Básico

Adicione a tag auto-fechada na página inicial ou em uma página de visão geral de release:

```html
<d-block-release-pages />
```

Quando `version` é omitido, o Docsector seleciona automaticamente a maior versão futura citada pela documentação atual (se houver), ou cai para a última versão lançada. Quando a versão futura é publicada, todos os chips e títulos mudam automaticamente de `em breve` / `atualizando` para `novo` / `atualizado`.

## Atributos

| Atributo | Tipo | Padrão | Descrição |
|---|---|---|---|
| `version` | `string` | Automático | Fixa um id de versão específico (ex.: `v1.6.0`) em vez de detectar automaticamente a próxima versão ou última minor |
| `title` | `string` | Localizado | Título customizado do cartão |
| `subtitle` | `string` | Localizado | Linha de resumo customizada abaixo do título |
| `books` | `string` | Todos os books | Lista de ids de books separados por vírgula (ex.: `guide,manual`) |
| `expanded` | `boolean` | Automático (`<= 12` aberto) | Força os grupos de books atualizados a iniciarem expandidos (`"true"`) ou recolhidos (`"false"`) |

## Comportamento de Layout

- **Cabeçalho** exibe a versão alvo, o badge de estado (`em desenvolvimento` / `publicada`) e os contadores de páginas novas e atualizadas.
- **Novas páginas** aparecem destacadas no topo do cartão para acesso imediato.
- **Páginas atualizadas** ficam agrupadas por book na ordem configurada do site dentro de seções recolhíveis, mantendo releases grandes fáceis de percorrer.
- Se nenhuma página corresponder ao release resolvido, o bloco não renderiza nada.
