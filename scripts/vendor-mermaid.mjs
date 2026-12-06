// Builds vendor/mermaid.js (one classic script that sets `self.mermaid`) from the mermaid
// package pinned in package-lock.json, and rewrites the Mermaid part of
// vendor/THIRD_PARTY_LICENSES.md from what the bundle actually contains.
//
// Left out, to keep the plugin small: KaTeX (math in labels), the ELK layout and Cytoscape
// (mindmap and architecture diagrams). Mermaid loads each of them on demand, so they become a
// module that fails when loaded and Mermaid shows its usual error for that diagram.
//
// Run with `npm run vendor:mermaid` after `npm install`.
import { build } from 'esbuild'
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(root, 'vendor', 'mermaid.js')
const LICENSES = join(root, 'vendor', 'THIRD_PARTY_LICENSES.md')

const LEFT_OUT = /^katex$|\/(elk|cose-bilkent|architectureDiagram)-[A-Z0-9]+\.mjs$/

const leaveOut = {
  name: 'leave-out',
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => (LEFT_OUT.test(args.path) ? { path: args.path, namespace: 'left-out' } : undefined))
    b.onLoad({ filter: /.*/, namespace: 'left-out' }, () => ({
      contents: 'throw new Error("This diagram feature is not included in this Mermaid build.")',
      loader: 'js'
    }))
  }
}

const result = await build({
  stdin: { contents: "import mermaid from 'mermaid'\nself.mermaid = mermaid\n", resolveDir: root, loader: 'js' },
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome120',
  minify: true,
  legalComments: 'eof',
  metafile: true,
  outfile: OUT,
  plugins: [leaveOut],
  logLevel: 'warning'
})

// The packages whose code is in the bundle, read from esbuild's list of inputs.
const packages = new Map()
for (const input of Object.keys(result.metafile.inputs)) {
  const parts = input.split(/[\\/]/)
  const at = parts.lastIndexOf('node_modules')
  if (at < 0) continue
  const name = parts[at + 1].startsWith('@') ? `${parts[at + 1]}/${parts[at + 2]}` : parts[at + 1]
  const dir = join(root, ...parts.slice(0, at + 1 + name.split('/').length))
  packages.set(dir, name)
}

function licenseText(dir) {
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f) && statSync(join(dir, f)).isFile())
  return file ? readFileSync(join(dir, file), 'utf8').replace(/\r\n?/g, '\n').trim() : null
}

// Packages with the same license text share one copy of it.
const groups = new Map()
const listed = [...packages].map(([dir, name]) => {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const text = licenseText(dir)
  if (!text) throw new Error(`${name}: no license file in ${relative(root, dir)}`)
  // A package.json without a license field (khroma): its license file names it.
  const license = typeof pkg.license === 'string' ? pkg.license : /^(the )?mit license/i.test(text) ? 'MIT' : null
  if (!license) throw new Error(`${name}: license unknown`)
  return { name, version: pkg.version, license, text }
})
listed.sort((a, b) => a.name.localeCompare(b.name))
for (const p of listed) {
  const group = groups.get(p.text) ?? []
  group.push(p)
  groups.set(p.text, group)
}

const mermaidVersion = listed.find((p) => p.name === 'mermaid').version
let section =
  `## Mermaid ${mermaidVersion} and the packages it bundles\n\n` +
  '`vendor/mermaid.js` is built with `npm run vendor:mermaid` (`scripts/vendor-mermaid.mjs`) from the\n' +
  'packages below, at the versions pinned in `package-lock.json`. This list is generated from the\n' +
  "build's own list of inputs. Packages with the same license text share one copy of it.\n\n" +
  '| Package | Version | License |\n| --- | --- | --- |\n' +
  listed.map((p) => `| ${p.name} | ${p.version} | ${p.license} |`).join('\n') +
  '\n'
for (const [text, group] of groups) {
  section += `\n### ${group.map((p) => `${p.name} ${p.version}`).join(', ')}\n\n\`\`\`text\n${text}\n\`\`\`\n`
}

const START = '<!-- mermaid-licenses:start -->'
const END = '<!-- mermaid-licenses:end -->'
const doc = readFileSync(LICENSES, 'utf8')
const block = `${START}\n${section}${END}`
const next = doc.includes(START) ? doc.replace(new RegExp(`${START}[\\s\\S]*${END}`), block) : `${doc.trimEnd()}\n\n${block}\n`
writeFileSync(LICENSES, next)

console.log(`vendor/mermaid.js: ${(statSync(OUT).size / 1024 / 1024).toFixed(2)} MB from ${listed.length} packages`)
