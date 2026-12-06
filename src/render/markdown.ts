// Parses Markdown with markdown-it (bundled in vendor/) and splits it into top-level blocks.

import MarkdownIt from '../../vendor/markdown-it.mjs'
import { sanitizeHtml } from './sanitize.ts'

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

/** Renders block tokens to sanitized HTML. */
export function renderTokens(tokens: Token[], env: object): string {
  return sanitizeHtml(md.renderer.render(tokens, md.options, env))
}

/** Renders the children of an `inline` token (a table cell's content) to sanitized HTML. */
export function renderInline(inline: Token, env: object): string {
  return sanitizeHtml(md.renderer.renderInline(inline.children ?? [], md.options, env))
}
