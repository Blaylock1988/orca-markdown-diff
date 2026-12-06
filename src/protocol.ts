// The panel <-> worker contract, declared once: the panel and src/worker.ts both read it.
import type { FileStatus } from './git.ts'
import type { Segment } from './diff/rich-diff.ts'
import type { Hunk } from './diff/line-diff.ts'

export type WorkspaceInfo = { id: string; name: string; branch: string | null; path: string }

export type FileSummary = {
  path: string
  oldPath: string | null
  status: FileStatus
  added: number
  removed: number
}

export type FilesResult = {
  workspace: WorkspaceInfo | null
  /** True when the panel shows a chosen workspace instead of the focused one. */
  pinned: boolean
  base: { ref: string | null; mergeBase: string; ahead: number; reason: string } | null
  files: FileSummary[]
  /** Why there is nothing to show: no workspace, not a git repository, git failed. */
  error?: string
}

export type FileResult = {
  path: string
  status: FileStatus
  segments: Segment[]
  hunks: Hunk[]
  /** Unchanged sections were left out to keep the answer under Orca's size limit. */
  trimmed: boolean
  /** Shown instead of the diff when the working file was left unread (a symbolic link). */
  note?: string
}

export type ImageSide = 'old' | 'new'

export type ImageRequest = {
  /** The changed Markdown file that shows the image (its current path). */
  path: string
  /** The image path as the Markdown file writes it. */
  src: string
  /** `old` reads the base commit (relative to the file's old path), `new` the working tree. */
  side: ImageSide
  /** With side `new`: also say how the image compares with the base commit's. */
  compare?: boolean
  /** Base64 characters already received, to fetch the next chunk of a large image. */
  offset?: number
  /** Most bytes the panel still accepts for this file (its per-file budget). */
  limit?: number
}

export type ImageResult =
  | {
      status: 'ok'
      mime: string
      /** The image's size in bytes. */
      size: number
      /** A chunk of the image as base64. */
      data: string
      /** Offset of the next chunk, or null when this was the last. */
      next: number | null
      /** With `compare`: the base commit's image is the same, different, or not there. */
      old?: 'same' | 'changed' | 'missing'
    }
  | { status: 'missing' | 'refused' | 'unsupported'; message: string }
  | { status: 'too-large'; size: number; message: string }

declare module 'orca' {
  interface PluginRequests {
    /** Every workspace on this computer, for the picker. */
    'mdiff.workspaces': { output: { workspaces: WorkspaceInfo[]; pinnedId: string | null } }
    /** Shows one workspace's changes until unpinned (null follows the focused workspace). */
    'mdiff.pin': { input: { workspaceId: string | null }; output: { pinnedId: string | null } }
    /** The changed Markdown files of the shown workspace. */
    'mdiff.files': { output: FilesResult }
    /** The rich and line diff of one changed file of the shown workspace. */
    'mdiff.file': { input: { path: string }; output: FileResult }
    /** The bytes of one image a changed file shows, read when the panel scrolls it into view. */
    'mdiff.image': { input: ImageRequest; output: ImageResult }
  }
  interface PluginPanelEvents {
    /** The pinned workspace changed (from the picker or `orca plugin dev request`). */
    'mdiff.pinned': { pinnedId: string | null }
  }
}
