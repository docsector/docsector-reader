## Demonstração

Veja como os títulos aparecem quando renderizados a partir do Markdown:

## Este é um H2

### Este é um H3

#### Este é um H4

##### Este é um H5

###### Este é um H6

### Seção com chip de versão :status="new";

#### Seção de detalhe em rascunho :status="draft";

Cada título acima cria uma âncora na árvore de ToC à direita. Clique em qualquer título para navegar diretamente até ele. Note como o hash da URL atualiza e a árvore de ToC destaca o título selecionado sem carregar atributos brutos de versão.

## Uso no Markdown

Simplesmente use a sintaxe padrão de heading Markdown nos seus arquivos de conteúdo `.md`:

```
## Seção Principal
Conteúdo aqui...

### Sub-Seção
Mais conteúdo...

#### Detalhe
Ainda mais conteúdo...
```

O Docsector mapeia cada nível de heading para a marcação semântica correta e para a entrada correspondente no ToC.
