## Overview

Headings organize the reading flow and power the right-side table of contents.

In Docsector, each body heading becomes a navigable anchor automatically using a GitHub-compatible slug, so readers can jump through the page while the URL hash and ToC stay in sync.

## Markdown Levels

| Markdown | HTML | Typical use |
|----------|------|-------------|
| `#` | `<h1>` | Page title generated from the page metadata |
| `##` | `<h2>` | Main sections |
| `###` | `<h3>` | Sub-sections |
| `####` | `<h4>` | Detail sections |
| `#####` | `<h5>` | Minor sections |
| `######` | `<h6>` | Very small subdivisions |

## Authoring Notes

- In page content, the first heading you usually write is `##`, because the page title is already handled for you.
- Keep heading levels in order whenever possible. Skipping levels makes the ToC harder to scan.
- Use headings to break long pages into chunks that can be bookmarked, linked, and referenced from a standard Markdown Table of Contents.

## What Docsector Handles

- Registers headings as anchors in the page ToC
- Uses GitHub-compatible slugs for heading hashes
- Keeps navigation hashes aligned with the selected heading
- Builds the section tree automatically from the Markdown structure
- Evaluates optional inline version chips (`soon`, `new`, `updated`, `updating`, `draft`) on `h2`–`h6` while keeping slugs and ToC labels clean

## Section Version Chips

Any body heading (`h2`–`h6`) can declare release metadata at the end of the line using Docsector's `:attr;` syntax:

| Attribute | Purpose |
|---|---|
| `:version="vX.Y.Z";` | Release that introduced the section (`soon` before release, `new` during its minor) |
| `:updated="vX.Y.Z";` | One or more comma-separated releases that updated the section (`updating` / `updated`) |
| `:status="draft";` | Explicit manual status (`draft`, `empty`, or legacy `new`) |

Both combined (`:version="v1.5.0" updated="v1.6.0";`) and repeated (`:version="v1.5.0"; :updated="v1.6.0";`) trailing blocks are supported. Docsector strips the attribute block before generating the heading slug and Table of Contents label, and ignores colons inside prose or inline code.

```markdown
## Streaming responses :version="v2.2.0";

### Retry backoff :updated="v2.1.0, v2.2.0";

#### Experimental hooks :status="draft";
```

## Markdown Example

```markdown
## Installation

Short introduction.

### Environment variables

Extra setup details.

#### Optional flags

Notes for advanced readers.
```
