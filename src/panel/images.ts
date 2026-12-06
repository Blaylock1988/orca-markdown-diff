// The panel's images: fetches each placeholder's picture from the worker when it scrolls into
// view and draws it as a data URI, framed by how the branch changed it. Kept apart from main.ts
// (and free of DOM work at import) so the tests can run it in Node.
import type { ImageRequest, ImageResult, ImageSide } from '../protocol.ts'
import { escapeHtml as escape } from '../render/escape.ts'

/** Most image bytes one file's page loads; images past it show "too large". */
export const PAGE_BUDGET = 20 * 1024 * 1024
/** Images fetched at once. */
const PARALLEL = 3

/** The only types drawn; SVG goes into `<img>` as a data URI, where its scripts never run. */
const MIME = /^image\/(png|jpeg|gif|webp|svg\+xml)$/

/** How the branch changed an image, read from the diff marks around its placeholder. */
export type ImageChange = 'added' | 'removed' | 'same'

const REMOVED = '.mdd-del, .mdd-removed, .mdd-row-removed, .mdd-li-removed'
const ADDED = '.mdd-ins, .mdd-added, .mdd-row-added, .mdd-li-added'

export function imageChange(placeholder: { closest(selector: string): unknown }): ImageChange {
  if (placeholder.closest(REMOVED)) return 'removed'
  if (placeholder.closest(ADDED)) return 'added'
  return 'same'
}

export type Loaded =
  | { ok: true; uri: string; size: number; old?: 'same' | 'changed' | 'missing' }
  | { ok: false; message: string; missing?: boolean }

export type Request = (input: ImageRequest) => Promise<ImageResult>

/** Fetches one image, chunk by chunk, as a data URI. */
export async function fetchImage(request: Request, input: ImageRequest): Promise<Loaded> {
  let data = ''
  let offset: number | null = 0
  let first: Extract<ImageResult, { status: 'ok' }> | null = null
  while (offset !== null) {
    const answer = await request({ ...input, offset })
    if (answer.status !== 'ok') return { ok: false, message: answer.message, ...(answer.status === 'missing' ? { missing: true } : {}) }
    if (!MIME.test(answer.mime) || !/^[A-Za-z0-9+/=]*$/.test(answer.data)) return { ok: false, message: 'not an image' }
    first ??= answer
    data += answer.data
    offset = answer.next
  }
  if (!first) return { ok: false, message: 'not an image' }
  return { ok: true, uri: `data:${first.mime};base64,${data}`, size: first.size, old: first.old }
}

/** What to draw in place of a placeholder once its image (and the old one, if changed) came. */
export type Picture =
  | { kind: 'single'; change: ImageChange; uri: string }
  | { kind: 'pair'; before: string; after: string }
  | { kind: 'error'; message: string }

/** The picture's HTML. `uri` is always a data URI checked by `fetchImage`. */
export function pictureHtml(picture: Picture, alt: string, width: string | undefined): string {
  const size = width ? ` style="width:${/%$/.test(width) ? width : `${width}px`}"` : ''
  const img = (uri: string) => `<img src="${uri}" alt="${escape(alt)}"${size}>`
  if (picture.kind === 'error') return `<span class="mdd-img-note">${escape(picture.message)}</span>`
  if (picture.kind === 'single') return `<span class="mdd-pic mdd-pic-${picture.change}">${img(picture.uri)}</span>`
  return (
    `<span class="mdd-pic-pair">` +
    `<span class="mdd-pic mdd-pic-removed">${img(picture.before)}<span class="mdd-cap">before</span></span>` +
    `<span class="mdd-pic mdd-pic-added">${img(picture.after)}<span class="mdd-cap">after</span></span>` +
    `</span>`
  )
}

/**
 * Loads the pictures of one file's page. Each image is fetched once per file and kept, so
 * switching views or opening sections draws it again at once.
 */
export class PageImages {
  private readonly pictures = new Map<string, Promise<Picture>>()
  private readonly done = new Map<string, Picture>()
  private spent = 0
  private running = 0
  private readonly waiting: (() => void)[] = []

  constructor(
    private readonly request: Request,
    readonly path: string,
    /** Which workspace and file these images belong to. */
    readonly key = path
  ) {}

  /** The picture for an image, fetched on first use. */
  picture(src: string, change: ImageChange): Promise<Picture> {
    const key = `${change}\n${src}`
    let picture = this.pictures.get(key)
    if (!picture) {
      picture = this.queued(() => this.load(src, change))
      picture.then((done) => this.done.set(key, done))
      this.pictures.set(key, picture)
    }
    return picture
  }

  /** The picture if it already came, to draw at once after a redraw. */
  loaded(src: string, change: ImageChange): Picture | undefined {
    return this.done.get(`${change}\n${src}`)
  }

  private async load(src: string, change: ImageChange): Promise<Picture> {
    const side: ImageSide = change === 'removed' ? 'old' : 'new'
    const now = await this.fetch({ path: this.path, src, side, compare: change === 'same' })
    if (!now.ok) {
      // Deleted in the branch while the page still names it: show the base commit's image as removed.
      const before = change === 'same' && now.missing ? await this.fetch({ path: this.path, src, side: 'old' }) : null
      if (before?.ok) return { kind: 'single', change: 'removed', uri: before.uri }
      return { kind: 'error', message: now.message }
    }
    if (change !== 'same' || now.old !== 'changed') {
      // The base commit had no such file: the image is new in this branch.
      return { kind: 'single', change: change === 'same' && now.old === 'missing' ? 'added' : change, uri: now.uri }
    }
    const before = await this.fetch({ path: this.path, src, side: 'old' })
    if (!before.ok) return { kind: 'single', change: 'added', uri: now.uri }
    return { kind: 'pair', before: before.uri, after: now.uri }
  }

  private async fetch(input: ImageRequest): Promise<Loaded> {
    const left = PAGE_BUDGET - this.spent
    if (left <= 0) return { ok: false, message: `too large to preview: this page's images passed ${PAGE_BUDGET / 1024 / 1024} MB` }
    const loaded = await fetchImage(this.request, { ...input, limit: left }).catch(
      (error: unknown): Loaded => ({ ok: false, message: error instanceof Error ? error.message : String(error) })
    )
    if (loaded.ok) this.spent += loaded.size
    return loaded
  }

  private async queued<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= PARALLEL) await new Promise<void>((resolve) => this.waiting.push(resolve))
    this.running++
    try {
      return await work()
    } finally {
      this.running--
      this.waiting.shift()?.()
    }
  }
}
