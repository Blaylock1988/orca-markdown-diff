/// <reference types="node" />
// Mermaid diagrams: placeholders and diff marks, the strict settings, the page cap, the sandbox
// script, and that the SVG reaches the page only as a base64 data URI in an <img>.
import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { richDiff } from './diff/rich-diff.ts'
import { drawQueue, type Sandbox } from './panel/mermaid-frame.ts'
import {
  DiagramCache,
  LOCKED_KEYS,
  MAX_DRAWS,
  MAX_SOURCE,
  mermaidConfig,
  needsSource,
  planDiagrams,
  shownHtml,
  sideOf,
  stackPair,
  svgImage,
  zoomHtml,
  type Drawn,
  type MermaidConfig
} from './panel/diagrams.ts'

const fence = (body: string) => '```mermaid\n' + body + '\n```\n'
const FLOW = 'flowchart LR\n    A[Start] --> B{Check}\n    B --> C[Done]'
const FLOW2 = 'flowchart LR\n    A[Start] --> B{Check}\n    B --> T[Test]\n    T --> C[Done]'

const changed = (oldText: string, newText: string) =>
  richDiff(oldText, newText)
    .filter((s) => s.status === 'changed')
    .map((s) => s.html)

const decode = (value: string) =>
  value.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** The diagram placeholders of a segment, as the panel's DOM would show them. */
