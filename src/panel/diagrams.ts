// The panel's Mermaid diagrams: what to draw, with which settings, and the HTML that shows the
// result. Mermaid itself runs in a sandboxed frame (mermaid-frame.ts) that cannot reach Orca;
// its SVG reaches the page only as a data URI in an <img>, where scripts never run and nothing
// loads from outside. Kept free of DOM work at import so the tests can run it in Node.
import { escapeHtml as escape } from '../render/escape.ts'
import { imageChange } from './images.ts'

/** Diagrams drawn on one page: a changed diagram counts twice (before and after). */
export const MAX_DRAWS = 20
/** Longest diagram source drawn, in characters. */
export const MAX_SOURCE = 20_000
/** Largest SVG shown, in characters. */
export const MAX_SVG = 3_000_000

export type Theme = 'dark' | 'light'

/**
 * Settings a diagram cannot change with its own `%%{init}%%` or front matter: Mermaid drops
 * these keys from a diagram's config at any depth (`flowchart.htmlLabels` too).
 */
export const LOCKED_KEYS = [
  'securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering',
  'htmlLabels', 'theme', 'themeVariables', 'themeCSS', 'darkMode', 'fontFamily', 'altFontFamily',
  'layout', 'elk', 'arrowMarkerAbsolute', 'dompurifyConfig', 'legacyMathML', 'forceLegacyMathML',
  'deterministicIds', 'deterministicIDSeed', 'logLevel'
] as const

/** Local fonts only: Mermaid measures text in the frame and the <img> draws it the same way. */
const FONTS = 'ui-sans-serif, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

/**
 * Mermaid's settings. `strict` escapes HTML in labels and turns click and callback handlers off;
 * labels are SVG text, not HTML; the theme follows Orca's.
 */
export function mermaidConfig(theme: Theme) {
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    class: { htmlLabels: false },
    theme: theme === 'dark' ? 'dark' : 'default',
    darkMode: theme === 'dark',
    fontFamily: FONTS,
    layout: 'dagre',
    maxTextSize: MAX_SOURCE,
    maxEdges: 500,
    suppressErrorRendering: true,
    logLevel: 'fatal',
    secure: [...LOCKED_KEYS]
  } as const
}

export type MermaidConfig = ReturnType<typeof mermaidConfig>

/**
 * What the frame answers for one diagram. `retry` marks a failure that is not the diagram's
 * fault (Mermaid did not load, or the frame hung): it is not kept, so a later draw tries again.
 */
export type Drawn = { ok: true; svg: string } | { ok: false; error: string; retry?: boolean }

/** Draws one diagram's source in the sandboxed frame. */
export type DrawFn = (source: string, config: MermaidConfig) => Promise<Drawn>

/** How the branch changed a diagram. */
export type DiagramChange = 'added' | 'removed' | 'same' | 'changed'

type Placeholder = { dataset: { mermaid?: string; mermaidOld?: string }; closest(selector: string): unknown }

/** The sources a placeholder draws: one, or before and after for a changed diagram. */
export function diagramSources(el: Placeholder): string[] {
  const now = el.dataset.mermaid ?? ''
  const old = el.dataset.mermaidOld
  return old !== undefined && old !== now ? [old, now] : [now]
}

/** One drawn side: the SVG as an image, or why it was not drawn. */
export type Side = { kind: 'svg'; uri: string } | { kind: 'error'; message: string } | { kind: 'skipped'; message: string }

/** What to show in place of a placeholder. */
export type Shown = { change: DiagramChange; sides: Side[] }

/**
 * The SVG as a data URI, sized from its viewBox so the <img> keeps its shape. Anything that is
 * not an SVG document is refused. Base64 keeps every character of the SVG out of the page's HTML.
 */
