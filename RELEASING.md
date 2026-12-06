# Releasing

`orca plugin install Blaylock1988/orca-markdown-diff` installs the newest `vX.Y.Z` tag, or `main`
when there is no tag. A release is a tag on `main`. This plugin is not in any Orca catalog, so
`orca plugin release-entry` (which prints a catalog entry) is not needed.

1. Branch off `main`.
2. Set the same new version in `orca-plugin.json` and `package.json`.
3. Run `orca plugin check .` and `orca plugin test .`; both must pass. After a Mermaid upgrade
   (`npm run vendor:mermaid`), also check in Orca that a diagram's `%%{init}%%` cannot override
   `securityLevel` or `htmlLabels`: a flowchart with
   `%%{init: {"securityLevel": "loose", "flowchart": {"htmlLabels": true}}}%%` and a label
   `A["<b>x</b>"]` must show the `<b>` tags as text.
4. Add a dated entry to `CHANGELOG.md`.
5. Open a pull request and merge it into `main`.
6. Update your checkout, then tag `main` and push the tag:
   ```
   git checkout main && git pull --ff-only
   git tag -a vX.Y.Z -m "Markdown Diff vX.Y.Z"
   git push origin vX.Y.Z
   ```
7. Publish the release with the changelog entry as its notes:
   `gh release create vX.Y.Z --title "vX.Y.Z" --notes-file <file with the entry>`
8. Check the tag installs: `orca plugin install Blaylock1988/orca-markdown-diff@vX.Y.Z` without
   `--approve` stops at `approval_required` and installs nothing.
