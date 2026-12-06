import { assert, test } from 'orca/testing'
import { richDiff } from './rich-diff.ts'
import { diffHtml } from './html-diff.ts'
import { lineDiff } from './line-diff.ts'
import { sanitizeHtml } from '../render/sanitize.ts'

const changedHtml = (oldText: string, newText: string) =>
  richDiff(oldText, newText)
    .filter((s) => s.status === 'changed')
    .map((s) => s.html)
    .join('\n')

const CARD = (description: string, allowed = '`true`<br>`false`') =>
  [
    '<!--ActivateEvent  -->',
    '|Tag:&nbsp;&nbsp;&nbsp;|ActivateEvent|',
    '|:----|:----|',
    '|Tag Format:|`[ActivateEvent:Value]`|',
    `|Description:|${description}|`,
    `|Allowed Values:|${allowed}|`,
    '|Multiple Tag Allowed:|No|',
    ''
  ].join('\n')

test('unchanged file has no changed segments', () => {
  const text = '# Title\n\nSome text.\n\n' + CARD('Runs actions.')
  assert.equal(richDiff(text, text).every((s) => s.status === 'same'), true)
})

test('a changed table cell is marked inside an intact table', () => {
  const html = changedHtml(CARD('This tag runs nothing.'), CARD('This tag runs the actions right away.'))
  assert.match(html, /^<div class="mdd-block mdd-table-block"><table><thead><tr>/)
  assert.match(html, /<tr class="mdd-row-changed"><td style="text-align:left">Description:<\/td><td style="text-align:left">This tag runs /)
  assert.match(html, /<del class="mdd-del">nothing<\/del><ins class="mdd-ins">the actions right away<\/ins>\./)
  // Other rows are unchanged and plain.
  assert.match(html, /<tr><td style="text-align:left">Multiple Tag Allowed:<\/td><td style="text-align:left">No<\/td><\/tr>/)
  assert.equal((html.match(/<table>/g) ?? []).length, 1)
})

test('a <br> cell change keeps the line breaks and marks the new value', () => {
  const html = changedHtml(CARD('x'), CARD('x', '`true`<br>`false`<br>`auto`'))
  assert.match(html, /<code>true<\/code><br><code>false<\/code><ins class="mdd-ins"><br><code>auto<\/code><\/ins>/)
})

test('an added table row is green and a removed row red', () => {
  const before = '|A|B|\n|-|-|\n|one|1|\n|two|2|\n'
  const after = '|A|B|\n|-|-|\n|one|1|\n|three|3|\n|two|2|\n'
  assert.match(changedHtml(before, after), /<tr class="mdd-row-added"><td>three<\/td><td>3<\/td><\/tr>/)
  assert.match(changedHtml(after, before), /<tr class="mdd-row-removed"><td>three<\/td><td>3<\/td><\/tr>/)
})

