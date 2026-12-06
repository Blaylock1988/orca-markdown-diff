// Runs Mermaid in a sandboxed frame inside the panel. The frame has `sandbox="allow-scripts"`
// and no `allow-same-origin`, so it gets an opaque origin: it cannot reach the panel's page, its
// `orca` object or the panel's channel to the worker, and Orca's frame rules block the network.
// It is made on the first diagram, so a page without diagrams never loads Mermaid.
import type { Drawn, DrawFn, MermaidConfig } from './diagrams.ts'
import { escapeHtml } from '../render/escape.ts'

/** Longest wait for Mermaid to load, and for one diagram to draw. */
const LOAD_MS = 20_000
const DRAW_MS = 15_000

type Answer = { id?: unknown; ready?: unknown; svg?: unknown; error?: unknown }

export function mermaidFrame(): DrawFn {
  let frame: HTMLIFrameElement | null = null
  let ready: Promise<void> | null = null
  let onReady: ((answer: Answer) => void) | null = null
  let current: { id: number; resolve: (drawn: Drawn) => void } | null = null
  let queue: Promise<unknown> = Promise.resolve()
  let nextId = 0

  window.addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow) return
    const answer = (event.data ?? {}) as Answer
    if ('ready' in answer) return onReady?.(answer)
    if (!current || answer.id !== current.id) return
    current.resolve(typeof answer.svg === 'string' ? { ok: true, svg: answer.svg } : { ok: false, error: String(answer.error ?? 'no answer') })
  })

  function start(): Promise<void> {
    const lib = new URL('../../vendor/mermaid.js', import.meta.url).href
    const glue = new URL('./mermaid-sandbox.js', import.meta.url).href
    frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.className = 'mdd-sandbox'
    frame.srcdoc =
      `<!doctype html><meta charset="utf-8"><body>` +
      `<script src="${escapeHtml(lib)}"></script><script src="${escapeHtml(glue)}"></script></body>`
    const loading = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Mermaid did not load')), LOAD_MS)
      onReady = (answer) => {
        window.clearTimeout(timer)
        if (answer.ready === true) resolve()
        else reject(new Error(String(answer.error ?? 'Mermaid did not load')))
      }
    })
    document.body.append(frame)
    return loading
  }

  /** Drops the frame (it failed or hung); the next diagram starts a fresh one. */
  function reset(): void {
    frame?.remove()
    frame = null
    ready = null
    onReady = null
  }

  function drawOne(source: string, config: MermaidConfig): Promise<Drawn> {
    ready ??= start()
    return ready.then(
      () =>
        new Promise<Drawn>((resolve) => {
          const id = ++nextId
          const timer = window.setTimeout(() => {
            reset()
            finish({ ok: false, error: 'Mermaid took too long to draw this diagram' })
          }, DRAW_MS)
          const finish = (drawn: Drawn) => {
            window.clearTimeout(timer)
            current = null
            resolve(drawn)
          }
          current = { id, resolve: finish }
          frame?.contentWindow?.postMessage({ id, source, config }, '*')
        }),
      (error: unknown) => {
        reset()
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    )
  }

  // One diagram at a time: Mermaid's renderer is not safe to run twice at once.
  return (source, config) => {
    const drawn = queue.then(() => drawOne(source, config))
    queue = drawn
    return drawn
  }
}
