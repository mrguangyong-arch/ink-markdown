import { _electron as electron } from 'playwright-core'
import electronPath from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

const out = path.resolve('.test-output')
await fs.mkdir(out, { recursive: true })
const profile = await fs.mkdtemp(path.join(out, 'typeset-'))
const notes = path.join(profile, '文稿')
await fs.mkdir(notes)
const note = path.join(notes, '公式 & 图表.md')
const html = path.join(profile, '独立页面.html')
const pdf = path.join(profile, '文稿.pdf')
const source = [
  '# 排版',
  'Inline $x^2$ and `$code$`',
  '$$\n\\frac{1}{2}\n$$',
  '```mermaid\nflowchart LR\nA[中文] --> B[End]\n```',
  '```mermaid\ninvalid syntax\n```',
  '![local](图%201.png) ![blocked](https://invalid.test/a.png)',
  '- [x] Done',
  '[top](#排版)',
  '<script>throw new Error()</script>',
].join('\n\n')
await fs.writeFile(note, source)
await fs.copyFile('build/icon.png', path.join(notes, '图 1.png'))
const packaged = process.argv.includes('--packaged')
const app = await electron.launch({
  executablePath: packaged
    ? path.resolve(process.env.INKY_TEST_EXE || 'release/Inky/Inky.exe')
    : electronPath,
  args: packaged ? [note] : [process.env.INKY_TYPES_TEST_APP || '.', note],
  env: { ...process.env, INKY_PROFILE: profile, INKY_TEST_LANGUAGE: 'en' },
})
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  page.setDefaultTimeout(8000)
  await page.waitForSelector('article h1')
  assert.equal(await page.locator('article .katex').count(), 2)
  await page.locator('img[src^="data:image/svg+xml"]').waitFor()
  assert.match(await page.locator('pre code:visible').innerText(), /invalid syntax/)
  await app.evaluate(
    ({ dialog }, [html, pdf]) => {
      dialog.showSaveDialog = async (_w, opts) => ({
        canceled: false,
        filePath: opts.defaultPath.endsWith('.html') ? html : pdf,
      })
    },
    [html, pdf],
  )
  await page.keyboard.press('Control+e')
  await page.waitForSelector('.cm-content')
  await page.locator('[data-menu=file]').click()
  await page.locator('.menu-item').filter({ hasText: 'HTML' }).click()
  await page.getByText(/HTML.*exported/i).waitFor()
  const data = await fs.readFile(html, 'utf8')
  assert.ok(!/(<script|moye:\/\/|file:\/\/|<button|src="https?:)/i.test(data))
  assert.ok(data.includes('data:image/png;base64,'))
  assert.ok(data.includes('data:image/svg+xml'))
  assert.ok(data.includes('data:font/woff2;base64,'))
  await page.keyboard.press('Control+p')
  await page.getByText(/PDF.*exported/i).waitFor()
  assert.ok((await fs.stat(pdf)).size > 5000)
  assert.equal(await fs.readFile(note, 'utf8'), source)
  // Open the export after removing access to the source attachment.
  await fs.rename(path.join(notes, '图 1.png'), path.join(profile, 'moved.png'))
  const windowReady = app.waitForEvent('window', { timeout: 5000 })
  const browser = await app.evaluateHandle(({ BrowserWindow }, file) => {
    const win = new BrowserWindow({ show: false })
    void win.loadFile(file)
    return win
  }, html)
  const preview = await windowReady
  preview.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  preview.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await preview.waitForSelector('article')
  assert.equal(await preview.title(), '公式 & 图表')
  assert.equal(await preview.locator('article .katex-display').count(), 1)
  assert.equal(await preview.locator('a').getAttribute('href'), '#sec-排版')
  assert.equal(await preview.locator('input:disabled:checked').count(), 1)
  assert.deepEqual(
    await preview.evaluate(async () => {
      await Promise.all([...document.images].map((img) => img.decode()))
      const [font] = await document.fonts.load('16px KaTeX_Main', '1')
      const [text] = await document.fonts.load('16px "Open Sans"', 'Inline')
      return [font.status, text.status, document.images.length, document.images[1].naturalWidth]
    }),
    ['loaded', 'loaded', 2, 256],
  )
  await browser.evaluate((win) => win.destroy())
  assert.deepEqual(errors, [])
  console.log(
    'PASS offline formulas, Mermaid fallback, standalone HTML, embedded fonts/images, PDF',
    profile,
  )
} finally {
  await app.close()
}
