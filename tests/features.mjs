import { _electron as electron } from 'playwright-core'
import fs from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import path from 'node:path'
import assert from 'node:assert/strict'

const out = path.resolve('.test-output')
await fs.mkdir(out, { recursive: true })
const profile = await fs.mkdtemp(path.join(out, 'recovery-'))
const notes = path.join(profile, '工作笔记')
const original = path.join(notes, '1-原稿.md')
const backupParent = path.join(profile, '导入')
const exe = path.resolve(process.env.INKY_TEST_EXE || 'release/Inky/Inky.exe')
const env = { ...process.env, INKY_PROFILE: profile, INKY_TEST_LANGUAGE: 'zh-CN' }
await fs.mkdir(path.join(notes, '存档'), { recursive: true })
await fs.mkdir(backupParent)
await fs.writeFile(original, '# 原始内容\n\n![插图](photo.png)')
await fs.copyFile('build/icon.png', path.join(notes, 'photo.png'))
await fs.writeFile(path.join(notes, '2-索引.md'), '# 目录\n\n[链接](1-原稿.md)')
await fs.writeFile(
  path.join(profile, 'settings.json'),
  JSON.stringify({ root: notes, look: { language: 'zh-CN' }, stores: {} }),
)
let app, page
const errors = []
const q = (selector) => page.locator(selector)
const txt = (s) => page.getByText(s, { exact: true })
const btn = (s) => page.getByRole('button', { name: s, exact: true })
const key = (k) => page.keyboard.press(k)
const menu = async (k, s) => {
  await q('[data-menu=' + k + ']').click()
  await txt(s).click()
}
const snap = async (name) => page.screenshot({ path: path.join(out, name + '.png'), scale: 'css' })
const settings = async () => JSON.parse(await fs.readFile(path.join(profile, 'settings.json'), 'utf8'))
const launch = async () => {
  app = await electron.launch({ executablePath: exe, args: [], env, timeout: 15000 })
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await q('article h1').waitFor()
}
const close = async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await page.waitForEvent('close', { timeout: 6000 }).catch((e) => {
    if (!page.isClosed()) throw e
  })
  await app.close().catch(() => {})
  app = null
}
const title = async (s) =>
  page.waitForFunction((s) => document.querySelector('article h1')?.textContent === s, s)