test('a new card between cards shows as added blocks, with its hidden comment', () => {
  const before = CARD('First.') + '\n' + CARD('Last.').replace(/ActivateEvent/g, 'Zeta')
  const after = CARD('First.') + '\n' + CARD('Middle.').replace(/ActivateEvent/g, 'Tags') + '\n' + CARD('Last.').replace(/ActivateEvent/g, 'Zeta')
  const segments = richDiff(before, after).filter((s) => s.status === 'changed')
  assert.equal(segments.length, 2)
  assert.match(segments[0].html, /mdd-comment mdd-added">Not shown on the page: <code>&lt;!--Tags --&gt;<\/code><\/div>/)
  assert.match(segments[1].html, /^<div class="mdd-block mdd-added"><table>/)
})

test('a removed comment is labelled as not shown on the page, with a tooltip', () => {
  const html = changedHtml('Text.\n\n<!--Old note-->\n\nMore.\n', 'Text.\n\nMore.\n')
  assert.match(html, /title="HTML comment: invisible on the rendered page[^"]*" class="mdd-comment mdd-removed">Not shown on the page: <code>&lt;!--Old note--&gt;<\/code>/)
  assert.equal(/hidden comment/.test(html), false)
})

test('an added file is fully green and a deleted file fully red', () => {
  const text = '# Head\n\nPara one.\n\n- item\n'
  const added = richDiff('', text)
  assert.equal(added.length, 3)
  assert.equal(added.every((s) => s.status === 'changed' && s.html.includes('mdd-added')), true)
  assert.equal(richDiff(text, '').every((s) => s.html.includes('mdd-removed')), true)
})

test('a reworded paragraph marks only the changed words', () => {
  const html = changedHtml('The quick brown fox jumps.\n', 'The quick red fox jumps.\n')
  assert.equal(html, '<div class="mdd-block mdd-modified"><p>The quick <del class="mdd-del">brown</del><ins class="mdd-ins">red</ins> fox jumps.</p>\n</div>')
})

test('list items are compared one by one', () => {
  const html = changedHtml('- `{A}` - first\n- `{B}` - second\n', '- `{A}` - first\n- `{C}` - third\n- `{B}` - second\n')
  assert.match(html, /<li class="mdd-li-added"><code>\{C\}<\/code> - third<\/li>/)
  assert.equal((html.match(/<ul>/g) ?? []).length, 1)
})

test('word diff keeps whole inline elements together', () => {
  assert.equal(diffHtml('<p>a</p>', '<p>a <strong>b</strong></p>'), '<p>a<ins class="mdd-ins"> <strong>b</strong></ins></p>')
})

test('raw HTML is sanitized', () => {
  const html = richDiff('', '<script>alert(1)</script>\n\n<a href="javascript:alert(1)" onclick="x()">link</a> <img src="x.png" alt="pic">\n')
    .map((s) => s.html)
    .join('')
  assert.equal(/script|onclick|javascript|<img/i.test(html), false)
  assert.match(html, /<a>link<\/a>/)
  assert.match(html, /\[image: pic\]/)
})

test('sanitizer drops comments and unknown tags but keeps their text', () => {
  assert.equal(sanitizeHtml('a<!-- hidden -->b<blink>c</blink><style>p{}</style>d'), 'abcd')
  assert.equal(sanitizeHtml('<a href="https://x.test/?a=1&amp;b=2" title="t">x</a>'), '<a title="t" href="https://x.test/?a=1&amp;b=2">x</a>')
  assert.equal(sanitizeHtml('1 < 2'), '1 &lt; 2')
})

test('diff marks never land inside an attribute that holds a ">"', () => {
  const html = changedHtml('<abbr title="a>b c d">word</abbr> one\n', '<abbr title="a>b X Y">word</abbr> two\n')
  assert.equal(/<[a-z]+\s[^>]*<(del|ins)/.test(html), false)
  assert.match(html, /title="a&gt;b /)
  // The finished segment is already clean: sanitizing it again changes nothing.
  assert.equal(sanitizeHtml(html, true), html)
})

test('sanitizer escapes > and & in kept attributes and drops foreign classes', () => {
  assert.equal(sanitizeHtml('<abbr title="a>b & c &amp; d" class="mdd-del">x</abbr>'), '<abbr title="a&gt;b &amp; c &amp; d">x</abbr>')
  assert.equal(sanitizeHtml('<b class="mdd-del evil">x</b>', true), '<b>x</b>')
  assert.equal(sanitizeHtml('<b class="mdd-del">x</b>', true), '<b class="mdd-del">x</b>')
})

test('a table where every row changed keeps its cell-level marks', () => {
  const table = (suffix: string) =>
    ['|Name|Value|', '|-|-|', ...[1, 2, 3, 4, 5, 6].map((n) => `|Row${n}|number ${n}${suffix}|`)].join('\n') + '\n'
  const html = changedHtml(table(''), table(' updated'))
  assert.equal((html.match(/<table>/g) ?? []).length, 1)
  assert.equal((html.match(/<tr class="mdd-row-changed">/g) ?? []).length, 6)
  assert.equal((html.match(/<ins class="mdd-ins"> updated<\/ins>/g) ?? []).length, 6)
  assert.equal(html.includes('mdd-removed'), false)
})

test('CRLF and LF line endings mixed in one file give no false changes', () => {
  const lf = '# Title\n\nSome text.\n\n|A|B|\n|-|-|\n|1|2|\n'
  const mixed = '# Title\r\n\r\nSome text.\n\r\n|A|B|\r\n|-|-|\n|1|2|\r\n'
  assert.equal(richDiff(lf, mixed).every((s) => s.status === 'same'), true)
  assert.equal(lineDiff(lf, mixed).added, 0)
})

test('line diff counts and groups changes into hunks', () => {
  const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n')
  const after = before.replace('line 2', 'line two').replace('line 17', 'line seventeen')
  const diff = lineDiff(before, after)
  assert.equal(diff.added, 2)
  assert.equal(diff.removed, 2)
  assert.equal(diff.hunks.length, 2)
  assert.deepEqual(diff.hunks[0].lines.map((l) => l.kind).join(''), '  -+   ')
})
