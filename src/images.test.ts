/// <reference types="node" />
// Images: path rules, size caps, and the worker reading them from git and the working tree.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { test as nodeTest } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker.ts'
import { MAX_IMAGE_BYTES, isInside, resolveImage } from './images.ts'
import { PageImages, fetchImage, imageChange, pictureHtml, type Request } from './panel/images.ts'
import { richDiff } from './diff/rich-diff.ts'

// Tiny stand-ins: only their bytes matter, the panel never decodes them in tests.
const PNG_A = Buffer.from('89504e470d0a1a0a0000000d49484452aaaa', 'hex')
const PNG_B = Buffer.from('89504e470d0a1a0a0000000d49484452bbbb', 'hex')
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="9" height="9"/></svg>'

test('image paths resolve inside the repository only', () => {
  const ok = (md: string, src: string) => {
    const ref = resolveImage(md, src)
    return ref.ok ? ref.path : `${ref.result.status}: ${'message' in ref.result ? ref.result.message : ''}`
  }
  assert.equal(ok('docs/guide.md', 'img/a.png'), 'docs/img/a.png')
  assert.equal(ok('docs/guide.md', './img/a%20b.PNG?raw=1#x'), 'docs/img/a b.PNG')
  assert.equal(ok('docs/guide.md', '../shots/a.webp'), 'shots/a.webp')
  assert.equal(ok('docs/guide.md', '/assets/logo.svg'), 'assets/logo.svg')
  for (const src of ['../../outside.png', '..\\..\\outside.png', 'img/../../../x.png', 'C:/Windows/x.png', 'C:\\x.png', '//server/share/x.png', 'file:///etc/x.png']) {
    assert.match(ok('docs/guide.md', src), /^refused: outside this repository/, src)
  }
  // Percent-encoded dots and backslashes are decoded before the check.
  for (const src of ['%2e%2e/%2e%2e/outside.png', '%2E%2E%2F%2E%2E%2Foutside.png', '..%5c..%5coutside.png', 'img%5c..%5c..%5c..%5cx.png']) {
    assert.match(ok('docs/guide.md', src), /^refused: outside this repository/, src)
  }
  // A folder whose name only starts with two dots is inside.
  assert.equal(ok('docs/guide.md', '../..assets/a.png'), '..assets/a.png')
  assert.equal(ok('guide.md', '..foo/a.png'), '..foo/a.png')
  for (const src of ['.git/x.png', '../.git/x.png', 'sub/.GIT/x.png', '/.Git/objects/x.png', '.git./x.png', '.git%20/x.png']) {
    assert.match(ok('docs/guide.md', src), /^refused: inside the \.git folder/, src)
  }
  assert.equal(ok('a.md', '.github/logo.png'), '.github/logo.png')
  assert.match(ok('a.md', 'https://example.com/x.png'), /^refused: web images/)
  assert.match(ok('a.md', 'notes.txt'), /^unsupported: image type not shown/)
  assert.match(ok('a.md', 'x.bmp'), /^unsupported/)
})

