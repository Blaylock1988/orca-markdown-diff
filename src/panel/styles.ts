// Panel styles. Colors come from Orca's theme variables; the red and green washes are
// translucent so they read on light and dark themes alike.
export const STYLES = `
:root {
  --mdd-ins-bg: rgba(46, 160, 67, 0.22);
  --mdd-ins-strong: rgba(46, 160, 67, 0.55);
  --mdd-ins-bar: #2ea043;
  --mdd-del-bg: rgba(248, 81, 73, 0.18);
  --mdd-del-strong: rgba(248, 81, 73, 0.50);
  --mdd-del-bar: #f85149;
  --mdd-mod-bar: #d29922;
}
html.light {
  --mdd-ins-bg: rgba(26, 127, 55, 0.13);
  --mdd-ins-strong: rgba(26, 127, 55, 0.30);
  --mdd-ins-bar: #1a7f37;
  --mdd-del-bg: rgba(207, 34, 46, 0.10);
  --mdd-del-strong: rgba(207, 34, 46, 0.24);
  --mdd-del-bar: #cf222e;
  --mdd-mod-bar: #9a6700;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font: 13px/1.5 var(--orca-font-sans, system-ui, sans-serif);
  color: var(--orca-foreground);
  background: var(--orca-background);
}
button, select { font: inherit; color: inherit; }
.bar { position: sticky; top: 0; z-index: 2; background: var(--orca-background); border-bottom: 1px solid var(--orca-border); padding: 8px 10px; display: grid; gap: 6px; }
.row { display: flex; gap: 6px; align-items: center; min-width: 0; }
.grow { flex: 1; min-width: 0; }
.muted { color: var(--orca-muted-foreground); font-size: 12px; }
.ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
select, .btn { background: var(--orca-secondary); color: var(--orca-secondary-foreground); border: 1px solid var(--orca-input); border-radius: 6px; padding: 2px 8px; height: 26px; }
select { width: 100%; }
.btn { cursor: pointer; white-space: nowrap; }
.btn:hover { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.seg { display: inline-flex; border: 1px solid var(--orca-input); border-radius: 6px; overflow: hidden; }
.seg button { border: 0; background: transparent; padding: 2px 10px; height: 24px; cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--orca-primary); color: var(--orca-primary-foreground); }
.files { list-style: none; margin: 0; padding: 0; max-height: 30vh; overflow: auto; border: 1px solid var(--orca-border); border-radius: 6px; }
.files li { display: flex; gap: 6px; align-items: center; padding: 3px 8px; cursor: pointer; }
.files li:hover { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.files li[aria-selected="true"] { background: var(--orca-accent); color: var(--orca-accent-foreground); font-weight: 600; }
.status { font: 11px/16px var(--orca-font-mono, monospace); width: 16px; text-align: center; border-radius: 3px; flex: none; }
.status.added { background: var(--mdd-ins-strong); }
.status.deleted { background: var(--mdd-del-strong); }
.status.modified, .status.renamed { background: rgba(210, 153, 34, 0.35); }
.counts { font: 11px var(--orca-font-mono, monospace); flex: none; }
.plus { color: var(--mdd-ins-bar); }
.minus { color: var(--mdd-del-bar); }
.message { padding: 16px 12px; color: var(--orca-muted-foreground); }
.error { color: var(--orca-destructive); }

/* Rendered Markdown */
.doc { padding: 4px 14px 40px; overflow-wrap: break-word; }
.doc h1, .doc h2 { border-bottom: 1px solid var(--orca-border); padding-bottom: .25em; }
.doc h1 { font-size: 1.7em; } .doc h2 { font-size: 1.4em; } .doc h3 { font-size: 1.2em; }
.doc h1, .doc h2, .doc h3, .doc h4 { margin: 1em 0 .5em; line-height: 1.25; }
.doc p, .doc ul, .doc ol, .doc pre, .doc blockquote, .doc table { margin: 0 0 .8em; }
.doc a { color: var(--orca-primary); text-decoration: underline; cursor: pointer; }
.doc code { font: .9em var(--orca-font-mono, monospace); font-variant-ligatures: none; background: var(--orca-muted); padding: .1em .35em; border-radius: 4px; }
.doc pre { background: var(--orca-muted); padding: 10px; border-radius: 6px; overflow: auto; }
.doc pre code { background: none; padding: 0; }
.doc blockquote { border-left: 3px solid var(--orca-border); padding-left: 10px; color: var(--orca-muted-foreground); }
.doc hr { border: 0; border-top: 1px solid var(--orca-border); }
.doc table { border-collapse: collapse; display: block; overflow-x: auto; max-width: 100%; }
.doc th, .doc td { border: 1px solid var(--orca-border); padding: 4px 8px; vertical-align: top; }
.doc th { background: var(--orca-muted); }
.mdd-img { color: var(--orca-muted-foreground); font-style: italic; }
.mdd-img-loaded { font-style: normal; color: inherit; display: inline-block; max-width: 100%; vertical-align: top; }
.mdd-img-loaded > .mdd-img-label { display: none; }
.mdd-img-loaded > .mdd-img-label:has(.mdd-del, .mdd-ins) { display: block; font-size: 12px; color: var(--orca-muted-foreground); }
.mdd-img-failed .mdd-img-note { font-style: normal; font-size: 12px; }
.mdd-img-failed .mdd-img-note::before { content: " · "; }
.mdd-img-web { cursor: pointer; text-decoration: underline dotted; }
.mdd-img-web::after { content: " ↗"; font-style: normal; }
.mdd-pic { display: inline-block; position: relative; max-width: 100%; vertical-align: top; line-height: 0; border-radius: 4px; margin: 2px 0; }
.mdd-pic img { max-width: 100%; height: auto; border-radius: 3px; }
.mdd-pic-added, .mdd-pic-removed { padding: 3px; }
.mdd-pic-added { outline: 2px solid var(--mdd-ins-bar); outline-offset: -2px; background: var(--mdd-ins-bg); }
.mdd-pic-removed { outline: 2px solid var(--mdd-del-bar); outline-offset: -2px; background: var(--mdd-del-bg); }
.mdd-pic-pair { display: flex; gap: 8px; align-items: flex-start; flex-wrap: wrap; }
.mdd-pic-pair > .mdd-pic { flex: 1 1 0; min-width: 120px; max-width: calc(50% - 4px); }
.mdd-cap { display: block; line-height: 1.4; font-size: 11px; text-align: center; color: var(--orca-muted-foreground); padding-top: 2px; }
.mdd-ins > .mdd-img-loaded, .mdd-del > .mdd-img-loaded { background: none; }

/* Mermaid diagrams */
.mdd-sandbox { position: fixed; left: -10000px; top: 0; width: 1200px; height: 900px; border: 0; visibility: hidden; }
.mdd-diagram { margin: 0 0 .8em; }
.mdd-dia-view { line-height: 0; }
.mdd-dia-loading .mdd-dia-view:empty { line-height: 1.5; min-height: 2.5em; }
.mdd-dia-loading .mdd-dia-view:empty::before { content: "Drawing diagram…"; color: var(--orca-muted-foreground); font-size: 12px; }
.mdd-dia { display: inline-block; position: relative; max-width: 100%; vertical-align: top; border-radius: 4px; margin: 2px 0; }
.mdd-dia img { display: block; max-width: 100%; height: auto; }
.mdd-dia.mdd-pic-added, .mdd-dia.mdd-pic-removed { padding: 4px; }
.mdd-pic-pair > .mdd-dia { flex: 1 1 0; min-width: 200px; max-width: calc(50% - 4px); }
.mdd-pic-stack { flex-direction: column; align-items: stretch; }
.mdd-pic-stack > .mdd-dia { flex: none; max-width: 100%; }
@media (max-width: 440px) { .mdd-pic-pair > .mdd-dia { max-width: 100%; } }
.mdd-dia-zoom { display: block; max-width: 100%; padding: 0; border: 0; background: none; color: inherit; cursor: zoom-in; border-radius: 3px; }
.mdd-dia-zoom:focus-visible { outline: 2px solid var(--orca-primary); outline-offset: 2px; }
.mdd-zoom { position: fixed; inset: 0; z-index: 10; display: flex; flex-direction: column; background: var(--orca-background); cursor: zoom-out; }
.mdd-zoom-close { flex: none; align-self: flex-end; margin: 6px 8px; padding: 2px 10px; height: 26px; border: 1px solid var(--orca-input); border-radius: 6px; background: var(--orca-secondary); color: var(--orca-secondary-foreground); cursor: pointer; }
.mdd-zoom-close:focus-visible { outline: 2px solid var(--orca-primary); outline-offset: 1px; }
.mdd-zoom-body { flex: 1; overflow: auto; padding: 0 12px 12px; }
.mdd-zoom-body img { display: block; max-width: none; margin: 0 auto; }
.mdd-dia-note { line-height: 1.4; font-size: 12px; padding: 6px 8px; border: 1px dashed var(--orca-border); color: var(--orca-muted-foreground); }
.mdd-dia-detail { display: block; margin-top: 4px; font: 11px/1.4 var(--orca-font-mono, monospace); font-variant-ligatures: none; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--orca-foreground); }
.mdd-dia-note.mdd-pic-added, .mdd-dia-note.mdd-pic-removed { border-style: solid; }
.mdd-dia-toggle { display: block; margin: 4px 0 0; padding: 0; border: 0; background: none; color: var(--orca-muted-foreground); font-size: 12px; cursor: pointer; text-decoration: underline dotted; }
.mdd-dia-toggle:hover { color: var(--orca-foreground); }
.mdd-diagram > .mdd-diagram-src { display: none; margin: 4px 0 0; }
.mdd-diagram.mdd-dia-open > .mdd-diagram-src { display: block; }

/* Changes */
.mdd-ins { background: var(--mdd-ins-strong); text-decoration: none; border-radius: 2px; }
.mdd-del { background: var(--mdd-del-strong); text-decoration: line-through; text-decoration-color: var(--mdd-del-bar); border-radius: 2px; }
.mdd-del + .mdd-ins { margin-left: 3px; }
.mdd-block { border-left: 3px solid transparent; padding: 2px 0 2px 8px; margin: 0 0 .8em -11px; border-radius: 2px; }
.mdd-block > :last-child, .mdd-block table:last-child { margin-bottom: 0; }
.mdd-added { background: var(--mdd-ins-bg); border-left-color: var(--mdd-ins-bar); }
.mdd-removed { background: var(--mdd-del-bg); border-left-color: var(--mdd-del-bar); }
.mdd-modified, .mdd-table-block { border-left-color: var(--mdd-mod-bar); }
.mdd-row-added > td, .mdd-row-added > th, .mdd-li-added { background: var(--mdd-ins-bg); }
.mdd-row-removed > td, .mdd-row-removed > th, .mdd-li-removed { background: var(--mdd-del-bg); }
.mdd-row-removed > td, .mdd-row-removed > th, .mdd-li-removed { text-decoration: line-through; text-decoration-color: var(--mdd-del-bar); }
.mdd-row-added > :first-child { box-shadow: inset 3px 0 var(--mdd-ins-bar); }
.mdd-row-removed > :first-child { box-shadow: inset 3px 0 var(--mdd-del-bar); }
.mdd-row-changed > :first-child { box-shadow: inset 3px 0 var(--mdd-mod-bar); }
.mdd-comment { font: 10px var(--orca-font-mono, monospace); font-variant-ligatures: none; color: var(--orca-muted-foreground); opacity: .85; padding: 2px 8px; margin: 0 0 4px -11px; border-left-width: 3px; border-left-style: solid; }
.mdd-comment code { font: inherit; color: inherit; background: none; padding: 0; }
.gap { display: block; width: calc(100% + 22px); margin: 0 -11px .8em; padding: 4px; border: 1px dashed var(--orca-border); border-radius: 6px; background: transparent; color: var(--orca-muted-foreground); cursor: pointer; font-size: 12px; }
.gap-note { margin: 0 0 .8em; padding: 4px; text-align: center; font-size: 12px; color: var(--orca-muted-foreground); }
.gap:hover { background: var(--orca-accent); color: var(--orca-accent-foreground); }

/* Line diff */
.lines { font: 12px/1.45 var(--orca-font-mono, monospace); font-variant-ligatures: none; padding: 6px 0 40px; }
.hunk { border-top: 1px solid var(--orca-border); margin-top: 8px; }
.line { display: grid; grid-template-columns: 3.2em 3.2em 1.2em 1fr; white-space: pre-wrap; overflow-wrap: anywhere; }
.line .n { color: var(--orca-muted-foreground); text-align: right; padding-right: 6px; user-select: none; }
.line.add { background: var(--mdd-ins-bg); }
.line.del { background: var(--mdd-del-bg); }
`
