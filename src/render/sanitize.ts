// Allowlist HTML sanitizer for rendered Markdown. Markdown files may hold raw HTML, so everything
// the panel shows passes through here. It rebuilds each allowed tag from its parsed name and
// attributes, so nothing it does not understand reaches the panel.

import { escapeHtml } from './escape.ts'

const ALLOWED_TAGS =new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'code', 'dd', 'del', 'details',
  'div', 'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'ins', 'kbd', 'li',
  'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub',
  'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'tt', 'u', 'ul', 'var'
])

/** Dropped together with everything inside them. */
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'textarea', 'select',
  'svg', 'math', 'head', 'title', 'frameset', 'frame', 'noembed', 'xmp', 'plaintext'
])

const ALLOWED_ATTRIBUTES: Record<string, readonly string[]> = {
  '*': ['title'],
  a: ['href'],
  ol: ['start', 'type'],
  td: ['colspan', 'rowspan', 'align', 'style'],
  th: ['colspan', 'rowspan', 'align', 'style'],
  details: ['open']
}

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/y
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
const COMMENT = /<!--[\s\S]*?(?:-->|$)/y
const DECLARATION = /<[!?][^>]*>?/y

/** The plugin's own data on its placeholders: images (`span`) and Mermaid diagrams (`div`). */
const OWN_DATA: Record<string, readonly string[]> = {
  span: ['data-src', 'data-width'],
  div: ['data-mermaid', 'data-mermaid-old']
}

/** The plugin's own marks (`mdd-del`, `mdd-block mdd-added`...): the only classes ever allowed. */
const PLUGIN_CLASS = /^mdd-[a-z-]+(?: mdd-[a-z-]+)*$/

/**
 * `ownClasses` is for the second pass over finished diff output, which carries the plugin's own
 * `class="mdd-..."` marks. Raw Markdown is sanitized without it, so a file cannot claim them.
 */
export function sanitizeHtml(html: string, ownClasses = false): string {
  let out = ''
  let at = 0
  while (at < html.length) {
    const lt = html.indexOf('<', at)
    if (lt < 0) {
      out += escapeStray(html.slice(at))
      break
    }
    out += escapeStray(html.slice(at, lt))
    at = lt

    COMMENT.lastIndex = at
    if (COMMENT.test(html)) {
      at = COMMENT.lastIndex
      continue
    }
    TAG.lastIndex = at
    const tag = TAG.exec(html)
    if (!tag) {
      DECLARATION.lastIndex = at
      if (/^<[!?]/.test(html.slice(at, at + 2)) && DECLARATION.test(html)) {
        at = DECLARATION.lastIndex
        continue
      }
      out += '&lt;'
      at++
      continue
    }
    at = TAG.lastIndex
    const closing = tag[1] === '/'
    const name = tag[2].toLowerCase()
    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing) at = skipPast(html, at, name)
      continue
    }
    if (name === 'img') {
      if (!closing) out += imagePlaceholder(parseAttributes(tag[3]))
      continue
    }
    if (!ALLOWED_TAGS.has(name)) continue
    out += closing ? `</${name}>` : `<${name}${keptAttributes(name, parseAttributes(tag[3]), ownClasses)}>`
  }
  return out
}

function escapeStray(text: string): string {
  return text.replace(/>/g, '&gt;')
}

function skipPast(html: string, from: number, name: string): number {
  const close = new RegExp(`</${name}\\s*>`, 'ig')
  close.lastIndex = from
  return close.exec(html) ? close.lastIndex : html.length
}

function parseAttributes(source: string): Map<string, string> {
  const attributes = new Map<string, string>()
  for (const match of source.matchAll(ATTRIBUTE)) {
    const name = match[1].toLowerCase()
    if (!attributes.has(name)) attributes.set(name, match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attributes
}

function keptAttributes(tag: string, attributes: Map<string, string>, ownClasses: boolean): string {
  const own = ownClasses ? ['class', ...(OWN_DATA[tag] ?? [])] : []
  const allowed = [...ALLOWED_ATTRIBUTES['*'], ...(ALLOWED_ATTRIBUTES[tag] ?? []), ...own]
  let out = ''
  for (const name of allowed) {
    const value = attributes.get(name)
    if (value === undefined) continue
    if (name === 'href' && !isSafeUrl(value)) continue
    if (name === 'style' && !/^\s*text-align\s*:\s*(left|right|center)\s*;?\s*$/i.test(value)) continue
    if (name === 'class' && !PLUGIN_CLASS.test(value)) continue
    // `>` is escaped too: the word diff finds tag ends by the next `>`.
    out += ` ${name}="${escapeHtml(value, true)}"`
  }
  return out
}

/** Relative links, anchors and http(s)/mailto only: no javascript:, data: or other schemes. */
export function isSafeUrl(value: string): boolean {
  const decoded = value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&colon;/gi, ':')
    .replace(/&(tab|newline);/gi, '')
    .replace(/[\u0000- \u007f-\u009f]/g, '')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(decoded)
  return !scheme || ['http', 'https', 'mailto'].includes(scheme[1].toLowerCase())
}

/**
 * An image becomes a placeholder with its alt text. The panel swaps it for the picture when it
 * scrolls into view: the worker reads repository images (`data-src`, relative or http(s) only)
 * and the panel draws them as data URIs. The diff treats the whole placeholder as one word.
 */
function imagePlaceholder(attributes: Map<string, string>): string {
  const alt = attributes.get('alt')?.trim()
  const src = attributes.get('src')?.trim() ?? ''
  const loadable = src && isSafeUrl(src) && !/^mailto:/i.test(src)
  const width = attributes.get('width')?.trim() ?? ''
  return (
    `<span class="mdd-img"${loadable ? ` data-src="${escapeHtml(src, true)}"` : ''}` +
    `${/^\d{1,4}%?$/.test(width) ? ` data-width="${width}"` : ''}>` +
    `[image${alt ? `: ${escapeHtml(alt, true)}` : ''}]</span>`
  )
}
