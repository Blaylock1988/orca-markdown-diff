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
  }
  interface PluginPanelEvents {
    /** The pinned workspace changed (from the picker or `orca plugin dev request`). */
    'mdiff.pinned': { pinnedId: string | null }
  }
}
