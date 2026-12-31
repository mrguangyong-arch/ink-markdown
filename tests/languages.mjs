import { _electron as electron } from 'playwright-core'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const out = path.resolve('.test-output')
await fs.mkdir(out, { recursive: true })
const profile = await fs.mkdtemp(path.join(out, 'bilingual-'))
const exe = path.resolve(process.env.INKY_TEST_EXE || 'release/Inky/Inky.exe')
let app, page
const errors = []
async function launch(dir = profile, custom = {}) {
  const env = { ...process.env, INKY_PROFILE: dir, ...custom }
  if (!process.env.INKY_TEST_EXE) env.INKY_TEST_LANGUAGE = 'en'
  app = await electron.launch({ executablePath: exe, args: [], env, timeout: 16000 })
  page = await app.firstWindow({ timeout: 10000 })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.waitForSelector('article,.empty')
}
const q = (s) => page.locator(s)
const press = (s) => page.keyboard.press(s)
const menu = (k) => q('[data-menu="' + k + '"]').click()
const text = (s) => page.getByText(s, { exact: true })
const snap = async (name) => {
  await page.waitForTimeout(220)
  await page.screenshot({ path: path.join(out, name + '.png'), scale: 'css' })
}
const checkLang = async (lang) => {
  await page.waitForFunction((lang) => document.documentElement.lang === lang, lang)
}
async function close() {
  const closed = app.waitForEvent('close', { timeout: 6500 })
  await q('button.close').click()
  await closed
  app = undefined
}
try {
  await launch()
  await checkLang('en')
  await page.waitForFunction(() => document.querySelector('article img')?.naturalWidth > 500)
  assert.match(await page.title(), /Inky/)
  assert.equal(await q('article h1').innerText(), 'A Day in the Mountains')
  assert.doesNotMatch(await q('body').innerText(), /[\p{Script=Han}]/u)
  await snap('english')
  for (const key of ['file', 'edit', 'paragraph', 'format', 'view', 'style', 'help']) {
    await menu(key)
    await q('.popover').waitFor()
    const contents = await q('.popover').innerText()
    assert.doesNotMatch(contents.replace('简体中文', ''), /[\p{Script=Han}]/u)
    if (key === 'style') await snap('language-selector')
    await press('Escape')
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(845, 600))
  await menu('file')
  await text('Preferences…').click()
  await text('Appearance').waitFor()
  await snap('preferences')
  assert.ok(await q('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await press('Escape')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 800))
  console.log('PASS English sample library, menus and narrow preferences')
  await press('Control+n')
  await q('.name-field').fill('Bilingual')
  await q('button[type=submit]').click()
  await q('.cm-content').waitFor()
  await page.keyboard.insertText('# Hello 你好\n\nMiddle')
  await press('ArrowLeft')
  await menu('style')
  await q('[data-language="zh-CN"]').click()
  await checkLang('zh-CN')
  await press('Escape')
  await page.keyboard.insertText('!')
  await press('Control+s')
  await press('Control+e')
  await text('Middl!e').waitFor()
  await close()
  await launch()
  await checkLang('zh-CN')
  await text('Middl!e').waitFor()
  await menu('file')
  await text('偏好设置…').click()
  await q('[data-language="en"]').click()
  await checkLang('en')
  await press('Escape')
  await press('Control+n')
  await q('.name-field').fill('Bilingual')
  await q('button[type=submit]').click()
  await text('That name is already in use. Choose another name.').waitFor()
  await press('Escape')
  const file = path.join(profile, 'Inky Notes/Travel Journal/Bilingual.md')
  assert.match(await fs.readFile(file, 'utf8'), /Hello 你好/)
  await press('Control+e')
  await press('Control+End')
  await page.keyboard.insertText('user draft')
  await fs.writeFile(file, '# External change')
  await press('Control+s')
  await text('File changed on disk').waitFor()
  await text('Discard and Reload').click()
  await q('.cm-content').filter({ hasText: 'External change' }).waitFor()
  await close()
  console.log(
    'PASS switching language while editing, cursor position, persistence, duplicate names and conflicts',
  )
  const old = await fs.mkdtemp(path.join(out, 'legacy-'))
  const upgrade = await fs.mkdtemp(path.join(out, 'upgrade-'))
  const root = path.join(old, '墨页笔记')
  await fs.mkdir(root)
  await fs.writeFile(path.join(root, '旧笔记.md'), '# Keep this document')
  const data = JSON.stringify({
    root,
    look: { layout: 2, size: 19, theme: 'dark', side: true, serif: false },
    stores: { [root]: { stars: ['旧笔记.md'], closed: [], recent: ['旧笔记.md'] } },
  })
  await fs.writeFile(path.join(old, 'settings.json'), data)
  await launch(upgrade, { INKY_TEST_LEGACY: old })
  await text('Keep this document').waitFor()
  assert.equal(await q('.starred').count(), 1)
  assert.equal(await q('article').evaluate((el) => getComputedStyle(el).fontSize), '19px')
  assert.equal(await q('.app.dark').count(), 1)
  await close()
  assert.equal(await fs.readFile(path.join(old, 'settings.json'), 'utf8'), data)
  assert.deepEqual(await fs.readdir(root), ['旧笔记.md'])
  assert.deepEqual(errors, [])
  console.log('PASS legacy library, favorites, appearance and unchanged original preferences')
} catch (err) {
  if (page && !page.isClosed()) {
    await snap('language-error').catch(() => {})
    console.log((await q('body').innerText()).slice(-420))
  }
  console.log(errors)
  throw err
} finally {
  if (app) await app.close().catch(() => app.process().kill())
}
