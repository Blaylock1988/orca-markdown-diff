// The rendered ("rich") diff of one Markdown file: blocks that did not change render as usual,
// added and removed blocks get a green or red wash, and changed blocks show the words that
// changed. Tables are compared row by row and cell by cell, lists item by item, so a change
// never breaks their structure.

import { diffSequences, wordSimilarity, type DiffOp } from './sequence.ts'
import { diffHtml } from './html-diff.ts'
import { diagramPlaceholder, isMermaid, parseDocument, renderInline, renderTokens, type Block, type Token } from '../render/markdown.ts'
import { escapeHtml } from '../render/escape.ts'
import { sanitizeHtml } from '../render/sanitize.ts'

export type Segment = { status: 'same' | 'changed'; html: string }

/** Paired blocks, rows and list items must be at least this alike; else removed + added. */
const PAIR_THRESHOLD = 0.5

export function richDiff(oldText: string, newText: string): Segment[] {
  const before = parseDocument(oldText)
  const after = parseDocument(newText)
  const ctx: Ctx = { oldEnv: before.env, newEnv: after.env }
  const segments: Segment[] = []
  // Diff marks are merged into already sanitized HTML, so each finished segment is cleaned again.
  const changed = (html: string) => segments.push({ status: 'changed', html: sanitizeHtml(html, true) })

  forEachPairing(before.blocks, after.blocks, blockSimilarity, (op) => {
    if (op.kind === 'equal' && op.a.source === op.b.source) {
      if (!isCommentOnly(op.b)) segments.push({ status: 'same', html: renderTokens(op.b.tokens, ctx.newEnv) })
    } else if (op.kind === 'equal') {
      changed(modifiedBlock(op.a, op.b, ctx))
    } else if (op.kind === 'delete') {
      changed(wholeBlock(op.a, 'removed', ctx.oldEnv))
    } else {
      changed(wholeBlock(op.b, 'added', ctx.newEnv))
    }
  })
  return segments
}

type Ctx = { oldEnv: object; newEnv: object }

/**
 * Aligns exactly equal items first, then pairs what is left in each changed stretch by
 * similarity. `equal` ops whose items differ are the pairs: changed in place.
 */
function forEachPairing<T extends { source: string }>(
  before: readonly T[],
  after: readonly T[],
  similarity: (a: T, b: T) => number,
  visit: (op: DiffOp<T>) => void
): void {
  let removed: T[] = []
  let added: T[] = []
  const flush = () => {
    if (removed.length || added.length) {
      diffSequences(removed, added, (a, b) => similarity(a, b) >= PAIR_THRESHOLD).forEach(visit)
    }
    removed = []
    added = []
  }
  for (const op of diffSequences(before, after, (a, b) => a.source === b.source)) {
    if (op.kind === 'equal') {
      flush()
      visit(op)
    } else if (op.kind === 'delete') removed.push(op.a)
    else added.push(op.b)
  }
  flush()
}

function blockSimilarity(a: Block, b: Block): number {
  if (a.kind !== b.kind || isCommentOnly(a) !== isCommentOnly(b) || isDiagram(a) !== isDiagram(b)) return 0
  if (a.kind === 'table') return tableSimilarity(tableRows(a.tokens), tableRows(b.tokens))
  return wordSimilarity(a.source, b.source)
}

/** Above this many row pairs the fuzzy part is skipped and only identical rows count. */
const MAX_ROW_PAIRS = 250_000

/**
 * How much two tables share: each row counts by its best match in the other table, so a table
 * whose every row changed a little still pairs with its old version (and keeps cell marks).
 */
function tableSimilarity(rowsA: Row[], rowsB: Row[]): number {
  const identical = new Set(rowsB.map((r) => r.source))
  const leftA = rowsA.filter((r) => !identical.has(r.source))
  const shared = rowsA.length - leftA.length
  const sourcesA = new Set(rowsA.map((r) => r.source))
  const leftB = rowsB.filter((r) => !sourcesA.has(r.source))
  let total = shared
  if (leftA.length * leftB.length <= MAX_ROW_PAIRS) {
    for (const row of leftA) total += Math.max(0, ...leftB.map((other) => rowSimilarity(row, other)))
  }
  return total / (Math.max(rowsA.length, rowsB.length) || 1)
}

