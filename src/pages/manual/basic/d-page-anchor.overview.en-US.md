## Overview

Table of Contents is the **right-side navigation tree** that lists the headings of the current page.

Under the hood, this behavior is powered by `DPageAnchor`.

## How It Works

1. `DPageSection` tokenizes the current subpage and rebuilds the heading tree in source order
2. `DPageAnchor` reads the `page/nodes` getter to render the tree
3. When the user scrolls, the scroll observer in `DPage` updates the selected anchor
4. Clicking a tree node navigates to the corresponding heading

## Store Integration

The implementation interacts with these store state/getters:

- `page/nodes` — The tree structure of headings
- `page/nodesExpanded` — Which tree nodes are expanded
- `page/anchor` — Currently selected heading ID
- `layout/metaToggle` — Controls drawer visibility

## Tree Rendering

Uses Quasar's `QTree` component with `default-expand-all`. The node key is the heading `id`, and the label is the heading text. H2 tokens become top-level tree entries, and H3 tokens nest under the nearest preceding H2.

The root node (from DH1) shows the page title from i18n when no label is set:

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

## Scroll Synchronization

When the user scrolls the page content, the `DPage` scroll observer calls `useNavigator().scrolling()`, which selects the last registered heading that crossed the content threshold. Missing or stale anchors are ignored so the table of contents stays in sync with the visible section instead of jumping ahead.

## Lifecycle

- **onMounted** — Enables meta toggle, starts scroll tracking after 1s delay, anchors to URL hash if present
- **onBeforeUnmount** — Clears local timers and disables the meta drawer toggle without clearing the page Table of Contents state during responsive UI unmounts

## Sponsors

When [Sponsors](/manual/basic/sponsors/overview/) are enabled, their logos sit right under the tree, in the same column, and follow its visibility.

## Page Changelog

Next to the Table of Contents toggle button (`account_tree`) in the page submenu bar sits the **Page Changelog** button (`history`). Clicking it opens a right-side slide-over panel listing the Git commit history for the current page's localized Markdown file (date, commit summary, author, and direct GitHub commit links when `github.repo` or `github.editBaseUrl` is configured).

At build time, Docsector extracts commit history for published pages under `src/pages/` in a single `git log -M --first-parent --relative` pass (following file renames and working inside monorepo subdirectories) and emits compact, deduplicated per-locale manifests (`page-history.<lang>.json`) that are fetched lazily only when a reader opens the drawer — keeping initial JS bundles untouched. On shallow clones where unshallowing fails, the panel notes the partial history and links directly to the file's full commit history on GitHub.

Page Changelog auto-enables whenever `github.repo` or `github.editBaseUrl` is configured (so private repositories without a GitHub config never publish commit metadata by accident). Override via `pageHistory` in `docsector.config.js`:

```javascript
pageHistory: &#123;
  enabled: true,    // auto-enabled when github.repo / editBaseUrl is set; set true/false to force
  maxCommits: 50    // max commits retained per page file (0 = unlimited)
&#125;
```

## Styling

The tree uses Quasar's default tree styling with custom colors for light/dark modes. Selected nodes get the primary color background. Heading text is displayed in bold at 15px.
