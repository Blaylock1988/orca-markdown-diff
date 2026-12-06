# Changelog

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
