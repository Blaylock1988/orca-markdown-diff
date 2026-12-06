// Runs Mermaid in a sandboxed frame inside the panel. The frame has `sandbox="allow-scripts"`
// and no `allow-same-origin`, so it gets an opaque origin: it cannot reach the panel's page, its
// `orca` object or the panel's channel to the worker. Orca's frame rules refuse its network
// requests (checked in Orca: a fetch from the frame is blocked). It is made on the first
// diagram, so a page without diagrams never loads Mermaid. No DOM work at import: the tests run
// `drawQueue` in Node.
import type { Drawn, DrawFn, MermaidConfig } from './diagrams.ts'
import { escapeHtml } from '../render/escape.ts'

/** Longest wait for Mermaid to load, and for one diagram to draw. */
const LOAD_MS = 20_000
const DRAW_MS = 15_000

/** One frame: `ready` settles once Mermaid has loaded (or failed to); `draw` draws one diagram. */
export type Sandbox = {
  ready: Promise<void>
  draw(source: string, config: MermaidConfig): Promise<Drawn>
  close(): void
}

/**
 * Draws one diagram at a time (Mermaid's renderer is not safe to run twice at once), opening a
 * frame on first use and a fresh one after a frame hung. When Mermaid fails to load, the
 * diagrams already waiting fail at once with the same error instead of each waiting to load
 * again; the next diagram asked for after the queue emptied tries a fresh frame.
 */
export function drawQueue(open: () => Sandbox): DrawFn {
  let sandbox: Sandbox | null = null
  let loadError: string | null = null
  let waiting = 0
  let queue: Promise<unknown> = Promise.resolve()

  const close = (box: Sandbox) => {
    box.close()
    if (sandbox === box) sandbox = null
  }

  async function drawOne(source: string, config: MermaidConfig): Promise<Drawn> {
    if (loadError) return { ok: false, error: loadError, retry: true }
    const box = (sandbox ??= open())
    try {
      await box.ready
    } catch (error) {
      loadError = error instanceof Error ? error.message : String(error)
      close(box)
      return { ok: false, error: loadError, retry: true }
    }
    const drawn = await box.draw(source, config)
    // A hung frame is dropped; the next diagram gets a fresh one.
    if (!drawn.ok && drawn.retry) close(box)
    return drawn
  }

  return (source, config) => {
    waiting++
    const drawn = queue
      .then(() => drawOne(source, config))
      .finally(() => {
        if (--waiting === 0) loadError = null
      })
    queue = drawn
    return drawn
  }
}

type Answer = { id?: unknown; ready?: unknown; svg?: unknown; error?: unknown }

/** The real frame, in the panel's page. */
export function openSandbox(): Sandbox {
  const lib = new URL('../../vendor/mermaid.js', import.meta.url).href
  const glue = new URL('./mermaid-sandbox.js', import.meta.url).href
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.className = 'mdd-sandbox'
  frame.srcdoc =
    `<!doctype html><meta charset="utf-8"><body>` +
    `<script src="${escapeHtml(lib)}"></script><script src="${escapeHtml(glue)}"></script></body>`

  let onReady: ((answer: Answer) => void) | null = null
  let current: { id: number; finish: (drawn: Drawn) => void } | null = null
  let nextId = 0

  const listener = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow) return
    const answer = (event.data ?? {}) as Answer
    if ('ready' in answer) return onReady?.(answer)
    if (!current || answer.id !== current.id) return
    current.finish(typeof answer.svg === 'string' ? { ok: true, svg: answer.svg } : { ok: false, error: String(answer.error ?? 'no answer') })
  }
  window.addEventListener('message', listener)

  const ready = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Mermaid did not load')), LOAD_MS)
    onReady = (answer) => {
      window.clearTimeout(timer)
      if (answer.ready === true) resolve()
      else reject(new Error(String(answer.error ?? 'Mermaid did not load')))
    }
  })
  document.body.append(frame)

  return {
    ready,
    draw: (source, config) =>
      new Promise<Drawn>((resolve) => {
        const id = ++nextId
        const finish = (drawn: Drawn) => {
          window.clearTimeout(timer)
          current = null
          resolve(drawn)
        }
        const timer = window.setTimeout(() => finish({ ok: false, error: 'Mermaid took too long to draw this diagram', retry: true }), DRAW_MS)
        current = { id, finish }
        frame.contentWindow?.postMessage({ id, source, config }, '*')
      }),
    close: () => {
      window.removeEventListener('message', listener)
      frame.remove()
    }
  }
}

/** Mermaid in a sandboxed frame, opened on the first diagram. */
export const mermaidFrame = (): DrawFn => drawQueue(openSandbox)