function wholeBlock(block: Block, change: 'added' | 'removed', env: object): string {
  if (isCommentOnly(block)) return commentChip(block, change)
  return `<div class="mdd-block mdd-${change}">${renderTokens(block.tokens, env)}</div>`
}

function modifiedBlock(before: Block, after: Block, ctx: Ctx): string {
  if (isCommentOnly(after)) return commentChip(before, 'removed') + commentChip(after, 'added')
  if (after.kind === 'table') return tableDiff(before, after, ctx)
  if (after.kind === 'bullet_list' || after.kind === 'ordered_list') return listDiff(before, after, ctx)
  if (isDiagram(after)) return `<div class="mdd-block mdd-modified">${diagramDiff(before.tokens[0].content, after.tokens[0].content)}</div>`
  return `<div class="mdd-block mdd-modified">${diffTokens(before.tokens, after.tokens, ctx)}</div>`
}

/** Word diff of two renderings; Mermaid diagrams inside them (in a list item, a quote) pair up. */
function diffTokens(before: Token[], after: Token[], ctx: Ctx): string {
  return withOldDiagrams(diffHtml(renderTokens(before, ctx.oldEnv), renderTokens(after, ctx.newEnv)), before, after)
}

// Mermaid diagrams: the panel draws both versions side by side; the source carries word marks.

const PLACEHOLDER = /<div class="mdd-diagram" data-mermaid="[^"]*"/g

/**
 * The word diff keeps only the new version's diagram placeholders. When both versions hold the
 * same number of diagrams, each changed one gets its old source, so it draws before and after.
 */
function withOldDiagrams(html: string, before: Token[], after: Token[]): string {
  const old = before.filter(isMermaid).map((t) => t.content)
  const now = after.filter(isMermaid).map((t) => t.content)
  if (!old.length || old.length !== now.length || (html.match(PLACEHOLDER) ?? []).length !== now.length) return html
  let i = 0
  return html.replace(PLACEHOLDER, (tag) => {
    const n = i++
    return old[n] === now[n] ? tag : `${tag} data-mermaid-old="${escapeHtml(old[n])}"`
  })
}

function isDiagram(block: Block): boolean {
  return block.tokens.length === 1 && isMermaid(block.tokens[0])
}

function diagramDiff(oldSource: string, newSource: string): string {
  return diagramPlaceholder(newSource, diffHtml(escapeHtml(oldSource), escapeHtml(newSource)), oldSource)
}

// HTML comments are invisible when rendered; show changed ones so no change goes unseen.

function isCommentOnly(block: Block): boolean {
  return block.kind === 'html_block' && /^\s*(<!--[\s\S]*?-->\s*)+$/.test(block.tokens[0].content)
}

const COMMENT_TIP = 'HTML comment: invisible on the rendered page, shown here because this change touched it.'

function commentChip(block: Block, change: 'added' | 'removed'): string {
  const source = block.tokens[0].content.replace(/\s+/g, ' ').trim()
  return `<div class="mdd-comment mdd-${change}" title="${COMMENT_TIP}">Not shown on the page: <code>${escapeHtml(source, true)}</code></div>`
}

// Tables

type Cell = { tag: 'th' | 'td'; style: string | null; inline: Token }
type Row = { header: boolean; cells: Cell[]; source: string }

function tableRows(tokens: Token[]): Row[] {
  const rows: Row[] = []
  let header = false
  let row: Row | null = null
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.type === 'thead_open') header = true
    else if (token.type === 'thead_close') header = false
    else if (token.type === 'tr_open') row = { header, cells: [], source: '' }
    else if (token.type === 'tr_close' && row) {
      row.source = row.cells.map((c) => c.inline.content).join('\u0001')
      rows.push(row)
      row = null
    } else if ((token.type === 'th_open' || token.type === 'td_open') && row) {
      const inline = tokens[i + 1]
      row.cells.push({ tag: token.tag as 'th' | 'td', style: token.attrGet('style'), inline })
    }
  }
  return rows
}

function rowSimilarity(a: Row, b: Row): number {
  if (a.cells.length !== b.cells.length) return 0
  let total = 0
  a.cells.forEach((cell, i) => {
    const other = b.cells[i].inline.content
    total += cell.inline.content === other ? 1 : wordSimilarity(cell.inline.content, other)
  })
  return total / (a.cells.length || 1)
}

