// Word-level diff of two small pieces of HTML (a paragraph, a table cell, a list item). Text that
// was removed is wrapped in <del class="mdd-del">, added text in <ins class="mdd-ins">. Tags of
// the new version are kept, tags only the old version had are dropped, so the result stays
// well formed enough for the browser to draw.

import { diffSequences } from './sequence.ts'

type Token = { text: string; kind: 'tag' | 'space' | 'word'; /** An image placeholder's path. */ image?: string }

/** An image placeholder (src/render/sanitize.ts) is one word: it is added or removed whole. */
const IMAGE = /^<span class="mdd-img"((?: data-src="([^"]*)")?[^>]*)>([^<]*)<\/span>$/
const TOKEN = /<span class="mdd-img"[^>]*>[^<]*<\/span>|<[^>]*>|&[#a-zA-Z0-9]+;|\s+|[\p{L}\p{N}_]+|[^]/gu
const VOID_TAGS = new Set(['br', 'hr', 'img', 'wbr', 'input'])
const BLOCK_TAGS = new Set([
  'p', 'div', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody',
  'tfoot', 'tr', 'td', 'th', 'pre', 'blockquote', 'hr', 'details', 'summary', 'dl', 'dt', 'dd'
])

export function tokenizeHtml(html: string): Token[] {
  return (html.match(TOKEN) ?? []).map((text): Token => {
    const image = IMAGE.exec(text)
    if (image) return { text, kind: 'word', image: image[2] ?? '' }
    return { text, kind: text.startsWith('<') && text.length > 1 ? 'tag' : /^\s+$/.test(text) ? 'space' : 'word' }
  })
}

type Change = { kind: 'equal'; tokens: Token[] } | { kind: 'change'; removed: Token[]; added: Token[] }

/** Images with the same path pair up even when their alt text changed. */
function sameToken(x: Token, y: Token): boolean {
  return x.text === y.text || (x.image !== undefined && x.image !== '' && x.image === y.image)
}

/** The new image placeholder with its changed alt text marked word by word. */
function imageWithAltDiff(before: Token, after: Token): Token {
  const [, , , oldLabel] = IMAGE.exec(before.text) ?? []
  const [, attributes, , newLabel] = IMAGE.exec(after.text) ?? []
  return { ...after, text: `<span class="mdd-img"${attributes}>${diffHtml(oldLabel, newLabel)}</span>` }
}

export function diffHtml(oldHtml: string, newHtml: string): string {
  const ops = diffSequences(tokenizeHtml(oldHtml), tokenizeHtml(newHtml), sameToken)

  const changes: Change[] = []
  for (const op of ops) {
    let last = changes[changes.length - 1]
    if (op.kind === 'equal') {
      if (last?.kind !== 'equal') changes.push((last = { kind: 'equal', tokens: [] }))
      last.tokens.push(op.a.text === op.b.text ? op.b : imageWithAltDiff(op.a, op.b))
    } else {
      if (last?.kind !== 'change') changes.push((last = { kind: 'change', removed: [], added: [] }))
      if (op.kind === 'delete') last.removed.push(op.a)
      else last.added.push(op.b)
    }
  }

  return joinAcrossSpaces(changes)
    .map((change) =>
      change.kind === 'equal' ? change.tokens.map((t) => t.text).join('') : markRemoved(change.removed) + markAdded(change.added)
    )
    .join('')
}

/** "a b c" -> "x y z" reads better as one removal and one addition than three of each. */
function joinAcrossSpaces(changes: Change[]): Change[] {
  const out: Change[] = []
  for (let i = 0; i < changes.length; i++) {
    const change = changes[i]
    const previous = out[out.length - 1]
    const next = changes[i + 1]
    if (
      change.kind === 'equal' &&
      previous?.kind === 'change' &&
      next?.kind === 'change' &&
      change.tokens.every((t) => t.kind === 'space')
    ) {
      previous.removed.push(...change.tokens, ...next.removed)
      previous.added.push(...change.tokens, ...next.added)
      i++
      continue
    }
    if (change.kind === 'change' && previous?.kind === 'change') {
      previous.removed.push(...change.removed)
      previous.added.push(...change.added)
      continue
    }
    out.push(change.kind === 'change' ? { ...change, removed: [...change.removed], added: [...change.added] } : change)
  }
  return out
}

function markRemoved(tokens: Token[]): string {
  if (!tokens.some((t) => t.kind === 'word')) return ''
  if (isSelfContained(tokens)) return `<del class="mdd-del">${join(tokens)}</del>`
  // Tags only the old version had would break the new structure: keep their text only.
  return wrapText(tokens.filter((t) => t.kind !== 'tag'), 'del')
}

function markAdded(tokens: Token[]): string {
  if (!tokens.some((t) => t.kind === 'word')) return join(tokens)
  if (isSelfContained(tokens)) return `<ins class="mdd-ins">${join(tokens)}</ins>`
  let out = ''
  let run: Token[] = []
  for (const token of tokens) {
    if (token.kind === 'tag') {
      out += wrapText(run, 'ins') + token.text
      run = []
    } else run.push(token)
  }
  return out + wrapText(run, 'ins')
}

function wrapText(tokens: Token[], tag: 'del' | 'ins'): string {
  const text = join(tokens)
  if (!tokens.some((t) => t.kind === 'word')) return tag === 'ins' ? text : ''
  return `<${tag} class="mdd-${tag}">${text}</${tag}>`
}

/** True when the run opens and closes its own inline tags, so it can sit inside one wrapper. */
function isSelfContained(tokens: Token[]): boolean {
  const open: string[] = []
  for (const token of tokens) {
    if (token.kind !== 'tag') continue
    const match = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(token.text)
    if (!match) return false
    const name = match[2].toLowerCase()
    if (BLOCK_TAGS.has(name)) return false
    if (VOID_TAGS.has(name)) continue
    if (match[1]) {
      if (open.pop() !== name) return false
    } else open.push(name)
  }
  return open.length === 0
}

function join(tokens: Token[]): string {
  return tokens.map((t) => t.text).join('')
}
