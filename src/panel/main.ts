// The panel: a workspace picker, the changed Markdown files, and the selected file's diff.
// All HTML it shows comes from the worker, already sanitized (src/render/sanitize.ts).
import '../protocol.ts'
import type { FileResult, FilesResult, WorkspaceInfo } from '../protocol.ts'
import type { Segment } from '../diff/rich-diff.ts'
import { STYLES } from './styles.ts'
import { escapeHtml as escape } from '../render/escape.ts'
import { PageImages, imageChange, pictureHtml, type Picture } from './images.ts'
import { DiagramCache, needsSource, planDiagrams, shownHtml, stackPair, zoomHtml, type Plan, type Side, type Theme } from './diagrams.ts'
import { mermaidFrame } from './mermaid-frame.ts'

type View = 'rendered' | 'lines'
type Scope = 'changes' | 'whole'

/** Unchanged sections shown around each change in the "Changes" scope. */
const CONTEXT = 1

const state = {
  files: null as FilesResult | null,
  workspaces: [] as WorkspaceInfo[],
  pinnedId: null as string | null,
  selected: null as string | null,
  file: null as FileResult | null,
  fileError: null as string | null,
  view: 'rendered' as View,
  scope: 'changes' as Scope,
  expandedGaps: new Set<number>(),
  /** The open file's images, fetched as they scroll into view. */
  images: null as PageImages | null,
  loading: false
}

const style = document.createElement('style')
style.textContent = STYLES
document.head.append(style)
document.body.innerHTML = `
  <div class="bar">
    <div class="row">
      <select id="workspace" class="grow" aria-label="Workspace"></select>
      <button id="refresh" class="btn" title="Read the changes again">Refresh</button>
    </div>
    <div id="base" class="muted ellipsis"></div>
    <ul id="files" class="files" role="listbox" aria-label="Changed Markdown files"></ul>
    <div class="row">
      <span class="seg" role="group" aria-label="View">
        <button data-view="rendered">Rendered</button><button data-view="lines">Lines</button>
      </span>
      <span class="seg" role="group" aria-label="Show" id="scope">
        <button data-scope="changes">Changes</button><button data-scope="whole">Whole file</button>
      </span>
    </div>
  </div>
  <div id="content"></div>`

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const workspaceSelect = $<HTMLSelectElement>('workspace')
const baseLine = $('base')
const fileList = $<HTMLUListElement>('files')
const content = $('content')

function message(text: string, isError = false): string {
  return `<div class="message${isError ? ' error' : ''}">${escape(text)}</div>`
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

let refreshAgain = false

/** Reads the changes again. Images already shown stay unless `reloadImages` (the Refresh button). */
async function refresh(reloadImages = false): Promise<void> {
  if (reloadImages) state.images = null
  if (state.loading) {
    refreshAgain = true
    return
  }
  state.loading = true
  content.innerHTML = state.files ? content.innerHTML : message('Reading changes…')
  try {
    const [files, picker] = await Promise.all([
      orca.plugin.request('mdiff.files', undefined, { timeoutMs: 60_000 }),
      orca.plugin.request('mdiff.workspaces')
    ])
    state.files = files
    state.workspaces = picker.workspaces
    state.pinnedId = picker.pinnedId
    if (!files.files.some((f) => f.path === state.selected)) state.selected = files.files[0]?.path ?? null
    drawHeader()
    await loadFile()
  } catch (error) {
    content.innerHTML = message(errorText(error), true)
  } finally {
    state.loading = false
  }
  if (refreshAgain) {
    refreshAgain = false
    await refresh()
  }
}

async function loadFile(): Promise<void> {
  state.file = null
  state.fileError = null
  state.expandedGaps.clear()
  const requested = state.selected
  // The same file of the same workspace keeps its images, so they do not flash on every refresh.
  const imagesKey = `${state.files?.workspace?.id ?? ''}\n${requested}`
  if (!requested) state.images = null
  else if (state.images?.key !== imagesKey) {
    state.images = new PageImages((input) => orca.plugin.request('mdiff.image', input, { timeoutMs: 30_000 }), requested, imagesKey)
  }
  if (!requested) return drawContent()
  content.innerHTML = message('Rendering…')
  let file: FileResult | null = null
  let fileError: string | null = null
  try {
    file = await orca.plugin.request('mdiff.file', { path: requested }, { timeoutMs: 60_000 })
  } catch (error) {
    fileError = errorText(error)
  }
  // Another file was picked while this one rendered: that click draws its own answer.
  if (state.selected !== requested) return
  state.file = file
  state.fileError = fileError
  drawContent()
}

function drawHeader(): void {
  const files = state.files
  const focusedLabel = !files?.pinned && files?.workspace ? `Focused: ${files.workspace.name}` : 'Focused workspace'
  workspaceSelect.innerHTML =
    `<option value="">${escape(focusedLabel)}</option>` +
    state.workspaces
      .map((w) => `<option value="${escape(w.id)}">${escape(w.name)}${w.branch ? ` (${escape(w.branch)})` : ''}</option>`)
      .join('')
  workspaceSelect.value = state.pinnedId ?? ''

  const base = files?.base
  baseLine.textContent = base
    ? base.ref
      ? `Compared with ${base.ref} at ${base.mergeBase.slice(0, 7)} (${base.ahead} commit${base.ahead === 1 ? '' : 's'} on this branch), plus uncommitted changes`
      : `Compared with the last commit: ${base.reason}`
    : ''
  baseLine.title = baseLine.textContent

  fileList.innerHTML = (files?.files ?? [])
    .map((f) => {
      const letter = { added: 'A', deleted: 'D', modified: 'M', renamed: 'R' }[f.status]
      const name = f.path.split('/').pop() ?? f.path
      const title = f.oldPath ? `${f.oldPath} → ${f.path}` : f.path
      return (
        `<li role="option" data-path="${escape(f.path)}" aria-selected="${f.path === state.selected}" title="${escape(title)}">` +
        `<span class="status ${f.status}">${letter}</span>` +
        `<span class="grow ellipsis">${escape(name)} <span class="muted">${escape(f.path.slice(0, -name.length))}</span></span>` +
        `<span class="counts"><span class="plus">+${f.added}</span> <span class="minus">−${f.removed}</span></span></li>`
      )
    })
    .join('')
  fileList.hidden = !files?.files.length
  drawToggles()
}

function drawToggles(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)))
  document.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scope === state.scope)))
  $('scope').hidden = state.view !== 'rendered'
}

