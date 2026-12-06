// Longest-common-subsequence alignment of two lists, the base of every diff in this plugin.

export type DiffOp<A, B = A> =
  | { kind: 'equal'; a: A; b: B }
  | { kind: 'delete'; a: A }
  | { kind: 'insert'; b: B }

/** Above this many table cells the middle of the lists is reported as replaced wholesale. */
const MAX_CELLS = 16_000_000

/**
 * Aligns `a` with `b`. `same` need not be an equivalence (fuzzy pairing uses a similarity
 * threshold). Within a changed stretch, deletions come before insertions.
 */
export function diffSequences<A, B = A>(
  a: readonly A[],
  b: readonly B[],
  same: (x: A, y: B) => boolean
): DiffOp<A, B>[] {
  let start = 0
  while (start < a.length && start < b.length && same(a[start], b[start])) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && same(a[endA - 1], b[endB - 1])) {
    endA--
    endB--
  }

  const ops: DiffOp<A, B>[] = []
  for (let i = 0; i < start; i++) ops.push({ kind: 'equal', a: a[i], b: b[i] })
  ops.push(...alignMiddle(a.slice(start, endA), b.slice(start, endB), same))
  for (let i = endA, j = endB; i < a.length; i++, j++) ops.push({ kind: 'equal', a: a[i], b: b[j] })
  return ops
}

function alignMiddle<A, B>(a: A[], b: B[], same: (x: A, y: B) => boolean): DiffOp<A, B>[] {
  const n = a.length
  const m = b.length
  if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
    return [
      ...a.map((x): DiffOp<A, B> => ({ kind: 'delete', a: x })),
      ...b.map((y): DiffOp<A, B> => ({ kind: 'insert', b: y }))
    ]
  }

  // lengths[i * width + j] = LCS length of a[i..] and b[j..]
  const width = m + 1
  const lengths = new Uint32Array((n + 1) * width)
  const matches = new Uint8Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const at = i * width + j
      if (same(a[i], b[j])) {
        matches[at] = 1
        lengths[at] = lengths[at + width + 1] + 1
      } else {
        lengths[at] = Math.max(lengths[at + width], lengths[at + 1])
      }
    }
  }

  const ops: DiffOp<A, B>[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const at = i * width + j
    if (matches[at] && lengths[at] === lengths[at + width + 1] + 1) {
      ops.push({ kind: 'equal', a: a[i++], b: b[j++] })
    } else if (lengths[at + width] >= lengths[at + 1]) {
      ops.push({ kind: 'delete', a: a[i++] })
    } else {
      ops.push({ kind: 'insert', b: b[j++] })
    }
  }
  while (i < n) ops.push({ kind: 'delete', a: a[i++] })
  while (j < m) ops.push({ kind: 'insert', b: b[j++] })
  return ops
}

/** Dice coefficient of the word sets of two strings: 1 when they share every word. */
export function wordSimilarity(x: string, y: string): number {
  const a = wordSet(x)
  const b = wordSet(y)
  if (a.size === 0 && b.size === 0) return 1
  let shared = 0
  for (const word of a) if (b.has(word)) shared++
  return (2 * shared) / (a.size + b.size)
}

function wordSet(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [])
}