function placeholders(html: string) {
  const wrapper = /^<div class="([^"]*)"/.exec(html)?.[1] ?? ''
  return [...html.matchAll(/<div class="mdd-diagram" data-mermaid="([^"]*)"((?: data-mermaid-old="[^"]*")?)>/g)].map((m) => ({
    dataset: {
      mermaid: decode(m[1]),
      ...(m[2] ? { mermaidOld: decode(/"([^"]*)"/.exec(m[2])![1]) } : {})
    },
    closest: (selector: string) => selector.split(', ').some((s) => wrapper.split(' ').includes(s.slice(1)))
  }))
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100%" style="max-width: 200px;" viewBox="0 0 200 80"><text>A</text></svg>'

test('a Mermaid block becomes a diagram placeholder that keeps its exact source', () => {
  const source = 'flowchart LR\n  A["a & b <c>"] --> B'
  const [html] = changed('', fence(source))
  assert.match(html, /^<div class="mdd-block mdd-added"><div class="mdd-diagram" data-mermaid="/)
  assert.match(html, /<pre class="mdd-diagram-src"><code>flowchart LR\n  A\[&quot;a &amp; b &lt;c&gt;&quot;\] --&gt; B\n<\/code><\/pre><\/div>/)
  assert.equal(placeholders(html)[0].dataset.mermaid, source + '\n')
  // Other code blocks stay code blocks.
  assert.match(changed('', '```js\nlet a\n```\n')[0], /<pre><code>let a/)
})

test('an added diagram is planned green and a removed one red', () => {
  const [added] = changed('Text.\n', 'Text.\n\n' + fence(FLOW))
  const [removed] = changed('Text.\n\n' + fence(FLOW), 'Text.\n')
  assert.equal(planDiagrams(placeholders(added))[0].change, 'added')
  assert.equal(planDiagrams(placeholders(removed))[0].change, 'removed')
  const shown = shownHtml({ change: 'added', sides: [sideOf({ ok: true, svg: SVG })] })
  assert.match(shown, /^<span class="mdd-dia mdd-pic-added"><button [^>]+><img src="data:image\/svg\+xml;base64,/)
})

test('a changed diagram draws before and after, and its source shows word marks', () => {
  const [html] = changed('# Flow\n\n' + fence(FLOW), '# Flow\n\n' + fence(FLOW2))
  assert.match(html, /^<div class="mdd-block mdd-modified"><div class="mdd-diagram" data-mermaid="[^"]*" data-mermaid-old=/)
  assert.match(html, /<ins class="mdd-ins">T\[Test\]\n {4}T --&gt; <\/ins>C\[Done\]/)
  const [plan] = planDiagrams(placeholders(html))
  assert.equal(plan.change, 'changed')
  assert.deepEqual(plan.sources, [FLOW + '\n', FLOW2 + '\n'])
  const pair = shownHtml({ change: 'changed', sides: plan.sources.map(() => sideOf({ ok: true, svg: SVG })) })
  assert.match(pair, /^<span class="mdd-pic-pair"><span class="mdd-dia mdd-pic-removed"><button [^>]+><img [^>]+><\/button><span class="mdd-cap">before<\/span><\/span><span class="mdd-dia mdd-pic-added"><button [^>]+><img [^>]+><\/button><span class="mdd-cap">after<\/span>/)
})

test('a diagram that became a code block (or back) shows as removed plus added', () => {
  const html = changed(fence(FLOW), '```text\n' + FLOW + '\n```\n').join('\n')
  assert.match(html, /mdd-removed"><div class="mdd-diagram"/)
  assert.match(html, /mdd-added"><pre><code>/)
})

test('a diagram that fails to parse shows a short error and opens its source', () => {
  const error = 'Parse error on line 2:\n...A --> B{Check\n----------------^\nExpecting \'DIAMOND_STOP\', got \'NEWLINE\'\nmore detail\nand more'
  const side = sideOf({ ok: false, error })
  assert.equal(side.kind, 'error')
  assert.equal(side.kind === 'error' && side.message.split('\n').length, 3)
  const shown = { change: 'added' as const, sides: [side] }
  assert.match(shownHtml(shown), /Mermaid could not draw this diagram:<span class="mdd-dia-detail">Parse error on line 2:\n\.\.\.A --&gt; B\{Check/)
  assert.equal(needsSource(shown), true)
  assert.equal(needsSource({ change: 'same', sides: [sideOf({ ok: true, svg: SVG })] }), false)
  // One broken side of a changed diagram still shows the other.
  const pair = shownHtml({ change: 'changed', sides: [sideOf({ ok: true, svg: SVG }), side] })
  assert.match(pair, /mdd-pic-removed"><button [^>]+><img [^>]+><\/button><span class="mdd-cap">before[\s\S]*mdd-dia-note mdd-pic-added">.*could not draw/)
})

test('Mermaid runs with strict settings a diagram cannot change', () => {
  for (const theme of ['dark', 'light'] as const) {
    const config = mermaidConfig(theme)
    assert.equal(config.securityLevel, 'strict')
    assert.equal(config.startOnLoad, false)
    assert.equal(config.htmlLabels, false)
    assert.equal(config.flowchart.htmlLabels, false)
    assert.equal(config.class.htmlLabels, false)
    assert.equal(config.maxTextSize, MAX_SOURCE)
    for (const key of ['securityLevel', 'htmlLabels', 'theme', 'themeVariables', 'themeCSS', 'fontFamily', 'layout', 'maxTextSize', 'dompurifyConfig']) {
      assert.ok(config.secure.includes(key as (typeof LOCKED_KEYS)[number]), key)
    }
    // Local fonts only: nothing for the SVG to fetch.
    assert.equal(/url\(|@import|https?:/i.test(JSON.stringify(config)), false)
  }
  assert.equal(mermaidConfig('dark').theme, 'dark')
  assert.equal(mermaidConfig('light').theme, 'default')
})

/** Runs src/panel/mermaid-sandbox.js as the frame would, with a stand-in Mermaid. */
function sandbox(render: (id: string, source: string) => Promise<{ svg: string }>) {
  const posted: unknown[] = []
  const listeners: ((event: unknown) => Promise<void>)[] = []
  // Copied out of the script's own realm, as postMessage does.
  const parent = { postMessage: (message: unknown) => posted.push(structuredClone(message)) }
  const configs: Record<string, unknown>[] = []
  const mermaid = { initialize: (config: Record<string, unknown>) => configs.push(config), render }
  const code = readFileSync(new URL('./panel/mermaid-sandbox.js', import.meta.url), 'utf8')
  runInNewContext(code, {
    self: { mermaid },
    parent,
    addEventListener: (_: string, listener: (event: unknown) => Promise<void>) => listeners.push(listener),
    document: { body: { children: [] } },
    // The XML rewrite is the browser's own; here it hands the SVG back as it came.
    DOMParser: class {
      parseFromString(svg: string) {
        return { querySelector: () => ({ svg }) }
      }
    },
    XMLSerializer: class {
      serializeToString(node: { svg: string }) {
        return node.svg
      }
    }
  })
  const send = (data: unknown, source: unknown = parent) => listeners[0]({ source, data })
  return { posted, configs, send }
}

test('the sandbox forces strict settings and answers only the panel', async () => {
  const frame = sandbox(async (_, source) => {
    if (source.startsWith('bad')) throw new Error('Parse error on line 1')
    return { svg: SVG }
  })
  assert.deepEqual(frame.posted, [{ ready: true }])
  await frame.send({ id: 1, source: 'flowchart LR\nA-->B', config: { securityLevel: 'loose', htmlLabels: true, startOnLoad: true } })
  assert.equal(frame.configs[0].securityLevel, 'strict')
  assert.equal(frame.configs[0].htmlLabels, false)
  assert.equal(frame.configs[0].startOnLoad, false)
  assert.deepEqual(frame.posted[1], { id: 1, svg: SVG })
  await frame.send({ id: 2, source: 'bad', config: {} })
  assert.deepEqual(frame.posted[2], { id: 2, error: 'Parse error on line 1' })
  await frame.send({ id: 3, source: 'flowchart LR', config: {} }, { postMessage() {} })
  assert.equal(frame.posted.length, 3)
})

test('the sandbox frame cannot reach the panel: scripts only, no same origin', () => {
  const host = readFileSync(new URL('./panel/mermaid-frame.ts', import.meta.url), 'utf8')
  const sandboxes = [...host.matchAll(/setAttribute\('sandbox', '([^']*)'\)/g)].map((m) => m[1])
  assert.deepEqual(sandboxes, ['allow-scripts'])
})

test('past the page cap, diagrams are not drawn and say why', () => {
  const page = Array.from({ length: MAX_DRAWS + 3 }, (_, i) => fence(`flowchart LR\n  A${i} --> B`)).join('\n')
  const plans = planDiagrams(changed('', page).flatMap(placeholders))
  assert.equal(plans.length, MAX_DRAWS + 3)
  assert.equal(plans.filter((p) => p.skip[0] === null).length, MAX_DRAWS)
  assert.equal(plans[MAX_DRAWS].skip[0], `only the first ${MAX_DRAWS} diagrams on a page are drawn`)
  const note = shownHtml({ change: 'same', sides: [{ kind: 'skipped', message: plans[MAX_DRAWS].skip[0]! }] })
  assert.match(note, /Not drawn: only the first 20 diagrams on a page are drawn/)

  // A changed diagram counts twice; a source that is too long is not drawn and not counted.
  const pair = { dataset: { mermaid: 'b', mermaidOld: 'a' }, closest: () => null }
  const long = { dataset: { mermaid: 'x'.repeat(MAX_SOURCE + 1) }, closest: () => null }
  const one = { dataset: { mermaid: 'c' }, closest: () => null }
  const mixed = planDiagrams([long, ...Array(MAX_DRAWS / 2 - 1).fill(pair), one, one, one])
  assert.match(mixed[0].skip[0]!, /over 20,000 characters/)
  assert.deepEqual(mixed.slice(-3).map((p) => p.skip[0]), [null, null, `only the first ${MAX_DRAWS} diagrams on a page are drawn`])
})

test('the SVG reaches the page only as a base64 data URI in an <img>', async () => {
  const evil =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script>' +
    '<foreignObject><img src=x onerror="alert(3)"></foreignObject><a href="javascript:alert(4)"><text>"x"</text></a></svg>'
  const cache = new DiagramCache(async (): Promise<Drawn> => ({ ok: true, svg: evil }))
  const html = shownHtml({ change: 'same', sides: [await cache.side('flowchart LR', 'dark')] })
  assert.match(html, /^<span class="mdd-dia mdd-pic-same"><button type="button" class="mdd-dia-zoom" title="Show full size"><img src="data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*" alt="Mermaid diagram"><\/button><\/span>$/)
  assert.equal(/<svg|<script|onload|onerror|javascript:/i.test(html), false)
  // The image keeps its shape: real pixel sizes from the viewBox, Mermaid's 100% width gone.
  const svg = Buffer.from(svgImage(SVG)!.uri.split(',')[1], 'base64').toString('utf8')
  assert.match(svg, /^<svg width="200" height="80" xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 200 80">/)
  // Anything that is not an SVG document is refused.
  for (const answer of ['<img src=x onerror=alert(1)>', '<html><svg></svg></html>', 'text', '<svg' + ' '.repeat(3_000_000) + '>']) {
    const side = sideOf({ ok: true, svg: answer })
    assert.equal(side.kind, 'error', answer.slice(0, 20))
  }
  // An error message is text, never HTML.
  assert.equal(/<b>/.test(shownHtml({ change: 'same', sides: [sideOf({ ok: false, error: '<b>x</b>' })] })), false)
})

test('each source is drawn once per theme and kept', async () => {
  const calls: { source: string; config: MermaidConfig }[] = []
  const cache = new DiagramCache(async (source, config) => {
    calls.push({ source, config })
    return { ok: true, svg: SVG }
  })
  await Promise.all([cache.side('a', 'dark'), cache.side('a', 'dark'), cache.side('b', 'dark')])
  assert.equal(calls.length, 2)
  assert.equal(cache.ready('a', 'dark')?.kind, 'svg')
  assert.equal(cache.ready('a', 'light'), undefined)
  await cache.side('a', 'light')
  assert.equal(calls.length, 3)
  assert.equal(calls[2].config.theme, 'default')
  // A frame that fails is an error side, not a thrown error.
  const failing = new DiagramCache(async () => Promise.reject(new Error('Mermaid did not load')))
  assert.deepEqual(await failing.side('a', 'dark'), { kind: 'error', message: 'Mermaid did not load' })
})

test('a file cannot claim a diagram placeholder with raw HTML or a NUL', () => {
  const html = richDiff('', '<div class="mdd-diagram" data-mermaid="flowchart LR">x</div>\n\nA \u0000 0 \u0000 B\n')
    .map((s) => s.html)
    .join('')
  assert.equal(/data-mermaid|class="mdd-diagram"/.test(html), false)
})

test('a diagram inside a list item is a placeholder too', () => {
  const [html] = changed('', '- Step one\n\n  ```mermaid\n  flowchart LR\n    A --> B\n  ```\n')
  assert.match(html, /<li>[\s\S]*<div class="mdd-diagram" data-mermaid="flowchart LR\n  A --&gt; B\n">/)
})

test('a changed diagram inside a list item or a quote draws before and after', () => {
  const item = (body: string) => '- Step one\n\n  ```mermaid\n  ' + body.replace(/\n/g, '\n  ') + '\n  ```\n- Step two\n'
  const quote = (body: string) => '> Note\n>\n> ```mermaid\n> ' + body.replace(/\n/g, '\n> ') + '\n> ```\n'
  for (const wrap of [item, quote]) {
    const [html] = changed(wrap(FLOW), wrap(FLOW2))
    const [plan] = planDiagrams(placeholders(html))
    assert.equal(plan.change, 'changed')
    assert.deepEqual(plan.sources, [FLOW + '\n', FLOW2 + '\n'])
    assert.match(html, /<ins class="mdd-ins">[^<]*T\[Test\]/)
  }
  // An unchanged diagram next to a changed sentence stays a single drawing.
  const [same] = changed(item(FLOW).replace('Step one', 'Step 1'), item(FLOW))
  assert.deepEqual(planDiagrams(placeholders(same))[0].sources, [FLOW + '\n'])
})

test('a failed load or a hung frame is not kept, a parse error is', async () => {
  const answers: Drawn[] = [
    { ok: false, error: 'Mermaid did not load', retry: true },
    { ok: false, error: 'Mermaid took too long to draw this diagram', retry: true },
    { ok: true, svg: SVG }
  ]
  let calls = 0
  const cache = new DiagramCache(async () => answers[calls++])
  assert.equal((await cache.side('a', 'dark')).kind, 'error')
  assert.equal(cache.ready('a', 'dark'), undefined)
  assert.equal((await cache.side('a', 'dark')).kind, 'error')
  assert.equal((await cache.side('a', 'dark')).kind, 'svg')
  assert.equal(calls, 3)
  // A frame that throws is not kept either.
  let thrown = 0
  const throwing = new DiagramCache(async () => {
    thrown++
    throw new Error('gone')
  })
  await throwing.side('a', 'dark')
  await throwing.side('a', 'dark')
  assert.equal(thrown, 2)
  // A diagram with a mistake gives the same error every time: drawn once.
  let parsed = 0
  const broken = new DiagramCache(async (): Promise<Drawn> => (parsed++, { ok: false, error: 'Parse error on line 1' }))
  await broken.side('a', 'dark')
  await broken.side('a', 'dark')
  assert.equal(parsed, 1)
  assert.equal(broken.ready('a', 'dark')?.kind, 'error')
})

/** A stand-in frame that records what the queue does with it. */
function fakeSandbox(log: string[], ready: Promise<void>, answer: (source: string) => Drawn): Sandbox {
  const n = log.filter((l) => l === 'open').length
  log.push('open')
  return {
    ready,
    draw: async (source) => (log.push(`draw ${n} ${source}`), answer(source)),
    close: () => void log.push(`close ${n}`)
  }
}

test('when Mermaid fails to load, the waiting diagrams fail at once and a later one retries', async () => {
  const log: string[] = []
  let fail = true
  const draw = drawQueue(() =>
    fakeSandbox(log, fail ? Promise.reject(new Error('Mermaid did not load')) : Promise.resolve(), () => ({ ok: true, svg: SVG }))
  )
  const config = mermaidConfig('dark')
  const first = await Promise.all(['a', 'b', 'c'].map((s) => draw(s, config)))
  assert.deepEqual(first, Array(3).fill({ ok: false, error: 'Mermaid did not load', retry: true }))
  assert.deepEqual(log, ['open', 'close 0'])
  // The queue emptied: the next diagram tries a fresh frame.
  fail = false
  assert.deepEqual(await draw('d', config), { ok: true, svg: SVG })
  assert.deepEqual(log, ['open', 'close 0', 'open', 'draw 1 d'])
})

test('a hung frame is closed and the next diagram gets a fresh one', async () => {
  const log: string[] = []
  const draw = drawQueue(() =>
    fakeSandbox(log, Promise.resolve(), (source) =>
      source === 'slow' ? { ok: false, error: 'Mermaid took too long to draw this diagram', retry: true } : { ok: true, svg: SVG }
    )
  )
  const config = mermaidConfig('light')
  const answers = await Promise.all(['a', 'slow', 'b'].map((s) => draw(s, config)))
  assert.deepEqual(answers.map((a) => a.ok), [true, false, true])
  assert.deepEqual(log, ['open', 'draw 0 a', 'draw 0 slow', 'close 0', 'open', 'draw 1 b'])
})
const sized = (width: number, height: number) =>
  sideOf({ ok: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><text>A</text></svg>` })

test('a changed diagram stacks when either version is wider than half the panel', () => {
  assert.deepEqual(svgImage(SVG) && [svgImage(SVG)!.width, svgImage(SVG)!.height], [200, 80])
  const narrow = sized(200, 300)
  const wide = sized(700, 120)
  // Panel content 560 px: each half is 276 px.
  assert.equal(stackPair([narrow, sized(250, 200)], 560), false)
  assert.equal(stackPair([narrow, wide], 560), true)
  assert.equal(stackPair([wide, narrow], 560), true)
  assert.equal(stackPair([sized(300, 100), narrow], 560), true)
  // A side that is not drawn does not decide.
  assert.equal(stackPair([{ kind: 'error', message: 'x' }, narrow], 560), false)
  // Width unknown: judged by shape.
  assert.equal(stackPair([narrow, wide], 0), true)
  assert.equal(stackPair([narrow, sized(250, 200)], 0), false)
  const stacked = shownHtml({ change: 'changed', sides: [narrow, wide], stacked: true })
  assert.match(stacked, /^<span class="mdd-pic-pair mdd-pic-stack"><span class="mdd-dia mdd-pic-removed">/)
  assert.match(shownHtml({ change: 'changed', sides: [narrow, narrow] }), /^<span class="mdd-pic-pair"><span/)
})

test('a diagram opens full size through the same data URI in an <img>', () => {
  const side = sideOf({ ok: true, svg: SVG })
  assert.equal(side.kind, 'svg')
  const uri = side.kind === 'svg' ? side.uri : ''
  // The picture is a button, so the keyboard reaches it.
  assert.match(shownHtml({ change: 'same', sides: [side] }), /<button type="button" class="mdd-dia-zoom" title="Show full size"><img src="data:/)
  const zoom = zoomHtml(uri, 'Mermaid diagram, "after"')!
  assert.match(zoom, /^<div class="mdd-zoom" role="dialog" aria-modal="true" aria-label="Mermaid diagram, &quot;after&quot;, full size"><button type="button" class="mdd-zoom-close">Close \(Esc\)<\/button>/)
  assert.ok(zoom.includes(`<img src="${uri}" alt="Mermaid diagram, &quot;after&quot;">`))
  assert.equal(/<svg/.test(zoom), false)
  // Anything but a base64 SVG data URI is refused.
  for (const bad of [
    'javascript:alert(1)',
    'data:image/svg+xml;utf8,<svg onload="alert(1)">',
    'data:text/html;base64,PHNjcmlwdD4=',
    `${uri}" onerror="alert(1)`,
    'https://example.com/x.svg'
  ]) {
    assert.equal(zoomHtml(bad, 'x'), null, bad)
  }
})