function drawContent(): void {
  const files = state.files
  if (!files) return
  if (files.error) return void (content.innerHTML = message(files.error, !!files.workspace))
  if (!files.files.length) {
    const where = files.workspace ? `${files.workspace.name}${files.workspace.branch ? ` (${files.workspace.branch})` : ''}` : 'this workspace'
    return void (content.innerHTML = message(`No Markdown files changed in ${where}.`))
  }
  if (state.fileError) return void (content.innerHTML = message(state.fileError, true))
  if (!state.file) return
  if (state.file.note) return void (content.innerHTML = message(state.file.note))
  content.innerHTML = state.view === 'lines' ? linesHtml(state.file) : renderedHtml(state.file)
  content.querySelectorAll<HTMLElement>('.mdd-img[data-src]').forEach((el, i) => placeImage(el, i < EAGER_IMAGES))
  placeDiagrams()
}

/** Images loaded as soon as the page is drawn; the ones after them wait until scrolled near. */
const EAGER_IMAGES = 8

/** Marks a web image, or draws a picture that already came, or loads it now or once in view. */
function placeImage(el: HTMLElement, now: boolean): void {
  const src = el.dataset.src ?? ''
  if (/^https?:/i.test(src)) {
    // The panel may not load anything from the web: offer the image in the browser instead.
    el.classList.add('mdd-img-web')
    el.title = `Web image, not loaded here. Click to open it in your browser: ${src}`
    return
  }
  const picture = state.images?.loaded(src, imageChange(el))
  if (picture) drawPicture(el, picture)
  else if (now) loadImage(el)
  else imageObserver.observe(el)
}

// Images load only once they come near the visible part of the page. The root is the panel's
// own document, so where Orca places the panel's frame does not matter.
const imageObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      imageObserver.unobserve(entry.target)
      loadImage(entry.target as HTMLElement)
    }
  },
  { root: document, rootMargin: '300px 0px' }
)

function loadImage(el: HTMLElement): void {
  const images = state.images
  if (!images) return
  el.classList.add('mdd-img-loading')
  void images.picture(el.dataset.src ?? '', imageChange(el)).then((picture) => {
    if (el.isConnected && state.images === images) drawPicture(el, picture)
  })
}

function drawPicture(el: HTMLElement, picture: Picture): void {
  const alt = (el.textContent ?? '').replace(/^\[image:?\s*|\]$/g, '')
  const label = `<span class="mdd-img-label">${el.innerHTML}</span>`
  const drawn = pictureHtml(picture, alt, el.dataset.width)
  el.innerHTML = picture.kind === 'error' ? label + drawn : drawn + label
  el.classList.remove('mdd-img-loading')
  el.classList.add(picture.kind === 'error' ? 'mdd-img-failed' : 'mdd-img-loaded')
}

