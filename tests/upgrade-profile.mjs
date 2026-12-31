import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
const [exe, profile, stage] = process.argv.slice(2)
const root = path.join(profile, '含 空格的文档库')
const note = '升级测试.md',
  restored = '待恢复.md'
const markdown = '# 升级前的笔记\n\n![图](附件.png)\n'
if (stage === 'old') {
  await fs.mkdir(root, { recursive: true })
  await fs.writeFile(path.join(root, note), markdown)
  await fs.writeFile(path.join(root, restored), 'deleted earlier')
  await fs.copyFile('samples/旅行手记/山野.png', path.join(root, '附件.png'))
  await fs.writeFile(
    path.join(profile, 'settings.json'),
    JSON.stringify({
      root,
      look: { language: 'zh-CN', theme: 'dark', layout: 2, side: true, size: 19 },
      stores: { [root]: { stars: [note], recent: [note], closed: [] } },
    }),
  )
}
const app = await electron.launch({
  executablePath: exe,
  args: [],
  env: { ...process.env, INKY_PROFILE: profile },
  timeout: 20000,
})
const instance = app.process()
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  await page.getByRole('heading', { name: '升级前的笔记' }).waitFor()
  await page.waitForFunction(() => document.querySelector('article img')?.naturalWidth > 500)
  assert.equal(await page.locator('.starred').count(), 1)
  assert.equal(await page.locator('article').evaluate((el) => getComputedStyle(el).fontSize), '19px')
  assert.equal(await page.locator('.app.dark').count(), 1)
  if (stage === 'old') {
    await page.evaluate((file) => window.moye.trash(file), restored)
  } else if (stage === 'rollback') {
    assert.equal(await fs.readFile(path.join(root, note), 'utf8'), markdown)
    assert.equal((await page.evaluate(() => window.moye.deleted()))[0].path, restored)
  } else {
    const status = await page.evaluate(() => window.moye.updates({ op: 'status' }))
    assert.equal(status.portable, false)
    assert.equal(status.version, JSON.parse(await fs.readFile('package.json', 'utf8')).version)
    const prior = await fs.readFile(path.join(root, note), 'utf8')
    if (stage === 'new') {
      assert.equal(prior, markdown)
      const trash = await page.evaluate(() => window.moye.deleted())
      assert.equal(trash[0].path, restored)
      await page.evaluate((id) => window.moye.restore(id), trash[0].id)
      await page.keyboard.press('Control+e')
      await page.locator('.cm-content').waitFor()
      await page.keyboard.press('Control+End')
      await page.keyboard.insertText('after-upgrade')
      await page.keyboard.press('Control+s')
    } else assert.match(prior, /after-upgrade/)
    assert.equal(await fs.readFile(path.join(root, restored), 'utf8'), 'deleted earlier')
  }
  const closed = app.waitForEvent('close')
  await page.locator('button.close').click()
  await closed
  console.log('PASS', stage, 'installed version, profile, note and attachment')
} finally {
  if (instance.exitCode === null) await app.close().catch(() => {})
}
