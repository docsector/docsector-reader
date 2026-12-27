## Overview

The Release Pages block renders an automatic summary card of documentation pages added (`version`) or updated (`updated`) for an upcoming or released version, complete with live version chips (`soon` / `new` and `updating` / `updated`) and localized links.

Because the card derives its items directly from the page registries and `branding.versions`, it stays in sync across all configured locales with zero manual maintenance.

## Basic Usage

Place the self-closing block on a homepage or release overview page:

```html
<d-block-release-pages />
```

When `version` is omitted, Docsector automatically selects the highest upcoming version named by the current docs (if any), and otherwise falls back to the latest released docs version. When the upcoming version is released, all chips and headings automatically flip from `soon` / `updating` to `new` / `updated`.

## Attributes

| Attribute | Type | Default | Description |
|---|---|---|---|
| `version` | `string` | Auto | Pin a specific version id (e.g. `v1.6.0`) instead of auto-detecting the active upcoming or latest minor |
| `title` | `string` | Localized | Custom card heading |
| `subtitle` | `string` | Localized | Custom summary line under the heading |
| `books` | `string` | All books | Comma-separated list of book ids to include (e.g. `guide,manual`) |
| `expanded` | `boolean` | Auto (`<= 12` open) | Force updated book groups to start expanded (`"true"`) or collapsed (`"false"`) |

## Layout Behavior

- **Header** shows the target version, its release state badge (`in development` / `released`), and count chips for new and updated pages.
- **New pages** appear highlighted at the top of the card for immediate access.
- **Updated pages** are grouped by book in the site's configured book order inside collapsible sections, keeping large releases scannable.
- If no pages match the resolved release, the block renders nothing.
