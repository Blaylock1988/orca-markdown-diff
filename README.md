# Markdown Diff for Orca

A right-sidebar panel that shows what a workspace's branch changed in its Markdown (`.md`) files,
**rendered** the way GitHub's "Display the rich diff" does: headings, tables, lists and code look
like the finished page, removed text is red and struck through, added text is green.

![Event.md: one table cell changed](docs/screenshots/dark-event-changed-table-cell.png)

## What it shows

- **File list**: every changed Markdown file, with A (added), M (modified), D (deleted) or R
  (renamed) and how many lines were added and removed. Click a file to see it.
- **Rendered** view:
  - A changed paragraph, heading or table cell shows the words that changed, inline.
  - Tables are compared row by row and cell by cell, so they stay real tables: a changed row has
    an amber bar, an added row is green, a removed row red. Line breaks (`<br>`) in cells work.
  - Added sections are washed green, removed sections red.
  - Hidden HTML comments (like the `<!--TagName  -->` markers in the MES wiki) are invisible on the
    page, so a changed one is shown as a small grey "Not shown on the page: <!--...-->" line.
  - **Changes** shows only the changed parts with one section of context around each; click a
    "Show N unchanged sections" bar to open it. **Whole file** shows everything.
- **Lines** view: the plain line-by-line diff, for when you want to see the raw Markdown.
- **Workspace picker**: by default the panel follows the workspace you have open. Pick another
  workspace to keep showing that one; pick "Focused workspace" to go back.
- Press **Refresh** after more edits. It also refreshes when you switch workspaces.

More screenshots are in [docs/screenshots](docs/screenshots). They were taken on the MES
`docs/tagging-cards` workspace; the light-theme one is a preview of the same page and styles
rendered outside Orca, because Orca only switches theme for a screenshot while its window is hidden.

## Install

From a terminal in Orca:

```
orca plugin install Blaylock1988/orca-markdown-diff
```

This installs the newest release tag (`vX.Y.Z`) from GitHub. To pin a version, add it:
`orca plugin install Blaylock1988/orca-markdown-diff@v0.1.0`.

The plugin runs its own code, so Orca asks you to approve the access it lists (run its own code on
this computer, read your workspace list, keep its own small storage) and prints the same command
with `--approve <fingerprint>`. Run that to install. Then open the **Markdown Diff** panel (the
page icon) in the right sidebar.

A change to the plugin's files or access gives a new fingerprint, so approve again after
updating it.

To work on the plugin, clone the repository and install from the folder instead. Use a fresh
clone: do not run `npm install` in it first, because Orca counts every file in the folder.

```
git clone https://github.com/Blaylock1988/orca-markdown-diff
orca plugin install <folder you cloned to>
```

**What it touches:** the plugin's worker runs `git` and reads the Markdown files of the local Orca
workspaces on this computer (any workspace in your list, not only the open one). It sends nothing
over the network. It needs Git 2.24 or newer.

## How it picks what to compare against

It reads everything locally with git, so it works before anything is pushed. It compares the
**merge-base** (the commit the branch started from) with the files as they are on disk now, so
committed, uncommitted and new (untracked) Markdown files all show.

To find the branch it started from, it tries these, in order:

1. the base VS Code recorded for the branch (`branch.<name>.vscode-merge-base`), if any;
2. `origin/HEAD` and `upstream/HEAD` (each remote's default branch);
3. `upstream/main`, `upstream/master`, `origin/main`, `origin/master`, `main`, `master`.

Of those that exist, it picks the one whose merge-base is **closest to your branch** (fewest
commits on the branch since). So a fork whose real base is `upstream/master` (like the MES clone)
compares with `upstream/master` when `origin/master` is behind, and a stale local `main` never
wins. The line under the workspace picker says which base it used. If none exists it shows only
uncommitted changes.

If you made a branch from another feature branch (not from `main`), the panel still compares it
with the nearest of those base branches, so it can also show the parent branch's changes.

Orca records a workspace's own base ref, but the plugin API does not give it to plugins yet, so
the plugin cannot use it.

## Limits

- Images are not loaded (the panel has no network or file access); they show as `[image: alt text]`.
- Links to web pages open in your browser after Orca asks; links inside the page do nothing.
- Only workspaces on this computer (not SSH or other servers).
- A Markdown file that is a symbolic link shows a short note instead of its target.
- Very large files (about 900 KB of rendered page) leave out unchanged sections.
- A table whose columns were added or removed shows changed rows as removed plus added rows.

## For developers

- **Why `worker-panel` with an HTML panel:** reading git needs Node, so the plugin has a worker
  (`src/worker.ts`, which needs the `trusted-worker` approval). The diff is custom HTML with
  red/green marks inside tables, which Orca's built-in components (the `components` template)
  cannot draw, so the panel is an HTML panel (`src/panel/main.ts`, `"ui": "html"`) that shows HTML
  the worker builds. `panel` alone could not run git; `editor` opens one file, not a branch.
- `src/git.ts` finds the base and the changed files; `src/render/` parses Markdown with
  markdown-it and sanitizes the HTML with an allowlist (raw HTML in Markdown never reaches the
  panel unchecked); `src/diff/` aligns blocks, table rows, list items and words.
- markdown-it is bundled into `vendor/markdown-it.mjs` (`npm run vendor`), so nothing is
  installed or downloaded at runtime. `npm install` is only for type-checking and rebuilding it.
- `orca plugin test .` runs the tests (diff logic, sanitizer, git base choice, the worker against
  a real temporary repo); `npx tsc -p .` type-checks; `orca plugin check .` validates.
- `node_modules` and `.orca` (type files from `orca plugin types`) are for development only and are
  not in git. Install the plugin from a fresh clone that has neither.

## License

[MIT](LICENSE). The bundled markdown-it and its dependencies keep their own licenses, which are
reproduced in [vendor/THIRD_PARTY_LICENSES.md](vendor/THIRD_PARTY_LICENSES.md).