function tableDiff(before: Block, after: Block, ctx: Ctx): string {
  const oldRows = tableRows(before.tokens)
  const newRows = tableRows(after.tokens)
  const section = (header: boolean) => {
    let html = ''
    forEachPairing(
      oldRows.filter((r) => r.header === header),
      newRows.filter((r) => r.header === header),
      rowSimilarity,
      (op) => {
        if (op.kind === 'equal' && op.a.source === op.b.source) html += rowHtml(op.b, ctx.newEnv, '')
        else if (op.kind === 'equal') html += changedRowHtml(op.a, op.b, ctx)
        else if (op.kind === 'delete') html += rowHtml(op.a, ctx.oldEnv, 'mdd-row-removed')
        else html += rowHtml(op.b, ctx.newEnv, 'mdd-row-added')
      }
    )
    return html
  }
  const head = section(true)
  const body = section(false)
  return (
    `<div class="mdd-block mdd-table-block"><table>` +
    (head ? `<thead>${head}</thead>` : '') +
    (body ? `<tbody>${body}</tbody>` : '') +
    `</table></div>`
  )
}

function rowHtml(row: Row, env: object, rowClass: string): string {
  const cells = row.cells.map((cell) => cellHtml(cell, renderInline(cell.inline, env))).join('')
  return `<tr${rowClass ? ` class="${rowClass}"` : ''}>${cells}</tr>`
}

function changedRowHtml(before: Row, after: Row, ctx: Ctx): string {
  const cells = after.cells.map((cell, i) => {
    const newHtml = renderInline(cell.inline, ctx.newEnv)
    const old = before.cells[i].inline
    if (old.content === cell.inline.content) return cellHtml(cell, newHtml)
    return cellHtml(cell, diffHtml(renderInline(old, ctx.oldEnv), newHtml))
  })
  return `<tr class="mdd-row-changed">${cells.join('')}</tr>`
}

function cellHtml(cell: Cell, inner: string): string {
  const align = /text-align:\s*(left|right|center)/i.exec(cell.style ?? '')
  return `<${cell.tag}${align ? ` style="text-align:${align[1].toLowerCase()}"` : ''}>${inner}</${cell.tag}>`
}

// Lists

type Item = { tokens: Token[]; source: string }

function listItems(block: Block): Item[] {
  const items: Item[] = []
  const tokens = block.tokens
  const itemLevel = tokens[0].level + 1
  for (let i = 1; i < tokens.length - 1; i++) {
    if (tokens[i].type !== 'list_item_open' || tokens[i].level !== itemLevel) continue
    let end = i
    while (!(tokens[end].type === 'list_item_close' && tokens[end].level === itemLevel)) end++
    const slice = tokens.slice(i, end + 1)
    // Item source: its content tokens, so a renumbered or re-bulleted item still matches.
    items.push({ tokens: slice, source: slice.map((t) => t.content).join('\n') })
    i = end
  }
  return items
}

function listDiff(before: Block, after: Block, ctx: Ctx): string {
  const open = after.tokens[0]
  const close = after.tokens[after.tokens.length - 1]
  let html = ''
  forEachPairing(
    listItems(before),
    listItems(after),
    (a, b) => wordSimilarity(a.source, b.source),
    (op) => {
      if (op.kind === 'equal' && op.a.source === op.b.source) html += renderTokens(op.b.tokens, ctx.newEnv)
      else if (op.kind === 'equal')
        html += markItem(diffTokens(op.a.tokens, op.b.tokens, ctx), 'changed')
      else if (op.kind === 'delete') html += markItem(renderTokens(op.a.tokens, ctx.oldEnv), 'removed')
      else html += markItem(renderTokens(op.b.tokens, ctx.newEnv), 'added')
    }
  )
  return `<div class="mdd-block mdd-modified">${renderTokens([open], ctx.newEnv)}${html}${renderTokens([close], ctx.newEnv)}</div>`
}

function markItem(html: string, change: 'added' | 'removed' | 'changed'): string {
  return html.replace(/^\s*<li/, `<li class="mdd-li-${change}"`)
}
