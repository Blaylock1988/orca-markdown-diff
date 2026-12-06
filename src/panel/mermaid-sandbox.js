// Runs inside the sandboxed diagram frame (see mermaid-frame.ts), after vendor/mermaid.js. It
// draws each diagram the panel sends and posts back the SVG text or the error. It has no access
// to Orca: whatever it posts, the panel shows only as an <img>.
'use strict'
;(() => {
  const mermaid = self.mermaid
  // Whatever settings arrive, these stay: the frame does not rely on the panel to send them.
  const FORCED = { startOnLoad: false, securityLevel: 'strict', htmlLabels: false, suppressErrorRendering: true }
  let configured = ''
  let count = 0

  if (!mermaid) {
    parent.postMessage({ ready: false, error: 'Mermaid did not load' }, '*')
    return
  }

  addEventListener('message', async (event) => {
    if (event.source !== parent) return
    const { id, source, config } = event.data ?? {}
    if (typeof id !== 'number' || typeof source !== 'string') return
    try {
      const settings = { ...(config ?? {}), ...FORCED }
      const key = JSON.stringify(settings)
      if (key !== configured) {
        mermaid.initialize(settings)
        configured = key
      }
      const { svg } = await mermaid.render(`mdd-diagram-${++count}`, source)
      parent.postMessage({ id, svg: asXml(svg) }, '*')
    } catch (error) {
      parent.postMessage({ id, error: String((error && error.message) || error) }, '*')
    } finally {
      // Mermaid leaves its scratch elements behind after an error.
      for (const el of [...document.body.children]) if (el.tagName !== 'SCRIPT') el.remove()
    }
  })

  /**
   * Mermaid writes its SVG with HTML rules (`<br>`, `&nbsp;`), which an <img> refuses as broken
   * XML. Parsed in an inert document (nothing in it runs) and written back as XML.
   */
  function asXml(svg) {
    const root = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg')
    return root ? new XMLSerializer().serializeToString(root) : svg
  }

  parent.postMessage({ ready: true }, '*')
})()
