import { _electron as electron } from 'playwright-core'
import electronPath from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

const out = path.resolve('.test-output')
await fs.mkdir(out, { recursive: true })
const profile = await fs.mkdtemp(path.join(out, 'run-'))
const notes = path.join(profile, '测试库')
await fs.mkdir(notes)
const packaged = process.argv.includes('--packaged')
const executablePath = packaged
  ? path.resolve(process.env.INKY_TEST_EXE || 'release/Inky/Inky.exe')
  : electronPath
let app, page
const errors = []
async function launch() {
  app = await electron.launch({
    executablePath,
    args: packaged ? [] : ['.'],
    env: { ...process.env, INKY_PROFILE: profile },
    timeout: 15000,
  })
  page = await app.firstWindow({ timeout: 10000 })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('page error', e.message)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text())
      console.log('console error', msg.text())
    }
  })
  page.setDefaultTimeout(5000)
  await page.waitForSelector('article,.empty')
}
const txt = (s) => page.getByText(s, { exact: true })
const key = (s) => page.keyboard.press(s)
const get = (s) => page.locator(s)
const click = (s) => get(s).click()
const title = async (s) => {
  await page.waitForFunction((s) => document.querySelector('article h1')?.textContent === s, s)
}
async function pick(file, shortcut) {
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  await key(shortcut)
}
const step = (title) => console.log('PASS', title)
const name = async (s) => {
  await page.locator('.name-field').fill(s)
  await page.locator('button[type=submit]').click()
  await page.locator('dialog').waitFor({ state: 'hidden' })
}
try {
  await launch()
  await title('山野漫游笔记')
  await page.waitForFunction(() => document.querySelector('article img')?.naturalWidth > 500)
  assert.equal(await get('.tree-row.selected').innerText(), '山野漫游笔记')
  const metrics = await page.evaluate(async () => {
    await document.fonts.ready
    const p = getComputedStyle(document.querySelector('article')),
      h = getComputedStyle(document.querySelector('article h1'))
    const [font] = await document.fonts.load('16px "Open Sans"', 'Markdown')
    return [
      p.fontSize,
      p.lineHeight,
      p.color,
      h.fontSize,
      parseFloat(h.borderBottomWidth) > 0 && parseFloat(h.borderBottomWidth) <= 1,
      getComputedStyle(document.querySelector('.sidebar')).backgroundColor,
      font.status,
    ]
  })
  assert.deepEqual(metrics, [
    '16px',
    '25.6px',
    'rgb(51, 51, 51)',
    '36px',
    true,
    'rgb(250, 250, 250)',
    'loaded',
  ])
  await click('.word-count')
  await txt('阅读时间').waitFor()
  await key('Escape')
  await key('Control+Shift+l')
  assert.equal(await get('.sidebar').count(), 0)
  await key('Control+Shift+l')
  step('主题字号与配色、离线字体、字数统计、侧栏快捷键')
  await page.screenshot({ path: path.join(out, 'home.png'), scale: 'css' })
  await key('Control+e')
  await page.waitForFunction(() => document.querySelector('.inline-photo')?.naturalWidth > 500)
  await page.screenshot({ path: path.join(out, 'editing.png'), scale: 'css' })
  await key('Control+e')
  await page.getByRole('tab', { name: '大纲' }).click()
  assert.equal(await get('.toc button').count(), 7)
  await page.screenshot({ path: path.join(out, 'outline.png'), scale: 'css' })
  await click('.toc button:nth-child(3)')
  await page.waitForFunction(() => document.querySelector('.toc .current')?.textContent === '穿过杉林')
  await key('Control+f')
  await get('.find input').fill('松树')
  await page.waitForFunction(() => document.querySelector('.find small').textContent === '1 / 1')
  await key('Escape')
  await get('article input[data-task]').last().check()
  await key('Control+s')
  await page.waitForTimeout(150)
  const sampleFile = path.join(profile, 'Inky 笔记/旅行手记/山野漫游笔记.md')
  assert.match(await fs.readFile(sampleFile, 'utf8'), /- \[x\] 把拍立得/)
  step('图文阅读、大纲、文内查找、任务勾选和 Ctrl+S')
  const pdf = path.join(out, 'export.pdf')
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
  }, pdf)
  await key('Control+p')
  await txt('PDF 已导出').waitFor()
  assert.ok((await fs.stat(pdf)).size > 30000)
  step('导出 PDF')
  await page.getByRole('tab', { name: '文件' }).click()
  await txt('欢迎使用 Inky').click()
  await title('欢迎使用 Inky')
  await click('article a')
  await title('Markdown 语法速查')
  assert.ok((await get('pre code.hljs').count()) > 0)
  await get('article h2').first().dblclick()
  await get('.cm-content').waitFor()
  await key('Control+/')
  await get('.source').waitFor()
  await key('Control+e')
  await title('Markdown 语法速查')
  step('相对链接、代码高亮、双击编辑、纯源码切换')
  await pick(notes, 'Control+Shift+o')
  await get('.empty').waitFor()
  assert.equal((await fs.readdir(notes)).length, 0)
  await page.getByLabel('新建文件夹', { exact: true }).click()
  await name('备忘')
  await txt('备忘').click({ button: 'right' })
  await get('.menu-item').filter({ hasText: '新建文档' }).click()
  await name('原稿')
  await get('.cm-content').waitFor()
  await page.waitForFunction(() => document.activeElement?.classList.contains('cm-content'))
  await page.keyboard.insertText('# 测试文章\n\n春天的风\n\n## 小标题\n\n青山')
  await page.waitForFunction(
    () =>
      document.querySelector('.save-state')?.textContent === '已保存' &&
      document.querySelector('.cm-content')?.textContent.includes('青山'),
  )
  const draft = path.join(notes, '备忘/原稿.md')
  assert.match(await fs.readFile(draft, 'utf8'), /青山/)
  await key('Control+f')
  await get('.find input').fill('春天')
  await page.waitForFunction(() => document.querySelector('.find small').textContent === '1 / 1')
  await key('Escape')
  await key('Control+e')
  await title('测试文章')
  step('空文件夹、新建目录和文件、中文编辑、自动保存和编辑中查找')
  await key('Control+e')
  await key('Control+End')
  await key('Enter')
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    },
    path.join(profile, 'Inky 笔记/旅行手记/山野.png'),
  )
  await click('[data-menu="format"]')
  await txt('插入本地图片').click()
  await page.waitForFunction(() => document.querySelector('.inline-photo')?.naturalWidth > 500)
  await page.keyboard.insertText('临时字样')
  await key('Control+e')
  await title('测试文章')
  await key('Control+e')
  await key('Control+z')
  await page.waitForFunction(
    () => !document.querySelector('.cm-content').textContent.includes('临时字样'),
  )
  await key('Control+End')
  await page.evaluate(() => {
    const clipboardData = new DataTransfer()
    const canvas = document.createElement('canvas')
    canvas.width = 30
    canvas.height = 20
    const data = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), (s) => s.charCodeAt(0))
    clipboardData.items.add(new File([data], '屏幕截图.png', { type: 'image/png' }))
    document
      .querySelector('.cm-content')
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await page.waitForFunction(() => document.querySelectorAll('.inline-photo').length === 2)
  await key('Control+e')
  await page.waitForFunction(
    () =>
      document.querySelectorAll('article img').length === 2 &&
      [...document.querySelectorAll('article img')].every((i) => i.naturalWidth > 0),
  )
  await key('Control+s')
  step('本地图片插入、粘贴 PNG、行内图片预览、模式切换后撤销')
  await page.getByLabel('收藏文档').click()
  await txt('原稿').click({ button: 'right' })
  await txt('重命名').click()
  await name('中文稿')
  const file = path.join(notes, '备忘/中文稿.md')
  assert.match(await fs.readFile(file, 'utf8'), /春天/)
  await click('[data-menu="file"]')
  await txt('我的收藏').click()
  await get('dialog .result').filter({ hasText: '中文稿' }).click()
  await key('Control+k')
  await get('.search-input input').fill('春天')
  await get('dialog .result').filter({ hasText: '春天' }).click()
  await txt('中文稿').click({ button: 'right' })
  await txt('移入回收站').click()
  await click('button.destructive')
  await get('.empty').waitFor()
  await click('[data-menu="file"]')
  await txt('回收站').click()
  await txt('恢复').click()
  await title('测试文章')
  assert.match(await fs.readFile(file, 'utf8'), /春天/)
  step('收藏、重命名、正文搜索、确认删除和恢复')
  await key('Control+e')
  await get('.cm-content').waitFor()
  await key('Control+End')
  await page.keyboard.insertText('本地编辑')
  await fs.writeFile(file, '# 外部修改')
  await key('Control+s')
  await txt('文件已在其他地方修改').waitFor()
  await txt('另存副本').click()
  await name('安全副本')
  assert.equal(await fs.readFile(file, 'utf8'), '# 外部修改')
  const copy = path.join(notes, '备忘/安全副本.md')
  assert.match(await fs.readFile(copy, 'utf8'), /本地编辑/)
  step('并发修改保留原文件，未保存内容另存')
  await pick(file, 'Control+o')
  await title('外部修改')
  await fs.writeFile(file, '# 自动重载')
  await title('自动重载')
  await click('[data-menu="style"]')
  await txt('深色').click()
  await key('Escape')
  await key('Control+e')
  await get('.cm-content').waitFor()
  await key('Control+End')
  await page.keyboard.insertText('和关闭保存')
  const done = app.waitForEvent('close', { timeout: 7500 })
  await page.getByLabel('关闭', { exact: true }).click()
  await done
  assert.match(await fs.readFile(file, 'utf8'), /关闭保存/)
  await launch()
  await title('自动重载和关闭保存')
  assert.equal(await get('.app.dark').count(), 1)
  step('单文件打开、外部变更重载、关闭保存、重启后主题和文档恢复')
  const savedAs = path.join(notes, '新的位置.md')
  const originalDir = path.join(notes, '备忘'),
    movedDir = path.join(notes, '备忘-移动后')
  assert.ok([originalDir, movedDir].every((p) => path.resolve(p).startsWith(profile + path.sep)))
  await key('Control+e')
  await get('.cm-content').waitFor()
  await key('Control+End')
  await page.keyboard.insertText('保留我的输入')
  await fs.rename(originalDir, movedDir)
  await key('Control+s')
  await txt('文档尚未保存').waitFor()
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
  }, savedAs)
  await txt('另存为…').click()
  await title('自动重载和关闭保存保留我的输入')
  assert.match(await fs.readFile(savedAs, 'utf8'), /保留我的输入/)
  await key('Control+Shift+s')
  await txt('这个名称已被使用，请换一个。').waitFor()
  step('保存目录被移走后保留内容、另存新位置、拒绝同名覆盖')
  assert.deepEqual(errors, [])
  console.log('ALL PASSED', packaged ? 'Windows 发行包' : '开发构建')
} catch (err) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: path.join(out, 'error.png'), scale: 'css' }).catch(() => {})
    console.log((await page.locator('body').innerText()).slice(-600))
  }
  throw err
} finally {
  if (app) await app.close().catch(() => app.process().kill())
}