// Mermaid diagrams: drawn in a sandboxed frame once they come near the visible part of the page.
// The frame and Mermaid load on the first diagram, so pages without one never load them.

let diagrams: DiagramCache | null = null
const diagramPlans = new WeakMap<HTMLElement, Plan>()

/** Orca's theme: the class on <html> at load, then what each `theme` event says. */
let orcaTheme: Theme = document.documentElement.classList.contains('light') ? 'light' : 'dark'
const currentTheme = (): Theme => orcaTheme

function placeDiagrams(): void {
  const placeholders = [...content.querySelectorAll<HTMLElement>('.mdd-diagram')]
  planDiagrams(placeholders).forEach((plan, i) => {
    const el = placeholders[i]
    diagramPlans.set(el, plan)
    el.insertAdjacentHTML(
      'afterbegin',
      `<div class="mdd-dia-view"></div><button class="mdd-dia-toggle" type="button" aria-expanded="false">Show source</button>`
    )
    showDiagram(el, i < EAGER_DIAGRAMS)
  })
}

/** Diagrams drawn as soon as the page is drawn, as for images: a hidden page never sees scrolling. */
const EAGER_DIAGRAMS = 3

/** Draws the diagram at once when every side is known, else now or once it is near the view. */
function showDiagram(el: HTMLElement, now = false): void {
  const plan = diagramPlans.get(el)
  if (!plan) return
  const theme = currentTheme()
  const known = plan.sources.map((source, i) => sideKnown(plan, i) ?? diagrams?.ready(source, theme))
  if (known.every((side) => side)) return drawDiagram(el, plan, known as Side[])
  el.classList.add('mdd-dia-loading')
  if (now) void loadDiagram(el)
  else diagramObserver.observe(el)
}

function sideKnown(plan: Plan, i: number): Side | undefined {
  const skip = plan.skip[i]
  return skip ? { kind: 'skipped', message: skip } : undefined
}

const diagramObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      diagramObserver.unobserve(entry.target)
      void loadDiagram(entry.target as HTMLElement)
    }
  },
  { root: document, rootMargin: '300px 0px' }
)

async function loadDiagram(el: HTMLElement): Promise<void> {
  const plan = diagramPlans.get(el)
  if (!plan) return
  const theme = currentTheme()
  diagrams ??= new DiagramCache(mermaidFrame())
  const cache = diagrams
  const sides = await Promise.all(plan.sources.map((source, i) => sideKnown(plan, i) ?? cache.side(source, theme)))
  if (el.isConnected && theme === currentTheme()) drawDiagram(el, plan, sides)
}

function drawDiagram(el: HTMLElement, plan: Plan, sides: Side[]): void {
  const view = el.querySelector<HTMLElement>('.mdd-dia-view')
  const shown = { change: plan.change, sides, stacked: sides.length === 2 && stackPair(sides, view?.clientWidth ?? 0) }
  if (view) view.innerHTML = shownHtml(shown)
  el.classList.remove('mdd-dia-loading')
  if (needsSource(shown)) toggleSource(el, true)
}

// Full-size view: the same data URI in an <img>, in an overlay over the panel.

let zoomReturn: HTMLElement | null = null

function openZoom(button: HTMLElement): void {
  const img = button.querySelector('img')
  const html = img && zoomHtml(img.getAttribute('src') ?? '', img.alt)
  if (!html) return
  closeZoom()
  zoomReturn = button
  document.body.insertAdjacentHTML('beforeend', html)
  document.querySelector<HTMLElement>('.mdd-zoom-close')?.focus()
}

function closeZoom(): void {
  const zoom = document.querySelector('.mdd-zoom')
  if (!zoom) return
  zoom.remove()
  if (zoomReturn?.isConnected) zoomReturn.focus()
  zoomReturn = null
}

document.addEventListener('click', (event) => {
  if ((event.target as HTMLElement).closest('.mdd-zoom')) closeZoom()
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeZoom()
  // Focus stays on the close button while the overlay is open.
  else if (event.key === 'Tab' && document.querySelector('.mdd-zoom')) {
    event.preventDefault()
    document.querySelector<HTMLElement>('.mdd-zoom-close')?.focus()
  }
})

// A changed diagram's pair stacks or sits side by side by the panel's width: redraw on resize.
let resizeTimer = 0
window.addEventListener('resize', () => {
  window.clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(() => content.querySelectorAll<HTMLElement>('.mdd-diagram:not(.mdd-dia-loading)').forEach((el) => showDiagram(el)), 150)
})

function toggleSource(el: HTMLElement, open = !el.classList.contains('mdd-dia-open')): void {
  el.classList.toggle('mdd-dia-open', open)
  const button = el.querySelector('.mdd-dia-toggle')
  button?.setAttribute('aria-expanded', String(open))
  if (button) button.textContent = open ? 'Hide source' : 'Show source'
}