test('a path counts as inside unless it climbs out of the root', () => {
  for (const inside of ['a.png', '..foo\\a.png', '..foo/a.png', 'img\\..b.png']) assert.equal(isInside(inside), true, inside)
  for (const outside of ['', '..', '..\\x.png', '../x.png', '/x.png']) assert.equal(isInside(outside), false, outside)
})

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mdiff-img-'))
  const run = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  run('init', '-q', '-b', 'main')
  run('config', 'user.email', 'test@example.com')
  run('config', 'user.name', 'Test')
  run('config', 'core.autocrlf', 'false')
  mkdirSync(join(dir, 'docs', 'img'), { recursive: true })
  writeFileSync(join(dir, 'docs', 'img', 'changed.png'), PNG_A)
  writeFileSync(join(dir, 'docs', 'img', 'same.png'), PNG_A)
  writeFileSync(join(dir, 'docs', 'img', 'removed.png'), PNG_A)
  writeFileSync(join(dir, 'docs', 'img', 'deleted.png'), PNG_A)
  writeFileSync(join(dir, 'docs', 'Guide.md'), '# Guide\n\n![Old](img/removed.png)\n\n![Shot](img/changed.png)\n\n![Same](img/same.png)\n\n![Gone](img/deleted.png)\n')
  run('add', '.')
  // Symbolic links made from git objects alone, so no OS privilege is needed: a file link and
  // a folder link, both pointing out of the repository.
  const link = (path: string, target: string) => {
    const hash = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: dir, input: target }).toString().trim()
    run('update-index', '--add', '--cacheinfo', `120000,${hash},${path}`)
  }
  link('docs/img/committed-link.png', '../../../secret.png')
  link('docs/linked', '../..')
  run('commit', '-q', '-m', 'base')
  run('checkout', '-q', '-b', 'docs/images')
  writeFileSync(join(dir, 'docs', 'img', 'changed.png'), PNG_B)
  writeFileSync(join(dir, 'docs', 'img', 'added.png'), PNG_B)
  writeFileSync(join(dir, 'docs', 'img', 'logo.svg'), SVG)
  writeFileSync(join(dir, 'docs', 'img', 'big.png'), Buffer.alloc(MAX_IMAGE_BYTES + 1))
  writeFileSync(join(dir, 'docs', 'img', 'large.png'), Buffer.alloc(1024 * 1024, 7)) // two chunks
  rmSync(join(dir, 'docs', 'img', 'removed.png'))
  rmSync(join(dir, 'docs', 'img', 'deleted.png'))
  writeFileSync(
    join(dir, 'docs', 'Guide.md'),
    '# Guide\n\nNew words.\n\n![Shot](img/changed.png)\n\n![Same](img/same.png)\n\n![Gone](img/deleted.png)\n\n![New](img/added.png)\n'
  )
  return dir
}

async function workerFor(dir: string) {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own'],
    results: {
      'workspace.readContext': { workspaceId: 'ws1', branch: 'docs/images', displayName: 'images', terminals: [] },
      'workspace.list': {
        workspaces: [{ id: 'ws1', kind: 'worktree', name: 'images', path: dir, branch: 'refs/heads/docs/images', hostId: 'local' }],
        truncated: false
      }
    }
  })
  return mountWorker(main, { host })
}

