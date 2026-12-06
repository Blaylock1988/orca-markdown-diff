# Changelog

## 0.3.0 - 2026-12-05

- Draws `` ```mermaid `` blocks as diagrams in the rendered page, as GitHub does. Mermaid 12.3.0 is
  bundled with the plugin and loads only when a file has a diagram.
- Frames an added diagram in green and a removed one red. A changed diagram shows before and after
  side by side, also inside a list item or a quote, or before above after when either is too wide
  to read at half the panel. Clicking a diagram opens it full size in the panel; Esc or a click
  closes it. **Show source** under each diagram reveals the
  Mermaid text, with changed words marked. A diagram with a mistake shows Mermaid's error and its
  source.
- Draws diagrams for Orca's dark or light theme, and again when the theme changes. Draws them as
  you scroll to them, keeps each one drawn, and draws at most 20 per page, each from up to 20,000
  characters of source; past that the page says "Not drawn" and shows the source. If Mermaid fails
  to load, the waiting diagrams say so at once, and the next look tries again.
- Runs Mermaid in a sandboxed frame that cannot reach Orca or the network, with Mermaid's strict
  security level and plain SVG text labels. A diagram cannot change those settings. The finished
  diagram is shown only as an image, where nothing in it can run.
- Leaves mindmap and architecture diagrams and math in labels out of the bundled Mermaid to keep
  the plugin small; they show Mermaid's error and their source.

## 0.2.0 - 2026-12-05

- Shows images stored in the repository inside the rendered page (PNG, JPEG, GIF, WebP and SVG).
  The old page reads them from the base commit, the new page from the working tree.
- Frames an added image in green and a removed one in red. An image whose file changed shows
  before and after side by side, and a changed alt text is marked word by word. An image deleted
  in the branch but still named on the page shows in a red frame, and images moved together with
  their Markdown file show unchanged.
- Loads images as you scroll to them, up to 2 MB each and 20 MB per page. Shows "image not
  found" for a missing file and "too large to preview" past the limits.
- Refuses image paths that leave the repository or enter its `.git` folder, symbolic links and
  other file types. SVG is drawn only through `<img>`, where its scripts do not run.
- Keeps images on screen while the panel reloads by itself; press Refresh after replacing an
  image without editing its Markdown file.
- Web images stay a placeholder you can click to open in your browser, because Orca gives plugin
  panels no network access.

## 0.1.2 - 2026-12-05

- Adds a plugin icon, shown beside the plugin's name in Orca.
- Adds a banner, new screenshots on sample content, and a social preview image for the
  repository page. The README is reorganized around them.

## 0.1.1 - 2026-12-05

- Labels changed HTML comments "Not shown on the page: `<!--Tags-->`" (was "hidden comment: Tags"), in
  smaller muted text with a tooltip, so it reads as a note about something invisible.

## 0.1.0 - 2026-12-05

First release.

- Adds a right-sidebar panel that shows a workspace's changed Markdown files as a rendered diff,
  like GitHub's rich diff: headings, tables, lists and code look like the finished page, removed
  text is red and struck through, added text is green.
- Compares tables row by row and cell by cell, and shows changed hidden HTML comments as a small
  note.
- Offers a **Changes** view (changed parts with context), a **Whole file** view and a plain
  line-by-line **Lines** view.
- Follows the open workspace, or any workspace you pick. Works before anything is pushed, because
  it reads git locally.
- Fixes from the first code review:
  - adds the MIT license and third-party license notices;
  - escapes more characters in the page's HTML and sanitizes finished diff text again;
  - checks that the workspace folder exists before running git;
  - pairs tables by best row similarity, so tables with every row changed keep their cell marks;
  - does not follow symbolic links;
  - ignores out-of-date file answers in the panel;
  - runs at most 8 git commands at once;
  - guards git refs against being read as options.
