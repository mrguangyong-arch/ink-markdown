// Run on demand with pnpm exec tsx --test tests/library-benchmark.ts.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Library } from '../desktop/library'

async function timed<T>(work: () => Promise<T>) {
  const start = performance.now()
  const value = await work()
  return { value, ms: Math.round((performance.now() - start) * 10) / 10 }
}

for (const [count, bytes] of [
  [100, 1024],
  [1000, 2048],
  [5000, 4096],
]) {
  test(`库性能 · ${count} 篇 × ${bytes} 字节`, async (t) => {
    const root = await fs.mkdtemp(path.join(tmpdir(), 'inky-benchmark-'))
    t.after(() => fs.rm(root, { recursive: true, force: true }))
    const text = '文'.repeat(Math.floor((bytes - 32) / 3)) + '\n'
    for (let start = 0; start < count; start += 100) {
      const dir = path.join(root, '笔记 ' + start)
      await fs.mkdir(dir)
      await Promise.all(
        Array.from({ length: 100 }, (_, i) => {
          const body = text + 'doc-' + (start + i)
          return fs.writeFile(
            path.join(dir, i + '.md'),
            body + ' '.repeat(bytes - Buffer.byteLength(body)),
          )
        }),
      )
    }
    const library = new Library(root)
    const listing = await timed(() => library.list())
    const files = listing.value.filter((f) => !f.folder)
    assert.equal(files.length, count)
    const cold = await timed(() => library.search('doc-' + (count - 1)))
    assert.equal(cold.value[0]?.path, files.at(-1)?.path)
    const warm = await timed(() => library.search('doc-' + (count - 2)))
    assert.equal(warm.value[0]?.path, files.at(-2)?.path)
    const original = await library.read(files[0].path)
    const save = await timed(() => library.write({ ...original, text: '已修改' }))
    const refreshed = await timed(() => library.search('已修改'))
    assert.equal(refreshed.value[0]?.path, original.path)
    const cancelled = await timed(async () => {
      const pending = library.search('取消')
      await library.search('')
      return pending
    })
    assert.deepEqual(cancelled.value, [])
    t.diagnostic(
      JSON.stringify({
        count,
        bytes: bytes * count,
        listMs: listing.ms,
        coldMs: cold.ms,
        warmMs: warm.ms,
        saveMs: save.ms,
        refreshedMs: refreshed.ms,
        cancelMs: cancelled.ms,
      }),
    )
  })
}
