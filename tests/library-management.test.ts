import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { Library } from '../desktop/library'
import { renderMarkdown } from '../src/render'

async function fixture(t: TestContext) {
  const base = await fs.mkdtemp(path.join(tmpdir(), 'inky-library-'))
  const root = path.join(base, '笔记')
  await fs.mkdir(root)
  t.after(() => fs.rm(base, { recursive: true, force: true }))
  const lib = new Library(root)
  const file = (...parts: string[]) => path.join(root, ...parts)
  return { lib, file, base }
}

test('移动保留共享附件、互链、引用式链接、标题、BOM 和混合换行，跳过代码与外部链接', async (t) => {
  const { lib, file } = await fixture(t)
  await lib.create('', '甲', true)
  await lib.create('', '乙 组', true)
  await fs.writeFile(file('甲', '图 #1.png'), 'image')
  const keep =
    '[web](https://example.com/a.md) [here](#id) [out](../../out.md)\n' +
    '\x60[x](other.md)\x60\r\n\r\n~~~md\r\n[x](other.md)\r\n~~~\r\n'
  const src = await lib.create(
    '甲',
    'a',
    false,
    '\ufeff![图](图%20%231.png "题")\r\n' +
      '[b](other.md?q=42#part) [me](a.md#self)\n\n' +
      '[r]: <other.md> "ref"\r\n\r\n' +
      keep,
  )
  const other = await lib.create('甲', 'other', false, '[a](a.md#x) ![shared](图%20%231.png)')
  const home = await lib.create('', 'home', false, '[a][ref]\n\n[ref]: 甲/a.md\n')
  const moved = await lib.move(src, '乙 组')
  assert.equal(moved, '乙 组/a.md')
  await assert.rejects(fs.access(file(src)))
  assert.equal(
    await fs.readFile(file(moved), 'utf8'),
    '\ufeff![图](../甲/图%20%231.png "题")\r\n' +
      '[b](../甲/other.md?q=42#part) [me](a.md#self)\n\n' +
      '[r]: <../甲/other.md> "ref"\r\n\r\n' +
      keep,
  )
  assert.match(renderMarkdown((await lib.read(moved)).text, moved).html, /moye:\/\/image\/%E7%94%B2\//)
  assert.equal((await lib.read(other)).text, '[a](../乙%20组/a.md#x) ![shared](图%20%231.png)')
  assert.equal((await lib.read(home)).text, '[a][ref]\n\n[ref]: 乙%20组/a.md\n')
  assert.equal(await fs.readFile(file('甲', '图 #1.png'), 'utf8'), 'image')
  const renamed = await lib.rename(moved, 'a (2)#.markdown')
  assert.match((await lib.read(renamed)).text, /\[me\]\(a%20%282%29%23.markdown#self\)/)
  assert.match((await lib.read(home)).text, /乙%20组\/a%20%282%29%23.markdown/)
  await lib.rename('甲', '丙')
  assert.match((await lib.read(renamed)).text, /\.\.\/丙\/图%20%231.png/)
  assert.equal(await lib.move(renamed, ''), 'a (2)#.markdown')
  assert.match((await lib.read('a (2)#.markdown')).text, /\(丙\/other.md\?q=42#part\)/)
})

test('移动拒绝越界、隐藏目录、目录联接、同名覆盖和并发重复提交', async (t) => {
  const { lib, file, base } = await fixture(t)
  await lib.create('', '目录', true)
  const src = await lib.create('', 'test', false, 'original')
  await fs.symlink(base, file('link'), 'junction')
  for (const dir of ['..', 'link', '.moye-trash', '目录/..', 'missing', src])
    await assert.rejects(lib.move(src, dir))
  await assert.rejects(lib.move('目录', ''))
  const dest = await lib.create('目录', 'test', false, 'other')
  await assert.rejects(lib.move(src, '目录'))
  assert.equal((await lib.read(dest)).text, 'other')
  assert.equal((await lib.read(src)).text, 'original')
  await lib.remove(dest)
  const results = await Promise.allSettled([lib.move(src, '目录'), lib.move(src, '目录')])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal((await lib.read(dest)).text, 'original')
})

test('选择携带图片时仅复制库内本地图片，引用式图片去重，原图及同名文件保留', async (t) => {
  const { lib, file } = await fixture(t)
  await lib.create('', 'docs', true)
  await lib.create('', 'archive', true)
  await fs.writeFile(file('pics.png'), 'original')
  await fs.writeFile(file('archive', 'pics.png'), 'different')
  const note = await lib.create(
    'docs',
    'note',
    false,
    '![1](../pics.png) ![2][fig] ![3](missing.png)\n\n[fig]: ../pics.png "alt"',
  )
  const ref = await lib.create('', 'other', false, '![s](pics.png)')
  const moved = await lib.move(note, 'archive', true)
  assert.equal(
    (await lib.read(moved)).text,
    '![1](pics-2.png) ![2][fig] ![3](../docs/missing.png)\n\n[fig]: pics-2.png "alt"',
  )
  assert.equal((await lib.read(ref)).text, '![s](pics.png)')
  assert.equal((await lib.image('pics.png')).toString(), 'original')
  assert.equal((await lib.image('archive/pics.png')).toString(), 'different')
  assert.equal((await lib.image('archive/pics-2.png')).toString(), 'original')
  assert.deepEqual((await fs.readdir(file('archive'))).sort(), ['note.md', 'pics-2.png', 'pics.png'])
})

test('携带图片的移动失败时回收本次复制内容，保留原图和原文', async (t) => {
  const { lib, file } = await fixture(t)
  await lib.create('', 'dir', true)
  await fs.writeFile(file('a.png'), 'original')
  const note = await lib.create('', 'a', false, '![a](a.png)')
  t.mock.method(fs, 'link', async () => {
    throw new Error('busy')
  })
  await assert.rejects(lib.move(note, 'dir', true), /busy/)
  assert.deepEqual(await fs.readdir(file('dir')), [])
  assert.equal((await lib.image('a.png')).toString(), 'original')
  assert.equal((await lib.read(note)).text, '![a](a.png)')
})

test('移动提交时目标被抢占，保留外部内容并回滚原文和所有反向链接', async (t) => {
  const { lib, file } = await fixture(t)
  await lib.create('', 'dir', true)
  const src = await lib.create('', 'a', false, '[b](b.md)')
  const ref = await lib.create('', 'b', false, '[a](a.md)')
  const rename = fs.rename
  let raced = false
  t.mock.method(fs, 'rename', async (a: string, b: string) => {
    if (!raced && b === file(ref)) {
      raced = true
      await fs.writeFile(file('dir', src), 'concurrent', { flag: 'wx' })
    }
    return rename(a, b)
  })
  await assert.rejects(lib.move(src, 'dir'))
  assert.equal(await fs.readFile(file('dir', src), 'utf8'), 'concurrent')
  assert.equal((await lib.read(src)).text, '[b](b.md)')
  assert.equal((await lib.read(ref)).text, '[a](a.md)')
  assert.deepEqual((await fs.readdir(lib.root)).sort(), ['a.md', 'b.md', 'dir'])
})

test('回滚期间再次编辑时不覆盖外部内容，提示可恢复的原始文件位置', async (t) => {
  const { lib, file } = await fixture(t)
  await lib.create('', 'dir', true)
  const src = await lib.create('', 'a', false, '[b](b.md)')
  const ref = await lib.create('', 'b', false, '[a](a.md)')
  const rename = fs.rename
  t.mock.method(fs, 'rename', async (a: string, b: string) => {
    if (b === file(ref)) {
      await fs.writeFile(file(src), 'external')
      throw new Error('busy')
    }
    return rename(a, b)
  })
  await assert.rejects(lib.move(src, 'dir'), /\.moye-.*\.bak/)
  assert.equal((await lib.read(src)).text, 'external')
  assert.equal((await lib.read(ref)).text, '[a](a.md)')
  const backup = (await fs.readdir(lib.root)).find((f) => f.endsWith('.bak'))
  assert.ok(backup)
  assert.equal(await fs.readFile(file(backup), 'utf8'), '[b](b.md)')
})

test('回收站目录联接或伪造的时间记录不允许清理', async (t) => {
  const { lib, file, base } = await fixture(t)
  await lib.remove(await lib.create('', 'a', false, 'data'))
  const [item] = await lib.deleted()
  const store = file('.moye-trash', item.id)
  const record = path.join(store, 'record.json')
  await fs.writeFile(record, JSON.stringify({ ...item, time: null }))
  await assert.rejects(lib.purge([item.id]))
  await fs.writeFile(record, JSON.stringify(item))
  const moved = path.join(base, 'out')
  await fs.rename(store, moved)
  await fs.symlink(moved, store, 'junction')
  await assert.rejects(lib.purge([item.id]))
  assert.equal(await fs.readFile(path.join(moved, 'content'), 'utf8'), 'data')
})

test('永久清理先校验整批，按实际字节统计，只清选中项，保留共享附件及异常目录中的文件', async (t) => {
  const { lib, file } = await fixture(t)
  await fs.writeFile(file('共享.png'), 'shared')
  const body = '图\r\n![图](共享.png)'
  for (const name of ['a', 'b', 'c']) await lib.remove(await lib.create('', name, false, body))
  await lib.remove(await lib.create('', 'dir', true))
  const trash = await lib.deleted()
  const lookup = (name: string) => trash.find((x) => x.path === name)!
  assert.equal(lookup('a.md').size, Buffer.byteLength(body))
  assert.equal(lookup('dir').size, 0)
  const ids = [lookup('a.md').id, lookup('dir').id]
  await assert.rejects(lib.purge([...ids, '../b.md']))
  const folder = file('.moye-trash', ids[1], 'content', 'unexpected')
  await fs.writeFile(folder, 'private')
  await assert.rejects(lib.purge(ids))
  assert.equal(await fs.readFile(folder, 'utf8'), 'private')
  await fs.unlink(folder)
  assert.equal((await lib.deleted()).length, 4)
  await lib.purge([...ids, ids[0]])
  assert.deepEqual((await lib.deleted()).map((x) => x.path).sort(), ['b.md', 'c.md'])
  await lib.restore(lookup('b.md').id)
  assert.equal((await lib.read('b.md')).text, body.replace('\r\n', '\n'))
  assert.equal((await lib.image('共享.png')).toString(), 'shared')
})

test('搜索复用未变正文，检测外部等长修改、新增和删除，旧查询可取消', async (t) => {
  const { lib, file } = await fixture(t)
  await lib.create('', 'dir', true)
  const a = await lib.create('dir', 'a', false, 'A\nB\nAlpha')
  const b = await lib.create('', 'b', false, 'LaTe\nentry')
  const spy = t.mock.method(fs, 'readFile')
  assert.equal((await lib.search('ALPHA'))[0].line, 3)
  const cold = spy.mock.callCount()
  assert.ok(cold >= 2)
  assert.equal((await lib.search('entry'))[0].path, b)
  assert.equal(spy.mock.callCount(), cold)
  await fs.writeFile(file(a), 'A\nB\nGamma')
  await fs.unlink(file(b))
  await fs.writeFile(file('c.md'), 'gaMma')
  assert.deepEqual(
    (await lib.search('gamma')).map((x) => x.path),
    [a, 'c.md'],
  )
  assert.deepEqual(await lib.search('entry'), [])
  const stale = lib.search('gamma')
  assert.deepEqual(await lib.search(''), [])
  assert.deepEqual(await stale, [])
  await lib.write({ ...(await lib.read(a)), text: '最新' })
  assert.equal((await lib.search('最新'))[0].path, a)
})

test('文件系统通知只使指定文档失效，整库通知清理所有缓存', async (t) => {
  const { lib } = await fixture(t)
  await lib.create('', 'dir', true)
  await lib.create('dir', 'a', false, 'body')
  await lib.create('dir', 'b', false, 'body')
  const spy = t.mock.method(fs, 'readFile')
  assert.equal((await lib.search('body')).length, 2)
  lib.invalidateSearch(path.join('dir', 'a.md'))
  assert.equal((await lib.search('body')).length, 2)
  assert.equal(spy.mock.callCount(), 3)
  lib.invalidateSearch(null)
  assert.equal((await lib.search('body')).length, 2)
  assert.equal(spy.mock.callCount(), 5)
})

test('搜索默认前 100 项，扩大范围时保留原有顺序且没有重复', async (t) => {
  const { lib, file } = await fixture(t)
  await Promise.all(Array.from({ length: 103 }, (_, i) => fs.writeFile(file(i + '.md'), 'needle')))
  const initial = await lib.search('needle')
  assert.equal(initial.length, 100)
  const expanded = await lib.search('needle', 200)
  assert.equal(expanded.length, 103)
  assert.deepEqual(expanded.slice(0, 100), initial)
  assert.equal(new Set(expanded.map((hit) => hit.path)).size, 103)
  assert.equal((await lib.search('needle', 12)).length, 12)
})