test('the worker reads old images from the base commit and new ones from the working tree', async () => {
  const dir = makeRepo()
  try {
    const worker = await workerFor(dir)
    const request: Request = (input) => worker.request('mdiff.image', input)
    const image = (src: string, side: 'old' | 'new', compare = false) => worker.request('mdiff.image', { path: 'docs/Guide.md', src, side, compare })

    const old = await image('img/removed.png', 'old')
    assert.equal(old.status, 'ok')
    assert.equal(old.status === 'ok' && Buffer.from(old.data, 'base64').equals(PNG_A), true)
    // Removed from the working tree: not found there.
    assert.deepEqual(await image('img/removed.png', 'new'), { status: 'missing', message: 'image not found: docs/img/removed.png' })
    assert.deepEqual(await image('img/nothing.png', 'new'), { status: 'missing', message: 'image not found: docs/img/nothing.png' })

    // Orca refuses answers holding `undefined`: every answer survives a JSON round trip unchanged.
    assert.deepEqual(JSON.parse(JSON.stringify(old)), old)

    // The unchanged line that shows a changed image is a change, so the Changes view shows it.
    const guide = await worker.request('mdiff.file', { path: 'docs/Guide.md' })
    const shot = guide.segments.find((s) => s.html.includes('img/changed.png'))
    assert.equal(shot?.status, 'changed')
    assert.equal(guide.segments.find((s) => s.html.includes('img/same.png'))?.status, 'same')

    // Deleted in the branch but still named by an unchanged line: shown as removed, from the base.
    assert.equal(guide.segments.find((s) => s.html.includes('img/deleted.png'))?.status, 'changed')
    const page = new PageImages(request, 'docs/Guide.md')
    assert.deepEqual(await page.picture('img/deleted.png', 'same'), {
      kind: 'single',
      change: 'removed',
      uri: `data:image/png;base64,${PNG_A.toString('base64')}`
    })
    // Never there at all: still "not found".
    assert.deepEqual(await page.picture('img/nothing.png', 'same'), { kind: 'error', message: 'image not found: docs/img/nothing.png' })

    const changed = await image('img/changed.png', 'new', true)
    assert.equal(changed.status === 'ok' && changed.old, 'changed')
    const same = await image('img/same.png', 'new', true)
    assert.equal(same.status === 'ok' && same.old, 'same')
    const added = await image('img/added.png', 'new', true)
    assert.equal(added.status === 'ok' && added.old, 'missing')

    const escape = await image('../../secret.png', 'new')
    assert.equal(escape.status, 'refused')
    // Symbolic links in the base commit: a file link is refused, a folder link is not followed.
    assert.deepEqual(await image('img/committed-link.png', 'old'), {
      status: 'refused',
      message: 'docs/img/committed-link.png is a symbolic link, so it is not shown'
    })
    assert.deepEqual(await image('linked/secret.png', 'old'), { status: 'missing', message: 'image not found: docs/linked/secret.png' })
    // A real folder named `..assets` is read, not taken for a climb out of the repository.
    mkdirSync(join(dir, '..assets'))
    writeFileSync(join(dir, '..assets', 'dots.png'), PNG_A)
    assert.equal((await image('../..assets/dots.png', 'new')).status, 'ok')

    const big = await image('img/big.png', 'new')
    assert.equal(big.status, 'too-large')
    assert.match(big.status === 'too-large' ? big.message : '', /too large to preview: docs\/img\/big\.png \(2 MB, the limit is 2 MB\)/)

    // A 1 MB image comes in two answers, each under Orca's 1 MiB answer limit.
    const first = await image('img/large.png', 'new')
    assert.equal(first.status === 'ok' && first.next !== null && JSON.stringify(first).length < 1024 * 1024, true)
    const whole = await fetchImage(request, { path: 'docs/Guide.md', src: 'img/large.png', side: 'new' })
    assert.equal(whole.ok && Buffer.from(whole.uri.split(',')[1], 'base64').equals(Buffer.alloc(1024 * 1024, 7)), true)

    // SVG is only ever sent as base64 and drawn through <img src="data:...">.
    const svg = await image('img/logo.svg', 'new')
    assert.equal(svg.status === 'ok' && svg.mime, 'image/svg+xml')
    assert.equal(JSON.stringify(svg).includes('<svg'), false)
    const loaded = await fetchImage(request, { path: 'docs/Guide.md', src: 'img/logo.svg', side: 'new' })
    const html = pictureHtml({ kind: 'single', change: 'added', uri: loaded.ok ? loaded.uri : '' }, 'Logo', undefined)
    assert.match(html, /^<span class="mdd-pic mdd-pic-added"><img src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+" alt="Logo"><\/span>$/)
    assert.equal(html.includes('<svg') || html.includes('<script'), false)

    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

/** Windows creates file symbolic links only with a privilege (Developer Mode or admin). */
function canSymlink(): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'mdiff-link-'))
  try {
    writeFileSync(join(dir, 'target'), '')
    symlinkSync(join(dir, 'target'), join(dir, 'link'), 'file')
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

nodeTest(
  'a symbolic link to an image in the working tree is not followed',
  { skip: canSymlink() ? false : 'this system needs a privilege to create symbolic links' },
  async () => {
    const dir = makeRepo()
    const outside = join(dir, '..', `mdiff-outside-${process.pid}.png`)
    try {
      writeFileSync(outside, PNG_A)
      symlinkSync(outside, join(dir, 'docs', 'img', 'link.png'), 'file')
      const worker = await workerFor(dir)
      const link = await worker.request('mdiff.image', { path: 'docs/Guide.md', src: 'img/link.png', side: 'new' })
      assert.equal(link.status, 'refused')
      await worker.deactivate()
    } finally {
      rmSync(dir, { recursive: true, force: true })
      rmSync(outside, { force: true })
    }
  }
)

test('a linked folder in the working tree that leads out of the repository is refused', async () => {
  const dir = makeRepo()
  const outside = mkdtempSync(join(tmpdir(), 'mdiff-outside-'))
  try {
    writeFileSync(join(outside, 'secret.png'), PNG_A)
    // A junction on Windows needs no privilege; elsewhere this is an ordinary folder link.
    symlinkSync(outside, join(dir, 'docs', 'img', 'out'), 'junction')
    const worker = await workerFor(dir)
    const link = await worker.request('mdiff.image', { path: 'docs/Guide.md', src: 'img/out/secret.png', side: 'new' })
    assert.deepEqual(link, { status: 'refused', message: 'outside this repository: docs/img/out/secret.png' })
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

test('a Markdown file moved with its images shows the unchanged ones unchanged', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mdiff-move-'))
  const run = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  try {
    run('init', '-q', '-b', 'main')
    run('config', 'user.email', 'test@example.com')
    run('config', 'user.name', 'Test')
    run('config', 'core.autocrlf', 'false')
    mkdirSync(join(dir, 'old', 'img'), { recursive: true })
    const text = '# Page\n\nIntro line one.\n\nIntro line two.\n\n![Kept](img/kept.png)\n\n![Edited](img/edited.png)\n'
    writeFileSync(join(dir, 'old', 'Page.md'), text)
    writeFileSync(join(dir, 'old', 'img', 'kept.png'), PNG_A)
    writeFileSync(join(dir, 'old', 'img', 'edited.png'), PNG_A)
    run('add', '.')
    run('commit', '-q', '-m', 'base')
    run('checkout', '-q', '-b', 'docs/images')
    run('mv', 'old', 'new')
    writeFileSync(join(dir, 'new', 'Page.md'), text.replace('line two', 'line 2'))
    writeFileSync(join(dir, 'new', 'img', 'edited.png'), PNG_B)
    run('commit', '-q', '-am', 'move')

    const worker = await workerFor(dir)
    const files = await worker.request('mdiff.files')
    assert.deepEqual(files.files.map((f) => [f.path, f.oldPath, f.status]), [['new/Page.md', 'old/Page.md', 'renamed']])
    const page = await worker.request('mdiff.file', { path: 'new/Page.md' })
    assert.equal(page.segments.find((s) => s.html.includes('img/kept.png'))?.status, 'same')
    assert.equal(page.segments.find((s) => s.html.includes('img/edited.png'))?.status, 'changed')

    const pictures = new PageImages((input) => worker.request('mdiff.image', input), 'new/Page.md')
    assert.deepEqual(await pictures.picture('img/kept.png', 'same'), {
      kind: 'single',
      change: 'same',
      uri: `data:image/png;base64,${PNG_A.toString('base64')}`
    })
    assert.equal((await pictures.picture('img/edited.png', 'same')).kind, 'pair')
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the page shows a changed image side by side and frames added and removed ones', async () => {
  const uri = (n: number) => `data:image/png;base64,${Buffer.from([n]).toString('base64')}`
  const answers: Record<string, { n: number; old?: 'same' | 'changed' | 'missing' } | null> = {
    'new img/changed.png': { n: 2, old: 'changed' },
    'old img/changed.png': { n: 1 },
    'new img/added.png': { n: 3, old: 'missing' },
    'old img/removed.png': { n: 4 },
    'new img/same.png': { n: 5, old: 'same' },
    'new img/gone.png': null
  }
  const calls: string[] = []
  const request: Request = async ({ side, src }) => {
    calls.push(`${side} ${src}`)
    const answer = answers[`${side} ${src}`]
    if (!answer) return { status: 'missing', message: `image not found: ${src}` }
    return { status: 'ok', mime: 'image/png', size: 1, data: uri(answer.n).split(',')[1], next: null, old: answer.old }
  }
  const page = new PageImages(request, 'Guide.md')

  const pair = await page.picture('img/changed.png', 'same')
  assert.deepEqual(pair, { kind: 'pair', before: uri(1), after: uri(2) })
  const pairHtml = pictureHtml(pair, 'Shot', undefined)
  assert.match(pairHtml, /<span class="mdd-pic mdd-pic-removed"><img src="data:image\/png;base64,AQ==" alt="Shot"><span class="mdd-cap">before<\/span><\/span>/)
  assert.match(pairHtml, /<span class="mdd-pic mdd-pic-added"><img src="data:image\/png;base64,Ag==" alt="Shot"><span class="mdd-cap">after<\/span><\/span>/)

  assert.deepEqual(await page.picture('img/added.png', 'added'), { kind: 'single', change: 'added', uri: uri(3) })
  assert.deepEqual(await page.picture('img/removed.png', 'removed'), { kind: 'single', change: 'removed', uri: uri(4) })
  assert.deepEqual(await page.picture('img/same.png', 'same'), { kind: 'single', change: 'same', uri: uri(5) })
  assert.deepEqual(await page.picture('img/gone.png', 'same'), { kind: 'error', message: 'image not found: img/gone.png' })
  assert.match(pictureHtml({ kind: 'single', change: 'removed', uri: uri(4) }, 'Old', '50%'), /class="mdd-pic mdd-pic-removed"><img [^>]*style="width:50%"/)

  // Each image is fetched once per page.
  await page.picture('img/added.png', 'added')
  assert.equal(calls.filter((c) => c === 'new img/added.png').length, 1)
})

test('a page stops loading images past its byte budget', async () => {
  let served = 0
  const request: Request = async ({ limit }) => {
    const size = 8 * 1024 * 1024
    if (limit !== undefined && size > limit) return { status: 'too-large', size, message: 'too large to preview' }
    served++
    return { status: 'ok', mime: 'image/png', size, data: 'AA==', next: null }
  }
  const page = new PageImages(request, 'Guide.md')
  const results = []
  for (const n of ['a', 'b', 'c', 'd']) results.push(await page.picture(`${n}.png`, 'added'))
  assert.equal(served, 2)
  assert.deepEqual(results.map((r) => r.kind), ['single', 'single', 'error', 'error'])
})

test('the panel refuses answers that are not images', async () => {
  const request: Request = async () => ({ status: 'ok', mime: 'text/html', size: 1, data: 'PGI+', next: null })
  const loaded = await fetchImage(request, { path: 'a.md', src: 'x.png', side: 'new' })
  assert.deepEqual(loaded, { ok: false, message: 'not an image' })
})

const changed = (oldText: string, newText: string) =>
  richDiff(oldText, newText)
    .filter((s) => s.status === 'changed')
    .map((s) => s.html)
    .join('\n')

test('images become placeholders the diff marks as added, removed or re-pointed', () => {
  const added = changed('# T\n', '# T\n\n![Chart](img/chart.png)\n')
  assert.match(added, /<div class="mdd-block mdd-added"><p><span class="mdd-img" data-src="img\/chart.png">\[image: Chart\]<\/span><\/p>/)
  const removed = changed('# T\n\n![Chart](img/chart.png)\n', '# T\n')
  assert.match(removed, /<div class="mdd-block mdd-removed"><p><span class="mdd-img" data-src="img\/chart.png">/)

  const moved = changed('See ![Chart](img/a.png) here.\n', 'See ![Chart](img/b.png) here.\n')
  assert.match(moved, /<del class="mdd-del"><span class="mdd-img" data-src="img\/a.png">\[image: Chart\]<\/span><\/del><ins class="mdd-ins"><span class="mdd-img" data-src="img\/b.png">\[image: Chart\]<\/span><\/ins>/)

  const alt = changed('See ![Old chart](img/a.png) here.\n', 'See ![New chart](img/a.png) here.\n')
  assert.match(alt, /<span class="mdd-img" data-src="img\/a.png">\[image: <del class="mdd-del">Old<\/del><ins class="mdd-ins">New<\/ins> chart\]<\/span>/)

  // Raw HTML images too, with a width; web images keep their address; data: and other schemes load nothing.
  const raw = changed('x\n', 'x\n\n<img src="img/c.png" width="50%" alt="C" onerror="alert(1)"> ![W](https://example.com/w.png) ![D](data:image/png;base64,AAAA)\n')
  assert.match(raw, /<span class="mdd-img" data-src="img\/c.png" data-width="50%">\[image: C\]<\/span>/)
  assert.match(raw, /<span class="mdd-img" data-src="https:\/\/example.com\/w.png">\[image: W\]<\/span>/)
  assert.match(raw, /<span class="mdd-img">\[image: D\]<\/span>/)
  assert.equal(raw.includes('onerror'), false)

  // A Markdown file cannot plant its own placeholder.
  const forged = changed('x\n', 'x\n\n<span class="mdd-img" data-src="../../x.png">y</span>\n')
  assert.equal(forged.includes('data-src'), false)
})

test('the panel reads the change from the marks around an image', () => {
  const at = (...matches: string[]) => ({ closest: (selector: string) => (selector.split(', ').some((s) => matches.includes(s)) ? {} : null) })
  assert.equal(imageChange(at('.mdd-del')), 'removed')
  assert.equal(imageChange(at('.mdd-removed')), 'removed')
  assert.equal(imageChange(at('.mdd-row-added')), 'added')
  assert.equal(imageChange(at('.mdd-ins')), 'added')
  assert.equal(imageChange(at()), 'same')
})
