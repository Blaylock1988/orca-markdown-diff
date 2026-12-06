// Plain line diff, for the "Lines" view and the +/- counts in the file list.

import { diffSequences } from './sequence.ts'

export type DiffLine = { kind: ' ' | '-' | '+'; text: string; oldLine?: number; newLine?: number }
export type Hunk = { lines: DiffLine[] }
export type LineDiff = { hunks: Hunk[]; added: number; removed: number }

export function lineDiff(oldText: string, newText: string, context = 3): LineDiff {
  const all: DiffLine[] = []
  let oldLine = 1
  let newLine = 1
  let added = 0
  let removed = 0
  for (const op of diffSequences(splitLines(oldText), splitLines(newText), (a, b) => a === b)) {
    if (op.kind === 'equal') all.push({ kind: ' ', text: op.b, oldLine: oldLine++, newLine: newLine++ })
    else if (op.kind === 'delete') {
      removed++
      all.push({ kind: '-', text: op.a, oldLine: oldLine++ })
    } else {
      added++
      all.push({ kind: '+', text: op.b, newLine: newLine++ })
    }
  }

  const hunks: Hunk[] = []
  let current: Hunk | null = null
  let lastShown = -1
  all.forEach((line, i) => {
    if (line.kind === ' ') return
    const from = Math.max(i - context, lastShown + 1)
    if (!current || from > lastShown + 1) hunks.push((current = { lines: [] }))
    for (let k = from; k <= i; k++) current.lines.push(all[k])
    lastShown = i
    // Trailing context is added lazily by the next change, or below.
    const tail = Math.min(i + context, all.length - 1)
    for (let k = i + 1; k <= tail && all[k].kind === ' '; k++) {
      current.lines.push(all[k])
      lastShown = k
    }
  })
  return { hunks, added, removed }
}

function splitLines(text: string): string[] {
  if (text === '') return []
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}
