import { _electron as electron } from 'playwright-core'
import binary from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'
const dir = path.resolve('.test-output')
await fs.mkdir(dir, { recursive: true })
const profile = await fs.mkdtemp(path.join(dir, 'preview-'))
const app = await electron.launch({
  executablePath: binary,
  args: ['.'],
  env: { ...process.env, INKY_PROFILE: profile },
  timeout: 12000,
})
try {
  app.process().stderr.on('data', (d) => console.log(String(d).slice(0, 600)))
  const page = await app.firstWindow({ timeout: 8000 })
  page.on('pageerror', (e) => console.log('ERROR', e))
  page.on('console', (m) => console.log(m.type(), m.text()))
  page.setDefaultTimeout(4000)
  await page.waitForTimeout(1200)
  console.log((await page.locator('body').innerText()).slice(0, 400))
  const snap = async (name) => {
    await page.waitForTimeout(450)
    await page.screenshot({ path: path.join(dir, name + '.png'), scale: 'css' })
  }
  await snap('reading')
  await page.keyboard.press('Control+e')
  await snap('edit')
  await page.keyboard.press('Control+e')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(995, 690))
  await snap('small')
  await page.locator('[data-menu="style"]').click()
  await page.getByText('深色', { exact: true }).click()
  await page.keyboard.press('Escape')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 820))
  await snap('dark')
} finally {
  await app.close().catch(() => app.process().kill())
}