export function svgDataUri(svg: string): string | null {
  if (svg.length > MAX_SVG || !/^\s*<svg[\s>]/.test(svg)) return null
  const bytes = new TextEncoder().encode(sized(svg))
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

/** Mermaid sizes its SVG `width="100%"` plus a max-width style; an image needs real pixels. */
function sized(svg: string): string {
  const open = /^\s*<svg\b[^>]*>/.exec(svg)?.[0] ?? ''
  const box = /\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(open)
  if (!box) return svg
  const tag = open
    .replace(/\s(width|height)="[^"]*"/g, '')
    .replace(/\sstyle="[^"]*"/, '')
    .replace(/^(\s*<svg)/, `$1 width="${Math.ceil(Number(box[1]))}" height="${Math.ceil(Number(box[2]))}"`)
  return tag + svg.slice(open.length)
}

/** The drawn side of a frame answer. */
export function sideOf(drawn: Drawn): Side {
  if (!drawn.ok) return { kind: 'error', message: shortError(drawn.error) }
  const uri = svgDataUri(drawn.svg)
  return uri ? { kind: 'svg', uri } : { kind: 'error', message: 'Mermaid did not return a picture' }
}

/** Mermaid's parse errors run to several lines; the first few say what and where. */
export function shortError(message: string): string {
  const lines = message.replace(/\r/g, '').split('\n').filter((l) => l.trim())
  const text = lines.slice(0, 3).join('\n')
  return text.length > 300 ? `${text.slice(0, 297)}…` : text || 'Mermaid could not draw this diagram'
}

/** The HTML drawn above the source block. Only `svgDataUri` output goes in an `src`. */
export function shownHtml(shown: Shown): string {
  const side = (s: Side, change: DiagramChange, caption = '') => {
    const cap = caption ? `<span class="mdd-cap">${caption}</span>` : ''
    if (s.kind === 'svg') return `<span class="mdd-dia mdd-pic-${change}"><img src="${s.uri}" alt="Mermaid diagram${caption ? `, ${caption}` : ''}">${cap}</span>`
    const text =
      s.kind === 'error'
        ? `Mermaid could not draw this diagram:<span class="mdd-dia-detail">${escape(s.message)}</span>`
        : `Not drawn: ${escape(s.message)}`
    return `<span class="mdd-dia mdd-dia-note mdd-pic-${change}"><span class="mdd-dia-msg">${text}</span>${cap}</span>`
  }
  if (shown.sides.length === 2) {
    return `<span class="mdd-pic-pair">${side(shown.sides[0], 'removed', 'before')}${side(shown.sides[1], 'added', 'after')}</span>`
  }
  return side(shown.sides[0], shown.change)
}

/** True when the source should be open from the start: something could not be drawn. */
export function needsSource(shown: Shown): boolean {
  return shown.sides.some((s) => s.kind !== 'svg')
}

/**
 * Draws diagrams through the frame, one source and theme at a time, and keeps each answer: a
 * redraw, another view or switching back to a file shows it at once.
 */
export class DiagramCache {
  private readonly drawn = new Map<string, Promise<Side>>()
  private readonly done = new Map<string, Side>()

  constructor(
    private readonly draw: DrawFn,
    private readonly limit = 200
  ) {}

  side(source: string, theme: Theme): Promise<Side> {
    const key = `${theme}\n${source}`
    const known = this.drawn.get(key)
    if (known) return known
    const drawing = this.draw(source, mermaidConfig(theme)).then(
      (drawn) => ({ side: sideOf(drawn), keep: drawn.ok || !drawn.retry }),
      (error: unknown) => ({
        side: { kind: 'error' as const, message: shortError(error instanceof Error ? error.message : String(error)) },
        keep: false
      })
    )
    const side: Promise<Side> = drawing.then(({ side: drawn, keep }) => {
      // A parse error belongs to the source and stays; a failed load or a hung frame does not.
      if (this.drawn.get(key) !== side) return drawn
      if (keep) this.done.set(key, drawn)
      else this.drawn.delete(key)
      return drawn
    })
    this.drawn.set(key, side)
    while (this.drawn.size > this.limit) {
      const oldest = this.drawn.keys().next().value as string
      this.drawn.delete(oldest)
      this.done.delete(oldest)
    }
    return side
  }

  /** The side if it already came, to draw at once. */
  ready(source: string, theme: Theme): Side | undefined {
    return this.done.get(`${theme}\n${source}`)
  }
}

/** One placeholder's plan: its change, its sources, and why a side is not drawn (null: draw it). */
export type Plan = { change: DiagramChange; sources: string[]; skip: (string | null)[] }

/**
 * Plans a page's diagrams in page order: a source over MAX_SOURCE is not drawn, and once
 * MAX_DRAWS sides are planned the rest of the page is not drawn either.
 */
export function planDiagrams(placeholders: readonly Placeholder[]): Plan[] {
  let draws = 0
  return placeholders.map((el) => {
    const sources = diagramSources(el)
    const change = sources.length === 2 ? 'changed' : imageChange(el)
    const capped = draws + sources.length > MAX_DRAWS
    const skip = sources.map((source) =>
      source.length > MAX_SOURCE
        ? `the source is over ${MAX_SOURCE.toLocaleString('en-US')} characters`
        : capped
          ? `only the first ${MAX_DRAWS} diagrams on a page are drawn`
          : null
    )
    draws += skip.filter((s) => s === null).length
    return { change, sources, skip }
  })
}
