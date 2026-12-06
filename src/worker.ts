// The plugin's worker: finds the workspace, asks git what changed and renders the diffs the
// panel shows. Orca starts it on the panel's first request and transpiles it when it loads.
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol.ts'
import type { FileResult, FilesResult, ImageResult, WorkspaceInfo } from './protocol.ts'
import { changedFiles, fileVersions, folderExists, resolveBase, type Base, type ChangedFile } from './git.ts'
import { CHUNK_CHARS, MAX_IMAGE_BYTES, committedImage, comparedWithCommit, markChangedImages, resolveImage, workingImage } from './images.ts'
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
  let listed: { workspaceId: string; path: string; base: Base; changed: ChangedFile[]; others: Set<string> } | null = null

  orca.panels.handle('mdiff.files', async (): Promise<FilesResult> => {
    const { workspace, pinned } = await shownWorkspace(orca)
    if (!workspace) return { workspace, pinned, base: null, files: [], error: 'Open a workspace to see its Markdown changes.' }
    try {
      if (!(await folderExists(workspace.path))) throw new MissingFolderError()
      const base = await resolveBase(workspace.path, workspace.branch)
      const { markdown: changed, others } = await changedFiles(workspace.path, base.mergeBase)
      listed = { workspaceId: workspace.id, path: workspace.path, base, changed, others }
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

  /** The shown workspace's changed file at `path`, from the last list or a fresh look. */
  async function changedFile(path: string): Promise<{ cwd: string; mergeBase: string; file: ChangedFile; others: Set<string> }> {
    const { workspace } = await shownWorkspace(orca)
    if (!workspace) throw new Error('No workspace is shown.')
    let known = listed?.workspaceId === workspace.id && listed.path === workspace.path ? listed : null
    let file = known?.changed.find((f) => f.path === path)
    if (!known || !file) {
      // Not in the last list (or none yet): look again, in case the file changed since.
      if (!(await folderExists(workspace.path))) throw new Error(gitError(new MissingFolderError()))
      const base = await resolveBase(workspace.path, workspace.branch)
      const { markdown: changed, others } = await changedFiles(workspace.path, base.mergeBase)
      known = listed = { workspaceId: workspace.id, path: workspace.path, base, changed, others }
      file = changed.find((f) => f.path === path)
    }
    if (!file) throw new Error(`${path} has no changes any more. Press Refresh.`)
    return { cwd: workspace.path, mergeBase: known.base.mergeBase, file, others: known.others }
  }

  orca.panels.handle('mdiff.file', async ({ path }): Promise<FileResult> => {
    const { cwd, mergeBase, file, others } = await changedFile(path)
    return fileDiff(cwd, mergeBase, file, others)
  })

  const images = new ImageCache()

  orca.panels.handle('mdiff.image', async (request): Promise<ImageResult> => {
    const { cwd, mergeBase, file } = await changedFile(request.path)
    const mdPath = request.side === 'old' ? (file.oldPath ?? file.path) : file.path
    const ref = resolveImage(mdPath, request.src)
    if (!ref.ok) return ref.result
    const key = [cwd, mergeBase, request.side, ref.path].join('\0')
    const offset = request.offset ?? 0
    let entry = offset > 0 ? images.get(key) : undefined
    if (!entry) {
      const limit = Math.min(MAX_IMAGE_BYTES, request.limit ?? MAX_IMAGE_BYTES)
      const read =
        request.side === 'old' ? await committedImage(cwd, mergeBase, ref.path, limit) : await workingImage(cwd, ref.path, limit)
      if ('result' in read) return read.result
      const old = request.side === 'new' && request.compare ? await compareImage(cwd, mergeBase, file, request.src) : undefined
      entry = { mime: ref.mime, size: read.bytes.length, data: read.bytes.toString('base64'), ...(old ? { old } : {}) }
      images.set(key, entry)
    }
    const end = offset + CHUNK_CHARS
    const chunk = { mime: entry.mime, size: entry.size, data: entry.data.slice(offset, end), next: end < entry.data.length ? end : null }
    // Orca refuses answers holding `undefined`, so `old` is left out unless known.
    return entry.old ? { status: 'ok', ...chunk, old: entry.old } : { status: 'ok', ...chunk }
  })
}

type CachedImage = { mime: string; size: number; data: string; old?: 'same' | 'changed' | 'missing' }

/** The last few images read, so the later chunks of a large one come from the same read. */
class ImageCache {
  private readonly entries = new Map<string, CachedImage>()
  get(key: string): CachedImage | undefined {
    return this.entries.get(key)
  }
  set(key: string, image: CachedImage): void {
    this.entries.delete(key)
    this.entries.set(key, image)
    while (this.entries.size > 8) this.entries.delete(this.entries.keys().next().value as string)
  }
}

/**
 * How the working-tree image compares with the base commit's. The old side is found relative to
 * the Markdown file's old path, so a file moved together with its images shows them unchanged.
 */
async function compareImage(cwd: string, mergeBase: string, file: ChangedFile, src: string): Promise<'same' | 'changed' | 'missing'> {
  const now = resolveImage(file.path, src)
  const then = resolveImage(file.oldPath ?? file.path, src)
  return now.ok && then.ok ? comparedWithCommit(cwd, mergeBase, now.path, then.path) : 'missing'
}

/** True when an image differs from the base commit's; changedPaths skips git for the rest. */
async function imageChanged(cwd: string, mergeBase: string, file: ChangedFile, src: string, changedPaths: Set<string>): Promise<boolean> {
  const now = resolveImage(file.path, src)
  const then = resolveImage(file.oldPath ?? file.path, src)
  if (!now.ok || !then.ok || !(changedPaths.has(now.path) || changedPaths.has(then.path))) return false
  return (await compareImage(cwd, mergeBase, file, src)) !== 'same'
}

class MissingFolderError extends Error {
  constructor() {
    super("This workspace's folder no longer exists.")
  }
}

async function fileDiff(cwd: string, mergeBase: string, file: ChangedFile, changedPaths: Set<string>): Promise<FileResult> {
  const { before, after, note } = await fileVersions(cwd, mergeBase, file)
  if (note) return { path: file.path, status: file.status, segments: [], hunks: [], trimmed: false, note }
  const result: FileResult = {
    path: file.path,
    status: file.status,
    segments: await markChangedImages(richDiff(before, after), (src) => imageChanged(cwd, mergeBase, file, src, changedPaths)),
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
