// Parses Markdown with markdown-it (bundled in vendor/) and splits it into top-level blocks.

import MarkdownIt from '../../vendor/markdown-it.mjs'
import { sanitizeHtml } from './sanitize.ts'
import { escapeHtml } from './escape.ts'

export type Token = ReturnType<MarkdownIt['parse']>[number]

export type Block = {
  /** Token type without `_open`: `paragraph`, `heading`, `table`, `bullet_list`, `html_block`... */
  kind: string
  tokens: Token[]
  /** The block's Markdown source; equal source means an unchanged block. */
  source: string
}

export type ParsedDocument = { blocks: Block[]; env: object }

const md = new MarkdownIt({ html: true, linkify: false, typographer: false })

// Mermaid diagrams. The fence renders as a marker holding a NUL, which no Markdown text can
// (markdown-it turns NUL into U+FFFD), and the marker becomes the diagram placeholder only after
// the sanitizer ran: raw HTML in a file can never claim one.

const MARKER = /\u0000(\d+)\u0000/g
type DiagramEnv = { diagrams?: string[] }

export function isMermaid(token: Token): boolean {
  return token.type === 'fence' && /^mermaid$/i.test(token.info.trim().split(/\s/)[0])
}

const fence = md.renderer.rules.fence!
md.renderer.rules.fence = (tokens, i, options, env: DiagramEnv, self) => {
  if (!isMermaid(tokens[i])) return fence(tokens, i, options, env, self)
  const diagrams = (env.diagrams ??= [])
  diagrams.push(tokens[i].content)
  return `\u0000${diagrams.length - 1}\u0000`
}

/**
 * The placeholder the panel turns into a drawn diagram: `data-mermaid` holds the source to draw
 * (the new one), `data-mermaid-old` the old source of a changed diagram, and the source block
 * (shown by "Show source") holds `sourceHtml`, which may carry word-level diff marks.
 */
export function diagramPlaceholder(source: string, sourceHtml = escapeHtml(source), oldSource?: string): string {
  const old = oldSource === undefined ? '' : ` data-mermaid-old="${escapeHtml(oldSource)}"`
  return `<div class="mdd-diagram" data-mermaid="${escapeHtml(source)}"${old}><pre class="mdd-diagram-src"><code>${sourceHtml}</code></pre></div>`
}

function withDiagrams(html: string, env: DiagramEnv): string {
  return html.replace(MARKER, (_, n: string) => diagramPlaceholder(env.diagrams?.[Number(n)] ?? ''))
}

export function parseDocument(text: string): ParsedDocument {
  const normalized = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  const env = {}
  const tokens = md.parse(normalized, env)
  return { blocks: splitBlocks(tokens, lines), env }
}

/** Groups tokens into runs that each start and end at nesting level 0. */
export function splitBlocks(tokens: Token[], lines: readonly string[]): Block[] {
  const blocks: Block[] = []
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i]
    let last = i
    if (first.nesting === 1) {
      while (last < tokens.length - 1 && !(tokens[last].level === first.level && tokens[last].nesting === -1)) last++
    }
    const slice = tokens.slice(i, last + 1)
    blocks.push({ kind: first.type.replace(/_open$/, ''), tokens: slice, source: sourceOf(first, lines) })
    i = last
  }
  return blocks
}

export function sourceOf(token: Token, lines: readonly string[]): string {
  return token.map ? lines.slice(token.map[0], token.map[1]).join('\n') : token.content
}

/** Renders block tokens to sanitized HTML, with Mermaid fences as diagram placeholders. */
export function renderTokens(tokens: Token[], env: object): string {
  return withDiagrams(sanitizeHtml(md.renderer.render(tokens, md.options, env)), env)
}

/** Renders the children of an `inline` token (a table cell's content) to sanitized HTML. */
export function renderInline(inline: Token, env: object): string {
  return sanitizeHtml(md.renderer.renderInline(inline.children ?? [], md.options, env))
}
