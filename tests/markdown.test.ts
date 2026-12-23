import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchKeys, render, type Block } from '../src/lib/markdown.ts'

const titles: Record<string, string> = { trip: 'id-1' }
const run = (source: string) => render(source, (t) => titles[t.toLowerCase()])
const html = (source: string) => run(source).blocks.map((b) => (b.kind === 'html' ? b.html : `{${b.kind}:${b.source}}`)).join('')

test('wiki links', () => {
  assert.equal(html('[[Trip]]'), '<p><a class="wikilink" href="/n/id-1">Trip</a></p>\n')
  assert.match(html('[[Trip#Day 1|the plan]]'), /href="\/n\/id-1#day-1">the plan</)
  assert.match(html('[[#Day 1]]'), /href="#day-1">Day 1</)
  assert.match(html('[[No "x" <b>]]'), /class="wikilink dead".*data-new-note="No &quot;x&quot; &lt;b&gt;"/)
  assert.equal(html('`[[Trip]]`'), '<p><code>[[Trip]]</code></p>\n')
})

test('math, but not prices', () => {
  assert.match(html('so $a_1 < b$ holds'), /<span data-math="inline">a_1 &lt; b<\/span>/)
  assert.match(html('$$\nx^2\n$$'), /<span data-math="block">x\^2<\/span>/)
  assert.match(html('```math\nx\n```'), /data-math="block"/)
  assert.doesNotMatch(html('from $5 to $10 and \\$x'), /data-math/)
})

test('callouts', () => {
  assert.match(html('> [!WARNING] Hot *pan*\n> Use a cloth.'), /<blockquote class="callout callout-warning">\n<p class="callout-title">Hot <em>pan<\/em><\/p>\n<p>Use a cloth\.<\/p>/)
  assert.match(html('> [!tip]'), /callout-tip">\n<p class="callout-title">Tip<\/p>\n<\/blockquote>/)
  assert.doesNotMatch(html('> [!nonsense]\n> x'), /callout/)
})

test('tasks know their line inside the block', () => {
  const { blocks } = run('intro\n\n- [ ] one\n- [x] two\n  - [ ] deep')
  assert.equal(blocks[1].line, 2)
  const text = blocks[1].kind === 'html' ? blocks[1].html : ''
  assert.deepEqual([...text.matchAll(/data-task="(\d)"/g)].map((m) => m[1]), ['0', '1', '2'])
  assert.equal(text.match(/ checked/g)?.length, 1)
})

test('GFM, footnotes and extras', () => {
  const out = html('| a | b |\n|--:|---|\n| 1 | ~~2~~ |\n\nx[^1] ==m== H~2~O x^2^ :rocket: www.example.com. README.md\n\nTerm\n: Meaning\n\n[^1]: note')
  for (const part of ['<th align="right">a</th>', '<s>2</s>', 'footnote-ref', '<mark>m</mark>', 'H<sub>2</sub>O', 'x<sup>2</sup>', '🚀', '<a href="http://www.example.com">www.example.com</a>. README.md', '<dt>Term</dt>', 'footnotes-list'])
    assert.ok(out.includes(part), `${part} in ${out}`)
})

test('headings have unique addresses, and lines count the front matter', () => {
  const { headings, blocks } = run('---\ntitle: X\ntags: [a, b]\n---\n# Größe & [link](x)\n\n# Images\n# Images')
  assert.deepEqual(headings.map((h) => [h.slug, h.line]), [['größe-link', 4], ['images', 6], ['images-1', 7]])
  assert.match(blocks[0].kind === 'html' ? blocks[0].html : '', /<dt>tags<\/dt><dd>a, b<\/dd>/)
  assert.equal(run('---\n\ntext').blocks.length, 2)
})

test('figures are blocks of their own; open HTML keeps its content together', () => {
  assert.deepEqual(run('```plot\ny = x\n```\n\n```mermaid\nx\n```').blocks, [{ kind: 'plot', source: 'y = x\n', line: 0 }, { kind: 'mermaid', source: 'x\n', line: 4 }])
  const details = run('<details>\n<summary>More</summary>\n\n**bold**\n\n</details>\n\nafter').blocks
  assert.equal(details.length, 2)
  assert.match(html('- a\n  ```plot\n  y = "<x>"\n  ```'), /<div data-figure="plot">y = &quot;&lt;x&gt;&quot;\n<\/div>/)
})

test('an edited figure keeps its key, also when text is added above it', () => {
  const plot = (source: string): Block => ({ kind: 'plot', source, line: 0 })
  const text = (html: string): Block => ({ kind: 'html', html, line: 0 })
  const first = matchKeys([], [text('a'), plot('1'), plot('2')])
  const second = matchKeys(first, [text('new'), text('a'), plot('1x'), plot('2')])
  assert.equal(second[2].key, first[1].key)
  assert.equal(second[3].key, first[2].key)
  assert.equal(second[1].key, first[0].key)
  assert.equal(new Set(second.map((b) => b.key)).size, 4)
})
