---
name: canvas
description: Present an analysis, audit, comparison, dashboard or other data-heavy result as an interactive canvas the user can open, and update one already created.
---

# Canvas

A canvas is an interactive report. You write its content as JSON and the canvas tool renders the page.

## When to use one

Use a canvas for a standalone result the user will read, compare or come back to: an analysis, an audit, a comparison, a dashboard, a timeline or a data-heavy summary.

Skip it for code changes, short answers, and anything that reads fine as a few sentences or one small table in the reply.

## Create

The host may prefix the tool names, for example `canvas_canvas_create`. Use the names listed for this session.

1. Gather the real data first. Put every value in the document; the page fetches nothing.
2. Call `canvas_create` with `{ "canvas": { "title": "...", "blocks": [...] } }`.
3. If the call fails with invalid input, fix the named field and call again.
4. In your reply, state the main finding in a sentence or two and mention where the canvas is. Don't repeat the whole canvas.

New canvases open in the user's browser unless the host turned that off. Call `canvas_open` when the user wants to see one again. When a result says `"opened": false`, link the returned `filePath`.

## Update

Use `canvas_list` to find a canvas, `canvas_read` to get its document, edit it, and send the whole document to `canvas_update`. The id and file path stay the same.

## Document

```json
{
  "title": "Build health",
  "description": "One or two sentences with the conclusion.",
  "source": "CI logs, last 7 days",
  "blocks": [{ "type": "stats", "items": [{ "value": 12, "label": "Builds" }] }]
}
```

`title` and at least one block are required. `description` and `source` are optional.

### Blocks

Every block has a `type`. Fields marked `?` are optional.

| type | fields |
| --- | --- |
| `heading` | `text` |
| `text` | `text`, `muted?` |
| `callout` | `text`, `title?`, `tone?` |
| `stats` | `items`: `[{ "value": string or number, "label": string, "tone"? }]` |
| `table` | `title?`, `columns`: `[string]`, `rows`: `[[string or number]]` |
| `chart` | `kind`: `bar` or `line`, `title`, `unit?`, `labels`: `[string]`, `series`: `[{ "name": string, "values": [number] }]` |
| `list` | `items`: `[string]`, `ordered?` |
| `code` | `text` |
| `grid` | `columns`: `[[block]]`, laid out side by side |
| `tabs` | `tabs`: `[{ "label": string, "blocks": [block] }]` |

- `tone` is one of `neutral`, `info`, `success`, `warning`, `danger`. Use it for outcomes and status.
- `text`, `callout`, `list` and table cells support `**bold**` and `` `code` ``.
- Each table row has one cell per column. Pass numbers as JSON numbers so readers can sort them.
- Each chart series has one value per label. Give charts a `unit` when the values have one.
- `grid` and `tabs` hold the other block types only; they don't nest.

## Shape

Lead with the conclusion, then the few numbers that matter, then the evidence. Use `tabs` for several views of one subject and `grid` for charts to compare. Leave out empty tables and blocks with nothing to say.
