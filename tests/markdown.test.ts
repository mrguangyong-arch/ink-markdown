import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderMarkdown, relativePath } from '../src/render'
test('大纲、相对图片、安全链接和任务列表', () => {
  const output = renderMarkdown(
    '# 首行\n\n## A\n## A\n\n![本地](../a.png)\n\n![外部](https://example.com/test.png)\n\n- [x] 任务\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))',
    '目录/文档.md',
  )
  assert.deepEqual(
    output.headings.map((h) => h.id),
    ['首行', 'a', 'a-1'],
  )
  assert.match(output.html, /moye:\/\/image\/a.png/)
  assert.doesNotMatch(output.html, /<script|src="https|href="javascript/)
  assert.match(output.html, /data-task="9" checked/)
  assert.equal(relativePath('目录/文档.md', '../../a.png'), null)
  assert.equal(relativePath('目录/文档.md', 'a%20b.md#x'), '目录/a b.md')
})