function renderedHtml(file: FileResult): string {
  const segments = file.segments
  if (!segments.length) return message('The file is empty.')
  const changed = segments.map((s) => s.status === 'changed')
  if (!changed.includes(true)) return message('No visible change: only spacing or hidden parts changed. See Lines.')
  const near = (i: number) => changed.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).includes(true)

  let html = file.trimmed ? message('Large file: unchanged sections are left out.') : ''
  let gapStart = -1
  const closeGap = (end: number) => {
    if (gapStart < 0) return
    const count = end - gapStart
    const sections = `${count} unchanged section${count === 1 ? '' : 's'}`
    // A trimmed file has nothing to open: say what was left out instead of offering a button.
    html += file.trimmed
      ? `<div class="gap-note muted">${sections} left out</div>`
      : `<button class="gap" data-gap="${gapStart}">Show ${sections}</button>`
    gapStart = -1
  }
  segments.forEach((segment: Segment, i) => {
    const hidden = state.scope === 'changes' && !near(i) && !isExpanded(i, segments)
    if (hidden || (segment.status === 'same' && !segment.html)) {
      if (gapStart < 0) gapStart = i
      return
    }
    closeGap(i)
    html += segment.html
  })
  closeGap(segments.length)
  return `<div class="doc">${html}</div>`
}

/** A gap stays open once clicked; it is remembered by its first section. */
function isExpanded(i: number, segments: Segment[]): boolean {
  for (const start of state.expandedGaps) {
    let end = start
    while (end < segments.length && segments[end].status === 'same') end++
    if (i >= start && i < end) return true
  }
  return false
}

function linesHtml(file: FileResult): string {
  if (!file.hunks.length) return message('No line changes to show.')
  const line = (l: FileResult['hunks'][number]['lines'][number]) =>
    `<div class="line ${l.kind === '+' ? 'add' : l.kind === '-' ? 'del' : ''}"><span class="n">${l.oldLine ?? ''}</span><span class="n">${l.newLine ?? ''}</span><span>${l.kind}</span><span>${escape(l.text) || ' '}</span></div>`
  return `<div class="lines">${file.hunks.map((h) => `<div class="hunk">${h.lines.map(line).join('')}</div>`).join('')}</div>`
}

// Events

$('refresh').addEventListener('click', () => void refresh(true))

workspaceSelect.addEventListener('change', () => {
  void orca.plugin.request('mdiff.pin', { workspaceId: workspaceSelect.value || null })
})

fileList.addEventListener('click', (event) => {
  const item = (event.target as HTMLElement).closest<HTMLLIElement>('li[data-path]')
  if (!item || item.dataset.path === state.selected) return
  state.selected = item.dataset.path ?? null
  fileList.querySelectorAll('li').forEach((li) => li.setAttribute('aria-selected', String(li === item)))
  void loadFile()
})

document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
  b.addEventListener('click', () => {
    state.view = b.dataset.view as View
    drawToggles()
    drawContent()
  })
)
document.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((b) =>
  b.addEventListener('click', () => {
    state.scope = b.dataset.scope as Scope
    drawToggles()
    drawContent()
  })
)

content.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const zoom = target.closest<HTMLElement>('.mdd-dia-zoom')
  if (zoom) return openZoom(zoom)
  const toggle = target.closest<HTMLElement>('.mdd-dia-toggle')
  const diagram = toggle?.closest<HTMLElement>('.mdd-diagram')
  if (diagram) return toggleSource(diagram)
  const gap = target.closest<HTMLButtonElement>('button[data-gap]')
  if (gap) {
    state.expandedGaps.add(Number(gap.dataset.gap))
    drawContent()
    return
  }
  const link = target.closest<HTMLAnchorElement>('a')
  const webImage = target.closest<HTMLElement>('.mdd-img-web')
  if (!link && !webImage) return
  event.preventDefault()
  const href = link?.getAttribute('href') ?? webImage?.dataset.src ?? ''
  if (/^https?:/i.test(href)) void orca.shell?.openExternal(href)
})

orca.plugin.on('mdiff.pinned', () => void refresh())
orca.on('workspace.changed', () => {
  if (!state.pinnedId) void refresh()
})
// Diagrams are drawn for the theme in use: draw them again in the new one.
orca.on('theme', ({ colorScheme }) => {
  orcaTheme = colorScheme === 'light' ? 'light' : 'dark'
  content.querySelectorAll<HTMLElement>('.mdd-diagram').forEach((el, i) => showDiagram(el, i < EAGER_DIAGRAMS))
})
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refresh()
})

drawToggles()
void refresh()
