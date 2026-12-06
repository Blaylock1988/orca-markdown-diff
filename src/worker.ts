// The plugin's worker: finds the workspace, asks git what changed and renders the diffs the
// panel shows. Orca starts it on the panel's first request and transpiles it when it loads.
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol.ts'
import type { FileResult, FilesResult, WorkspaceInfo } from './protocol.ts'
import { changedMarkdownFiles, fileVersions, folderExists, resolveBase, type Base, type ChangedFile } from './git.ts'
import { lineDiff } from './diff/line-diff.ts'
import { richDiff } from './diff/rich-diff.ts'
import { mapLimit } from './pool.ts'

const PINNED = 'pinnedWorkspace'
/** Most git processes started at once when counting the changes of every file. */
const MAX_GIT_JOBS = 8
/** Orca refuses answers over 1 MiB of JSON. */
const MAX_ANSWER = 900_000

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('mdiff.workspaces', async () => ({
    workspaces: await listWorkspaces(orca),
    pinnedId: await pinnedId(orca)
  }))

  orca.panels.handle('mdiff.pin', async ({ workspaceId }) => {
    if (workspaceId) await orca.storage.set(PINNED, workspaceId)
    else await orca.storage.delete(PINNED)
    orca.panels.post('mdiff.pinned', { pinnedId: workspaceId })
    return { pinnedId: workspaceId }
  })

  // What the last file list found, so clicking a file does not search for the base again.
  let listed: { workspaceId: string; path: string; base: Base; changed: ChangedFile[] } | null = null

  orca.panels.handle('mdiff.files', async (): Promise<FilesResult> => {
    const { workspace, pinned } = await shownWorkspace(orca)
    if (!workspace) return { workspace, pinned, base: null, files: [], error: 'Open a workspace to see its Markdown changes.' }
    try {
      if (!(await folderExists(workspace.path))) throw new MissingFolderError()
      const base = await resolveBase(workspace.path, workspace.branch)
      const changed = await changedMarkdownFiles(workspace.path, base.mergeBase)
      listed = { workspaceId: workspace.id, path: workspace.path, base, changed }
      const files = await mapLimit(changed, MAX_GIT_JOBS, async (file) => {
        const { before, after } = await fileVersions(workspace.path, base.mergeBase, file)
        const { added, removed } = lineDiff(before, after, 0)
        return { ...file, added, removed }
      })
      return { workspace, pinned, base, files }
    } catch (error) {
      return { workspace, pinned, base: null, files: [], error: gitError(error) }
    }
  })

  orca.panels.handle('mdiff.file', async ({ path }): Promise<FileResult> => {
    const { workspace } = await shownWorkspace(orca)
    if (!workspace) throw new Error('No workspace is shown.')
    let known = listed?.workspaceId === workspace.id && listed.path === workspace.path ? listed : null
    let file = known?.changed.find((f) => f.path === path)
    if (!known || !file) {
      // Not in the last list (or none yet): look again, in case the file changed since.
      if (!(await folderExists(workspace.path))) throw new Error(gitError(new MissingFolderError()))
      const base = await resolveBase(workspace.path, workspace.branch)
      const changed = await changedMarkdownFiles(workspace.path, base.mergeBase)
      known = listed = { workspaceId: workspace.id, path: workspace.path, base, changed }
      file = changed.find((f) => f.path === path)
    }
    if (!file) throw new Error(`${path} has no changes any more. Press Refresh.`)
    return fileDiff(workspace.path, known.base.mergeBase, file)
  })
}

class MissingFolderError extends Error {
  constructor() {
    super("This workspace's folder no longer exists.")
  }
}

async function fileDiff(cwd: string, mergeBase: string, file: ChangedFile): Promise<FileResult> {
  const { before, after, note } = await fileVersions(cwd, mergeBase, file)
  if (note) return { path: file.path, status: file.status, segments: [], hunks: [], trimmed: false, note }
  const result: FileResult = {
    path: file.path,
    status: file.status,
    segments: richDiff(before, after),
    hunks: lineDiff(before, after).hunks,
    trimmed: false
  }
  if (JSON.stringify(result).length > MAX_ANSWER) {
    result.trimmed = true
    result.segments = result.segments.map((s) => (s.status === 'same' ? { status: 'same', html: '' } : s))
  }
  if (JSON.stringify(result).length > MAX_ANSWER) result.hunks = []
  return result
}

async function listWorkspaces(orca: OrcaWorkerApi): Promise<WorkspaceInfo[]> {
  const { workspaces } = await orca.host.call('workspace.list', {})
  return workspaces
    .filter((w) => w.kind === 'worktree' && (w.hostId === 'local' || w.hostId === null))
    .map((w) => ({ id: w.id, name: w.name, branch: shortBranch(w.branch), path: w.path }))
}

async function pinnedId(orca: OrcaWorkerApi): Promise<string | null> {
  const value = await orca.storage.get(PINNED)
  return typeof value === 'string' ? value : null
}

/** The pinned workspace if it still exists, else the focused one. */
async function shownWorkspace(orca: OrcaWorkerApi): Promise<{ workspace: WorkspaceInfo | null; pinned: boolean }> {
  const workspaces = await listWorkspaces(orca)
  const pinned = await pinnedId(orca)
  const pinnedWorkspace = pinned ? workspaces.find((w) => w.id === pinned) : undefined
  if (pinnedWorkspace) return { workspace: pinnedWorkspace, pinned: true }
  const context = await orca.host.call('workspace.readContext', {})
  const focused = context?.workspaceId ? workspaces.find((w) => w.id === context.workspaceId) : undefined
  return { workspace: focused ?? null, pinned: false }
}

function shortBranch(branch: string | null): string | null {
  return branch ? branch.replace(/^refs\/heads\//, '') : null
}

function gitError(error: unknown): string {
  if (error instanceof MissingFolderError) return error.message
  const message = error instanceof Error ? error.message : String(error)
  if (/not a git repository/i.test(message)) return 'This workspace is not a git repository.'
  if (/ENOENT|spawn git/i.test(message)) return 'git was not found. Install Git for Windows and restart Orca.'
  return `git failed: ${message}`
}
