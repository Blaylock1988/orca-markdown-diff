/// <reference types="node" />
// Reads the images a Markdown file shows, from git (the base commit) or the working tree, for
// the panel to draw as data URIs. Only image files inside the repository are read: a path that
// leaves it, a symbolic link or any other file type is refused.

import { lstat, readFile, realpath } from 'node:fs/promises'
import { join, posix, relative, isAbsolute } from 'node:path'
import { git, gitBytes } from './git.ts'
import type { ImageResult } from './protocol.ts'
import type { Segment } from './diff/rich-diff.ts'

/** Image types the panel shows, by file extension. SVG is only ever drawn through `<img>`. */
export const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml'
}

/** Largest image shown. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024
/** Base64 characters per answer: Orca refuses answers over 1 MiB of JSON. A multiple of 4. */
export const CHUNK_CHARS = 768 * 1024

export type ImageRef = { ok: true; path: string; mime: string } | { ok: false; result: ImageResult }

const refuse = (status: 'refused' | 'unsupported', message: string): ImageRef => ({ ok: false, result: { status, message } })

/**
 * The repository path of the image `src` shown by the Markdown file at `mdPath`: relative to
 * that file, or to the repository root when it starts with `/` (as GitHub does).
 */
export function resolveImage(mdPath: string, src: string): ImageRef {
  let path = src.trim().replace(/[?#].*$/s, '')
  try {
    path = decodeURIComponent(path)
  } catch {
    // Not percent-encoded: use it as written.
  }
  path = path.replace(/\\/g, '/')
  if (/^https?:/i.test(path)) return refuse('refused', 'web images are not loaded')
  // A scheme (file:, data:) or a drive letter (C:/), or a network path (//server).
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) return refuse('refused', `outside this repository: ${src}`)
  if (!path) return refuse('refused', 'no image path')
  const joined = path.startsWith('/') ? path.slice(1) : posix.join(posix.dirname(mdPath), path)
  const normalized = posix.normalize(joined)
  if (normalized === '..' || normalized.startsWith('../') || normalized === '.' || normalized.endsWith('/')) {
    return refuse('refused', `outside this repository: ${src}`)
  }
  // Git's own folder is never shown. Windows ignores trailing dots and spaces in names (`.git.`).
  if (normalized.split('/').some((segment) => segment.replace(/[. ]+$/, '').toLowerCase() === '.git')) {
    return refuse('refused', `inside the .git folder: ${src}`)
  }
  const extension = /\.([a-z0-9]+)$/i.exec(normalized)?.[1].toLowerCase() ?? ''
  const mime = IMAGE_TYPES[extension]
  if (!mime) return refuse('unsupported', `image type not shown: ${src}`)
  return { ok: true, path: normalized, mime }
}

export type ImageBytes = { bytes: Buffer } | { result: ImageResult }

const missing = (path: string): ImageBytes => ({ result: { status: 'missing', message: `image not found: ${path}` } })

function tooLarge(path: string, size: number, limit: number): ImageBytes {
  return { result: { status: 'too-large', size, message: `too large to preview: ${path} (${megabytes(size)}, the limit is ${megabytes(limit)})` } }
}

export function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
}

/** The image as it is in the working tree. A symbolic link anywhere on the way is refused. */
export async function workingImage(cwd: string, path: string, limit: number): Promise<ImageBytes> {
  const full = join(cwd, path)
  const info = await lstat(full).catch(() => null)
  if (!info) return missing(path)
  if (info.isSymbolicLink()) return { result: { status: 'refused', message: `${path} is a symbolic link, so it is not shown` } }
  if (!info.isFile()) return missing(path)
  // A linked folder on the way could still lead out of the repository.
  const [root, real] = await Promise.all([realpath(cwd), realpath(full)])
  if (!isInside(relative(root, real))) {
    return { result: { status: 'refused', message: `outside this repository: ${path}` } }
  }
  if (info.size > limit) return tooLarge(path, info.size, limit)
  return { bytes: await readFile(full) }
}

/**
 * True when `inside` (from `path.relative(root, file)`) names a file under the root. A folder
 * whose name only starts with `..` (`..assets`) is inside; `..` and `../x` are not.
 */
export function isInside(inside: string): boolean {
  if (!inside || isAbsolute(inside)) return false
  return !(inside === '..' || inside.startsWith('../') || inside.startsWith('..\\'))
}

type TreeEntry ={ mode: string; type: string; hash: string; size: number }

/** The file's entry at `commit`, or null when it is not there. */
export async function treeEntry(cwd: string, commit: string, path: string): Promise<TreeEntry | null> {
  // `./` keeps a path that starts with `-` from being read as an option.
  const output = await git(cwd, ['ls-tree', '-l', '-z', '--full-name', '--end-of-options', commit, `./${path}`]).catch(() => '')
  const match = /^(\d+) (\w+) ([0-9a-f]+)\s+(-|\d+)\t([^\0]*)\0/.exec(output)
  if (!match || match[5] !== path) return null
  return { mode: match[1], type: match[2], hash: match[3], size: Number(match[4]) }
}

/** The image as it was at `commit`. A symbolic link there is refused too. */
export async function committedImage(cwd: string, commit: string, path: string, limit: number): Promise<ImageBytes> {
  const entry = await treeEntry(cwd, commit, path)
  if (!entry || entry.type !== 'blob') return missing(path)
  if (entry.mode === '120000') return { result: { status: 'refused', message: `${path} is a symbolic link, so it is not shown` } }
  if (entry.size > limit) return tooLarge(path, entry.size, limit)
  return { bytes: await gitBytes(cwd, ['cat-file', 'blob', entry.hash]) }
}

/**
 * How the working-tree image at `path` compares with the one at `oldPath` in `commit` (the same
 * path unless the Markdown file moved), the way git sees it (line ending filters applied), so a
 * checkout that only changed line endings is not a change.
 */
export async function comparedWithCommit(cwd: string, commit: string, path: string, oldPath = path): Promise<'same' | 'changed' | 'missing'> {
  const entry = await treeEntry(cwd, commit, oldPath)
  if (!entry || entry.type !== 'blob' || entry.mode === '120000') return 'missing'
  const now = (await git(cwd, ['hash-object', '--end-of-options', `./${path}`]).catch(() => '')).trim()
  return now === entry.hash ? 'same' : 'changed'
}

const IMAGE_SRC = /<span class="mdd-img" data-src="([^"]*)"/g

/**
 * An unchanged section that shows an image whose file changed in the branch (or was deleted)
 * counts as changed, so the "Changes" view shows it. `imageChanged` gets each image's `src`.
 */
export async function markChangedImages(segments: Segment[], imageChanged: (src: string) => Promise<boolean>): Promise<Segment[]> {
  return Promise.all(
    segments.map(async (segment): Promise<Segment> => {
      if (segment.status !== 'same') return segment
      for (const match of segment.html.matchAll(IMAGE_SRC)) {
        if (await imageChanged(unescapeHtml(match[1]))) {
          return { status: 'changed', html: `<div class="mdd-block mdd-modified">${segment.html}</div>` }
        }
      }
      return segment
    })
  )
}

function unescapeHtml(text: string): string {
  return text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}