const note = (val) => q('.tree-row button[title="' + val + '"]')
const edit = async (s) => {
  await key('Control+/')
  await q('.cm-content').waitFor()
  await q('.cm-content').focus()
  await key('Control+End')
  await page.keyboard.insertText(s)
}
try {
  await launch()
  await title('原始内容')
  await edit('\n\n崩溃输入')
  await page.waitForFunction(async () => !!(await window.moye.protection('1-原稿.md')).drafts.length)
  const child = app.process()
  const closed = once(child, 'exit')
  const target = await app.evaluate(({ app }) => ({
    pid: process.pid,
    profile: app.getPath('userData'),
  }))
  assert.equal(target.profile, profile)
  console.log('test launcher and Electron PIDs', child.pid, target.pid)
  process.kill(target.pid, 'SIGKILL')
  await closed
  app = null
  assert.doesNotMatch(await fs.readFile(original, 'utf8'), /崩溃输入/)
  await fs.writeFile(original, '# 外部内容\n\n![插图](photo.png)')
  await launch()
  await txt('恢复为副本').waitFor()
  assert.match(await q('.version-view pre').innerText(), /崩溃输入/)
  await snap('drafts130')
  await btn('恢复为副本').click()
  await title('原始内容')
  assert.match(await q('article').innerText(), /崩溃输入/)
  assert.match(await fs.readFile(original, 'utf8'), /外部内容/)
  await note('1-原稿.md').click()
  await title('外部内容')
  console.log('PASS real process termination, restart, preview and copy with external edit')
  await edit('\n\n第二版')
  await key('Control+s')
  await key('Control+e')
  await txt('第二版').waitFor()
  await menu('file', '历史版本与备份')
  await q('.version-view pre').waitFor()
  assert.match(await q('.version-view pre').innerText(), /外部内容/)
  assert.doesNotMatch(await q('.version-view pre').innerText(), /第二版/)
  await btn('文档库备份').click()
  await q('.backup-list .result').waitFor()
  assert.equal(await q('.backup-list .result').count(), 1)
  await btn('立即备份').click()
  await q('.backup-list .result').nth(1).waitFor()
  await q('dialog input[type=checkbox]').click()
  await page.waitForFunction(async () => !(await window.moye.protection('')).auto)
  await snap('backups130')
  await btn('历史版本').click()
  await btn('恢复为副本').click()
  await q('dialog').waitFor({ state: 'hidden' })
  assert.doesNotMatch(await q('article').innerText(), /第二版/)
  assert.match(await fs.readFile(original, 'utf8'), /第二版/)
  console.log('PASS previous version preview and restore, automatic and manual backups')
  await note('1-原稿.md').click()
  await title('外部内容')
  await note('1-原稿.md').dragTo(note('存档'))
  await btn('移动').waitFor()
  await q('dialog input[type=checkbox]').check()
  await btn('移动').click()
  await q('dialog').waitFor({ state: 'hidden' })
  assert.match(await fs.readFile(path.join(notes, '2-索引.md'), 'utf8'), /存档|%E5%AD%98/)
  assert.deepEqual(
    await fs.readFile(path.join(notes, '存档/photo.png')),
    await fs.readFile(path.join(notes, 'photo.png')),
  )
  await page.waitForFunction(() => document.querySelector('article img')?.naturalWidth > 0)
  await menu('file', '历史版本与备份')
  await q('.version-view pre').waitFor()
  await key('Escape')
  console.log('PASS drag move, image copy, backlinks, history follows move')
  await page.evaluate(async () => {
    for (const name of ['回收 A', '回收 B', '回收 C']) {
      const file = await window.moye.create('', name, false, 'text')
      await window.moye.trash(file)
    }
  })
  await menu('file', '回收站')
  await q('dialog .result').nth(2).waitFor()
  for (const i of [0, 1]) await q('dialog .result input').nth(i).check()
  await btn('永久删除').click()
  assert.equal(await q('dialog .result').count(), 2)
  await snap('trash130')
  await btn('确认永久删除').click()
  await txt('已清理所选项目').waitFor()
  assert.equal(await q('dialog .result').count(), 1)
  assert.equal((await page.evaluate(() => window.moye.deleted())).length, 1)
  await key('Escape')
  console.log('PASS selective trash purge, selection confirmation and remaining note')
  await menu('help', '诊断与反馈')
  await q('pre.diagnostics').waitFor()
  const report = path.join(profile, 'report.txt')
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
  }, report)
  await q('textarea').fill('示例问题')
  await btn('导出诊断…').click()
  await txt('诊断已保存').waitFor()
  const log = await fs.readFile(report, 'utf8')
  assert.doesNotMatch(log, /工作笔记|原稿|第二版|Users|https?:|崩溃输入/)
  assert.match(log, /示例问题/)
  await key('Escape')
  await menu('file', '历史版本与备份')
  await btn('文档库备份').click()
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, backupParent)
  await txt('恢复到新文件夹…').first().click()
  await q('dialog').waitFor({ state: 'hidden' })
  const root = (await settings()).root
  assert.ok(root.startsWith(backupParent + path.sep))
  assert.match(await fs.readFile(path.join(root, '1-原稿.md'), 'utf8'), /第二版/)
  await page.waitForFunction(() => document.querySelector('article img')?.naturalWidth > 0)
  assert.ok((await fs.stat(path.join(notes, '存档/1-原稿.md'))).isFile())
  console.log('PASS redacted feedback, fresh library restore and local images')
  // Simulate a write failure without touching permissions in the user's profile.
  const config = path.join(profile, 'settings.json')
  const previous = path.join(profile, 'before.json')
  await page.waitForFunction(async () => !!(await window.moye.protection('')))
  const twin = path.join(profile, 'other')
  await fs.mkdir(twin)
  await fs.copyFile(path.join(root, '1-原稿.md'), path.join(twin, '1-原稿.md'))
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, twin)
  await fs.rename(config, previous)
  await fs.mkdir(config)
  try {
    await assert.rejects(page.evaluate(() => window.moye.pick('folder')))
    assert.ok((await page.evaluate(() => window.moye.entries())).some((e) => e.path === '2-索引.md'))
    await assert.rejects(
      page.evaluate(async (wrong) => {
        const d = await window.moye.open('1-原稿.md')
        await window.moye.save(wrong, { ...d, text: 'wrong library' })
      }, twin),
    )
  } finally {
    await fs.rmdir(config)
    await fs.rename(previous, config)
  }
  assert.equal((await settings()).root, root)
  console.log('PASS failed library switch and stale save prevented')
  const single = path.join(profile, '外部文档.markdown')
  await fs.writeFile(single, '# 单实例')
  const another = spawn(exe, [single], { env, windowsHide: true, stdio: 'ignore' })
  await title('单实例')
  assert.equal(app.windows().length, 1)
  assert.ok(another.exitCode !== null || (await once(another, 'exit'))[0] === 0)
  const cdp = await page.context().newCDPSession(page)
  const drop = {
    x: 450,
    y: 250,
    data: { items: [], files: [path.join(notes, '2-索引.md')], dragOperationsMask: 1 },
  }
  for (const type of ['dragEnter', 'dragOver', 'drop'])
    await cdp.send('Input.dispatchDragEvent', { type, ...drop })
  await title('目录')
  console.log('PASS second instance forwards its file and external file drop opens a note')
  // More than the original 100 results, including a paging action in the UI.
  const currentRoot = (await settings()).root
  for (let i = 0; i < 106; i++)
    await fs.writeFile(path.join(currentRoot, 'more-' + i + '.md'), 'PagingTest')
  await key('Control+k')
  await q('dialog input').fill('PagingTest')
  await txt('显示更多结果').click()
  await q('dialog .result').nth(105).waitFor()
  assert.equal(await q('dialog .result').count(), 106)
  await key('Escape')
  console.log('PASS UI search fetches the next page of matches')
  await q('[data-menu=style]').click()
  await q('[data-language=en]').click()
  await key('Escape')
  await menu('file', 'History & Backups')
  await btn('Library Backups').click()
  await btn('Back Up Now').waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(845, 600))
  assert.ok(await q('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await snap('backups-en130')
  await key('Escape')
  await menu('help', 'Diagnostics & Feedback')
  await btn('Export Report…').waitFor()
  assert.doesNotMatch(await q('dialog').innerText(), /[\p{Script=Han}]/u)
  await key('Escape')
  await menu('file', 'Preferences…')
  await btn('Reset Appearance').click()
  await key('Escape')
  assert.deepEqual(errors, [])
  await close()
  console.log('PASS English recovery, diagnostics and appearance reset on small window')
} catch (e) {
  console.error(profile, e)
  if (page && !page.isClosed()) await snap('features-failed')
  throw e
} finally {
  if (app) await app.close().catch(() => {})
}
