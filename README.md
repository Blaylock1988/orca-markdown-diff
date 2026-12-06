<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
  <img src="docs/assets/banner-light.png" width="100%" alt="Markdown Diff: review Markdown changes as finished pages, not raw lines">
</picture>

<p align="center">
  <a href="https://github.com/Blaylock1988/orca-markdown-diff/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Blaylock1988/orca-markdown-diff"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/Blaylock1988/orca-markdown-diff"></a>
</p>

Markdown Diff is an [Orca](https://github.com/stablyai/orca) plugin that shows what a
workspace's branch changed in its Markdown files, rendered like the finished page. Removed text
is red and struck through, added text is green, and tables stay tables. You review a docs change
the way its readers will see it, before anything is pushed.

<p align="center">
  <img src="docs/assets/screenshot-changes.png" width="624" alt="The Markdown Diff panel showing a guide with a changed heading, edited sentences, a changed code block and a table with one changed cell and one added row">
</p>

## Install

```
orca plugin install Blaylock1988/orca-markdown-diff
```

Orca lists the access the plugin asks for and prints the same command with
`--approve <fingerprint>`. Run that, then open the **Markdown Diff** panel (the page icon) in the
right sidebar. See [Install details](#install-details) for pinning a version and installing from
a clone.

## Features

- **Rendered diff.** Changed words are marked in place, inside paragraphs, headings, list items,
  code blocks and table cells.
- **Tables.** Rows and cells are compared one by one: a changed row gets an amber bar, an added
  row is green, a removed row red.
- **Images.** Pictures stored in the repository show in the page. An added picture gets a green
  frame and a removed one red; a changed file shows before and after side by side.
- **Mermaid diagrams.** A `` ```mermaid `` block is drawn as a diagram, as on GitHub, with the
  same added, removed and before-and-after treatment as images.
- **Hidden comments.** A changed HTML comment, invisible on the page, appears as a small "Not
  shown on the page" line.
- **Three views.** Changes, Whole file and Lines (see [Usage](#usage)).

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/assets/screenshot-table.png"><img src="docs/assets/screenshot-table.png" width="100%" alt="A table with one changed cell, an added row and an added hidden comment above it"></a><br>
      <sub><b>Tables and comments.</b> One changed cell, one added row, and a new hidden comment.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/assets/screenshot-lines.png"><img src="docs/assets/screenshot-lines.png" width="100%" alt="The Lines view: the raw Markdown diff with old and new line numbers"></a><br>
      <sub><b>Lines view.</b> The raw Markdown, line by line, with old and new line numbers.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/assets/screenshot-images.png"><img src="docs/assets/screenshot-images.png" width="100%" alt="The panel showing a chart whose image file changed, side by side with before and after captions, a removed zone map in a red frame above the new one in a green frame, a web badge left as a link, and a missing image noted as not found"></a><br>
      <sub><b>Images.</b> A changed chart before and after, a replaced map, a web badge and a missing file.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/assets/screenshot-diagrams.png"><img src="docs/assets/screenshot-diagrams.png" width="100%" alt="The panel showing a wide Mermaid flowchart that changed, before in a red frame above after in a green frame, an added sequence diagram in a green frame, and an added diagram with a syntax error showing Mermaid's error message and its source"></a><br>
      <sub><b>Diagrams.</b> A changed flowchart before above after, an added sequence diagram, and one with a mistake.</sub>
    </td>
  </tr>
</table>

<sub>The screenshots use a made-up sample project in Orca's dark theme. Click one to see it full size.</sub>

## Usage

- **Open the panel** from the page icon in the right sidebar.
- **Pick a workspace.** The panel follows the workspace you have open; pin another in the picker.
  Press **Refresh** after more edits.
- **Pick a view.** **Changes** shows the changed parts with one section of context (click "Show N
  unchanged sections" for more). **Whole file** shows everything. **Lines** shows the raw
  Markdown diff.
- **Diagrams.** Click one to see it full size. **Show source** reveals the Mermaid text, with
  changed words marked. A changed diagram shows before and after side by side, or before above
  after when either is too wide to read at half the panel. A diagram with a mistake shows its
  source and Mermaid's error instead.

## How it picks what to compare against

It reads everything locally with git, so it works before anything is pushed. It compares the
**merge-base** (the commit the branch started from) with the files as they are on disk now, so
committed, uncommitted and new (untracked) Markdown files all show.

To find the branch it started from, it tries these, in order:

1. the base VS Code recorded for the branch (`branch.<name>.vscode-merge-base`), if any;
2. `origin/HEAD` and `upstream/HEAD` (each remote's default branch);
3. `upstream/main`, `upstream/master`, `origin/main`, `origin/master`, `main`, `master`.

Of those that exist, it picks the one whose merge-base is **closest to your branch** (fewest
commits on the branch since). So a fork whose real base is `upstream/master` compares with
`upstream/master` when `origin/master` is behind, and a stale local `main` never wins. The line
under the workspace picker says which base it used. If none exists it shows only uncommitted
changes.

A branch made from another feature branch (not from `main`) is still compared with the nearest of
those base branches, so it can also show the parent branch's changes. Orca records a workspace's
own base ref, but the plugin API does not give it to plugins yet.

## Limits

**Images**

- Web images (`http`/`https`) are not loaded: Orca gives plugin panels no network access. They
  show as `[image: alt text] ↗`; click one to open it in your browser after Orca asks.
- Images load as you scroll to them (the first 8 on the page at once). Each may be up to 2 MB and
  one page's images 20 MB together; past that the page shows "too large to preview".
- A path starting with `/` counts from the repository root, as on GitHub. Paths that leave the
  repository, symbolic links and other file types (BMP, TIFF, `data:` addresses) show the alt text
  only. A missing file shows "image not found".
- A changed image shows only in a Markdown file that also changed: the file list holds changed
  Markdown files only.
- Images already shown stay as they are while you look at the same file. After you replace an
  image on disk without editing the Markdown file, press **Refresh**.

**Diagrams**

- Diagrams are pictures: their links and click actions do nothing. A diagram's own theme, font and
  HTML-label settings are ignored, so it stays readable in Orca's theme.
- Mindmap and architecture diagrams and math in labels (`$$...$$`) are left out of the bundled
  Mermaid to keep the plugin small; they show Mermaid's error and their source.
- Diagrams draw as you scroll to them (the first 3 on the page at once). A page draws at most 20
  (a changed diagram counts twice), each from up to 20,000 characters of source; past that it
  shows "Not drawn" and the source.

**Everything else**

- Links to web pages open in your browser after Orca asks; links inside the page do nothing.
- Only workspaces on this computer (not SSH or other servers).
- A Markdown file that is a symbolic link shows a short note instead of its target.
- Very large files (about 900 KB of rendered page) leave out unchanged sections.
- A table whose columns were added or removed shows changed rows as removed plus added rows.

## Access and privacy

The plugin's worker runs `git` and reads the Markdown files of the local Orca workspaces on this
computer (any workspace in your list, not only the open one), and the image files those pages show
(PNG, JPEG, GIF, WebP and SVG inside the repository). It sends nothing over the network. It needs
Git 2.24 or newer.

Orca asks you to approve this access when you install: run its own code on this computer, read
your workspace list, keep its own small storage. A change to the plugin's files or access gives a
new fingerprint, so approve again after updating.

## Install details

To pin a version, add it: `orca plugin install Blaylock1988/orca-markdown-diff@v0.1.0`. Without
one, Orca installs the newest release tag (`vX.Y.Z`) from GitHub.

To work on the plugin, clone the repository and install from the folder instead. Use a fresh
clone: do not run `npm install` in it first, because Orca counts every file in the folder.

```
git clone https://github.com/Blaylock1988/orca-markdown-diff
orca plugin install <folder you cloned to>
```

## Development

- **Why `worker-panel` with an HTML panel:** reading git needs Node, so the plugin has a worker
  (`src/worker.ts`, which needs the `trusted-worker` approval). The diff is custom HTML with
  red/green marks inside tables, which Orca's built-in components (the `components` template)
  cannot draw, so the panel is an HTML panel (`src/panel/main.ts`, `"ui": "html"`) that shows HTML
  the worker builds. `panel` alone could not run git; `editor` opens one file, not a branch.
- **Code map:** `src/git.ts` finds the base and the changed files; `src/render/` parses Markdown
  with markdown-it and sanitizes the HTML with an allowlist (raw HTML in Markdown never reaches the
  panel unchecked); `src/diff/` aligns blocks, table rows, list items and words.
- **Images:** the sanitizer turns each image into a placeholder; `src/panel/images.ts` asks the
  worker for it (`mdiff.image`, in chunks under Orca's 1 MiB answer limit) and draws it as a
  `data:` URI in an `<img>`, where SVG scripts do not run. `src/images.ts` resolves the path and
  reads the file from the base commit or the working tree.
- **Diagrams:** a Mermaid block renders as a placeholder that carries its source
  (`src/render/markdown.ts`). `src/panel/diagrams.ts` holds the settings, the page cap and the
  cache; `src/panel/mermaid-frame.ts` runs `vendor/mermaid.js` in an `<iframe sandbox="allow-scripts">`
  without `allow-same-origin`, so Mermaid cannot reach the panel, its `orca` object or the worker,
  and has no network. Mermaid runs with `securityLevel: 'strict'` and SVG-text labels, and a
  diagram cannot change those settings. The SVG comes back as text and is shown only as a base64
  `data:` URI in an `<img>`, where scripts never run and nothing loads.
- **Vendored code:** markdown-it is bundled into `vendor/markdown-it.mjs` (`npm run vendor`) and
  Mermaid into `vendor/mermaid.js` (`npm run vendor:mermaid`, which also rewrites its part of the
  license file), so nothing is installed or downloaded at runtime. `npm install` is only for
  type-checking and rebuilding them.
- **Checks:** `orca plugin test .` runs the tests (diff logic, sanitizer, git base choice, the
  worker against a real temporary repo, diagram settings, cap and sandbox script); `npx tsc -p .`
  type-checks; `orca plugin check .` validates.
- `node_modules` and `.orca` (type files from `orca plugin types`) are for development only and are
  not in git. Install the plugin from a fresh clone that has neither.
- **Releases:** see [RELEASING.md](RELEASING.md); changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). The bundled markdown-it, Mermaid and their dependencies keep their own licenses,
which are reproduced in [vendor/THIRD_PARTY_LICENSES.md](vendor/THIRD_PARTY_LICENSES.md).
