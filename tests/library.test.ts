import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile, mkdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Library } from '../desktop/library'

async function library(t: TestContext) {
  const root = await mkdtemp(path.join(tmpdir(), 'moye-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return new Library(root)
}
test('中文路径 CRUD、相对路径和全文搜索', async (t) => {
  const lib = await library(t)
  const dir = await lib.create('', '旅途', true)
  const a = await lib.create(dir, '晨间')
  assert.equal(a, '旅途/晨间.md')
  await lib.write({ ...(await lib.read(a)), text: '# 清晨\n山谷里的风吹过' })
  assert.equal((await lib.search('山谷'))[0].line, 2)
  assert.equal((await lib.search('晨间'))[0].path, a)
  const b = await lib.rename(a, '晨雾.markdown')
  await assert.rejects(lib.remove(dir))
  await lib.remove(b)
  assert.equal((await lib.list()).length, 1)
  const trash = await lib.deleted()
  assert.equal(trash[0].path, b)
  await lib.restore(trash[0].id)
  assert.match((await lib.read(b)).text, /山谷/)
  assert.equal((await lib.deleted()).length, 0)
})
test('重名保护与回收站冲突', async (t) => {
  const lib = await library(t)
  await lib.create('', '甲', false, '111')
  await lib.create('', '乙', false, '222')
  await assert.rejects(lib.create('', '乙'))
  await assert.rejects(lib.rename('甲.md', '乙'))
  await lib.remove('甲.md')
  await lib.create('', '甲', false, '333')
  await assert.rejects(lib.restore((await lib.deleted())[0].id))
  assert.equal((await lib.read('甲.md')).text, '333')
  assert.equal((await lib.read('乙.md')).text, '222')
})
test('拒绝越界、设备名、链接和非文档', async (t) => {
  const lib = await library(t)
  for (const name of ['..', 'a/b', 'a\\b', 'D:temp', 'con', 'NUL.TXT', '.moye-trash', '', 'test?'])
    await assert.rejects(lib.create('', name))
  await assert.rejects(lib.read('../A.md'))
  await assert.rejects(lib.image('../A.png'))
  await assert.rejects(lib.remove(''))
  await writeFile(path.join(lib.root, 'a.txt'), 'aaa')
  await assert.rejects(lib.remove('a.txt'))
  await mkdir(path.join(lib.root, 'real'))
  await symlink(path.join(lib.root, 'real'), path.join(lib.root, 'link'), 'junction')
  await assert.rejects(lib.create('link', 'escape'))
})
test('BOM、CRLF 和外部修改保护', async (t) => {
  const lib = await library(t)
  const disk = path.join(lib.root, 'A.md')
  await writeFile(disk, '\ufeffabc\r\n')
  const doc = await lib.read('A.md')
  assert.equal(doc.text, 'abc\n')
  await lib.write({ ...doc, text: 'abc\n123\n' })
  assert.equal(await readFile(disk, 'utf8'), '\ufeffabc\r\n123\r\n')
  await assert.rejects(lib.write({ ...doc, text: 'oops' }), /变化/)
  assert.equal((await lib.read('A.md')).text, 'abc\n123\n')
  await writeFile(disk, new Uint8Array([0xff, 0xff]))
  await assert.rejects(lib.read('A.md'), /UTF-8/)
})
