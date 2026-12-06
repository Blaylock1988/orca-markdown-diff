/// <reference types="node" />
// Reads a workspace's Markdown changes with the local git: committed on the branch since its
// base, plus uncommitted and untracked files in the working tree.

import { execFile } from 'node:child_process'
import { lstat, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

export type FileStatus = 'added' | 'deleted' | 'modified' | 'renamed'
export type ChangedFile = { path: string; oldPath: string | null; status: FileStatus }
export type Base = {
  /** The ref compared against, such as `upstream/master`; null when none was found. */
  ref: string | null
  /** Full hash of the merge-base of HEAD and `ref` (HEAD itself when `ref` is null). */
  mergeBase: string
  /** Commits on the branch since the merge-base. */
  ahead: number
  reason: string
}

const MARKDOWN = /\.(md|markdown|mdown|mkd|mdx)$/i

export function git(cwd: string, args: readonly string[]): Promise<string> {
  return runGit(cwd, args, 'utf8')
}

/** Like `git`, but returns stdout as raw bytes (for image files). */
export function gitBytes(cwd: string, args: readonly string[]): Promise<Buffer> {
  return runGit(cwd, args, 'buffer')
}

function runGit(cwd: string, args: readonly string[], encoding: 'utf8'): Promise<string>
function runGit(cwd: string, args: readonly string[], encoding: 'buffer'): Promise<Buffer>
function runGit(cwd: string, args: readonly string[], encoding: 'utf8' | 'buffer'): Promise<string | Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      { cwd, maxBuffer: 64 * 1024 * 1024, windowsHide: true, encoding },
      (error, stdout, stderr) => (error ? reject(new Error(String(stderr).trim() || error.message)) : resolve(stdout))
    )
  })
}

async function tryGit(cwd: string, args: readonly string[]): Promise<string | null> {
  try {
    return (await git(cwd, args)).trim()
  } catch {
    return null
  }
}

/**
 * Candidate base refs, most preferred first. `upstream` comes before `origin` because a fork's
 * own remote is usually `origin` while its real base is `upstream`.
 */
export async function baseCandidates(cwd: string, branch: string | null): Promise<string[]> {
  const refs: string[] = []
  if (branch) {
    // Recorded by VS Code when a branch is made from another branch.
    const recorded = await tryGit(cwd, ['config', '--get', `branch.${branch}.vscode-merge-base`])
    if (recorded) refs.push(recorded)
  }
  for (const remote of ['origin', 'upstream']) {
    const head = await tryGit(cwd, ['symbolic-ref', '-q', '--short', `refs/remotes/${remote}/HEAD`])
    if (head) refs.push(head)
  }
  refs.push('upstream/main', 'upstream/master', 'origin/main', 'origin/master', 'main', 'master')
  return [...new Set(refs)].filter((ref) => ref !== branch)
}

/**
 * Of the candidates that exist, picks the one whose merge-base with HEAD is closest to HEAD
 * (fewest branch commits): a stale or unrelated default branch then never wins. Ties keep the
 * candidate order.
 */
export async function resolveBase(cwd: string, branch: string | null): Promise<Base> {
  let best: Base | null = null
  for (const ref of await baseCandidates(cwd, branch)) {
    // `--end-of-options`: a ref read from git config can never be taken for an option.
    const mergeBase = await tryGit(cwd, ['merge-base', '--end-of-options', 'HEAD', ref])
    if (!mergeBase) continue
    const ahead = Number(await tryGit(cwd, ['rev-list', '--count', '--end-of-options', `${mergeBase}..HEAD`]))
    if (!best || ahead < best.ahead) {
      best = { ref, mergeBase, ahead, reason: 'nearest base branch' }
    }
  }
  if (best) return best
  const head = (await tryGit(cwd, ['rev-parse', 'HEAD'])) ?? '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
  return { ref: null, mergeBase: head, ahead: 0, reason: 'no main or master branch found: showing uncommitted changes only' }
}

export type Changes = {
  /** The changed Markdown files, sorted by path. */
  markdown: ChangedFile[]
  /** Every other changed path (old and new names), to tell which images a page shows changed. */
  others: Set<string>
}

/** Files that differ between the merge-base and the working tree. */
export async function changedFiles(cwd: string, mergeBase: string): Promise<Changes> {
  const tracked = await git(cwd, ['diff', '--name-status', '-z', '-M', '--no-ext-diff', '--end-of-options', mergeBase, '--'])
  const untracked = await git(cwd, ['ls-files', '--others', '--exclude-standard', '-z'])
  const newFiles = untracked.split('\0').filter(Boolean).map((path): ChangedFile => ({ path, oldPath: null, status: 'added' }))
  const markdown: ChangedFile[] = []
  const others = new Set<string>()
  for (const file of [...parseNameStatus(tracked), ...newFiles]) {
    if (MARKDOWN.test(file.path) || (file.oldPath !== null && MARKDOWN.test(file.oldPath))) markdown.push(file)
    else {
      others.add(file.path)
      if (file.oldPath) others.add(file.oldPath)
    }
  }
  return { markdown: markdown.sort((a, b) => a.path.localeCompare(b.path)), others }
}

export function parseNameStatus(output: string): ChangedFile[] {
  const parts = output.split('\0')
  const files: ChangedFile[] = []
  for (let i = 0; i < parts.length && parts[i]; ) {
    const code = parts[i++][0]
    if (code === 'R' || code === 'C') {
      const oldPath = parts[i++]
      const path = parts[i++]
      files.push({ path, oldPath: code === 'R' ? oldPath : null, status: code === 'R' ? 'renamed' : 'added' })
    } else {
      const path = parts[i++]
      files.push({ path, oldPath: null, status: code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified' })
    }
  }
  return files
}

export type FileVersions = {
  before: string
  after: string
  /** Set when the working file was left unread, with the reason to show. */
  note?: string
}

/** True when `path` is an existing folder. */
export async function folderExists(path: string): Promise<boolean> {
  return stat(path).then((s) => s.isDirectory(), () => false)
}

/**
 * The file's text at the merge-base and in the working tree ('' when it does not exist there).
 * A symbolic link in the working tree is not followed: it could point at a file outside the
 * workspace.
 */
export async function fileVersions(cwd: string, mergeBase: string, file: ChangedFile): Promise<FileVersions> {
  const before =
    file.status === 'added'
      ? ''
      : await git(cwd, ['show', '--end-of-options', `${mergeBase}:${file.oldPath ?? file.path}`]).catch(() => '')
  if (file.status === 'deleted') return { before, after: '' }
  const full = join(cwd, file.path)
  if ((await lstat(full).catch(() => null))?.isSymbolicLink()) {
    return { before, after: '', note: `${file.path} is a symbolic link, so its target is not shown.` }
  }
  return { before, after: await readFile(full, 'utf8').catch(() => '') }
}
