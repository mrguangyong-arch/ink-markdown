import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderMarkdown } from '../src/render'

test('inline and display math render in reading mode with outline text and source lines', () => {
  const source = '# 解 $x_1$\n\n比值 $\\frac{a}{b}$。\n$$\na^2 + b^2 = c^2\n$$\n\n$$y = x$$'
  const { html, headings } = renderMarkdown(source, '测试.md')
  assert.equal((html.match(/class="katex"/g) || []).length, 4)
  assert.equal((html.match(/class="katex-display"/g) || []).length, 2)
  assert.match(html, /data-line="4"/)
  assert.match(html, /<mfrac>/)
  assert.equal(headings[0].text, '解 x_1')
  assert.deepEqual(renderMarkdown(source, '测试.md', true), { html: '', headings })
})

test('invalid math stays readable and escaped, preserving code and prices', () => {
  const { html } = renderMarkdown(
    'Pay $10 or $20. \\$5\\$\n\n`$x$`\n\n```js\n$x$\n```\n\n$\\badmacro{<script>}$',
    'x.md',
  )
  assert.match(html, /Pay \$10 or \$20\. \$5\$/)
  assert.match(html, /<code>\$x\$<\/code>/)
  assert.match(html, /<code[^>]*>\$\\badmacro\{&lt;script&gt;\}\$<\/code>/)
  assert.doesNotMatch(html, /class="katex"|<script>/)
  const blocked = renderMarkdown('$\\includegraphics{https://invalid.test/a.png}$', 'x.md')
  assert.doesNotMatch(blocked.html, /<img|<script>/)
})

test('only Mermaid fences are scheduled for diagram rendering, with safe copyable source', () => {
  const { html } = renderMarkdown(
    '```Mermaid\nflowchart LR\nA --> B\n```\n\n```text\n<img onerror="alert(1)">\n```',
    'x.md',
  )
  assert.equal((html.match(/data-mermaid/g) || []).length, 1)
  assert.match(html, /flowchart LR\nA --&gt; B/)
  assert.doesNotMatch(html, /<img/)
})

test('an unclosed math block does not consume following headings or formula examples', () => {
  const source = '$$broken\n\n## Examples\n\n```md\n$$x$$\n```\n\n$$y$$'
  const { html, headings } = renderMarkdown(source, 'x.md')
  assert.equal(headings[0]?.text, 'Examples')
  assert.match(html, /\$\$broken/)
  assert.equal((html.match(/class="katex-display"/g) || []).length, 1)
})
