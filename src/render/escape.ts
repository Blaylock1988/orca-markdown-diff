// The one HTML-escape helper, used by the sanitizer, the diff and the panel.

/**
 * Escapes `&`, `<`, `>` and `"` so `text` is safe as HTML text or inside a double-quoted attribute.
 * With `keepEntities`, an `&` that already starts an entity (`&amp;`, `&#38;`) is left alone: for
 * text that came from HTML and is still encoded.
 */
export function escapeHtml(text: string, keepEntities = false): string {
  const amp = keepEntities ? /&(?![#a-zA-Z0-9]+;)/g : /&/g
  return text.replace(amp, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
