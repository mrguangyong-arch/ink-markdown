import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
const temp = path.resolve('.test-output')
await fs.mkdir(temp, { recursive: true })
const profile = await fs.mkdtemp(path.join(temp, 'backup-order-'))
const root = path.join(profile, 'Library')
await fs.mkdir(path.join(root, 'Archive'), { recursive: true })
await fs.mkdir(path.join(root, 'Projects'))
await fs.writeFile(path.join(root, 'welcome.md'), '# Inky')
await fs.writeFile(path.join(root, 'Projects', 'idea.md'), '# Idea\n\n![Sketch](art.png)')
await fs.copyFile('build/icon.png', path.join(root, 'Projects', 'art.png'))
await fs.writeFile(path.join(root, 'link.md'), '[Idea](Projects/idea.md)')
await fs.writeFile(
  path.join(profile, 'settings.json'),
  JSON.stringify({
    root,
    look: { language: 'en' },
    stores: { [root]: { recent: ['welcome.md'], stars: ['Projects/idea.md'] } },
  }),
)
const app = await electron.launch({
  executablePath: path.resolve(process.env.INKY_TEST_EXE || 'release/Inky/Inky.exe'),
  args: [],
  env: { ...process.env, INKY_PROFILE: profile },
})
try {
  const page = await app.firstWindow()
  await page.waitForSelector('article h1')
  const status = await page.evaluate(async () => {
    const api = window.moye
    await api.move('Projects/idea.md', 'Archive')
    await api.move('Archive/idea.md', '')
    return api.protection('')
  })
  assert.equal(status.backups.length, 1)
  const [home] = await fs.readdir(path.join(profile, '.inky-safety'))
  const backup = path.join(profile, '.inky-safety', home, 'backups', status.backups[0].id)
  const metadata = JSON.parse(await fs.readFile(path.join(backup, 'manifest.json'), 'utf8'))
  assert.deepEqual(metadata.prefs.stars, ['Archive/idea.md'])
  assert.equal(
    await fs.readFile(path.join(backup, 'notes', 'link.md'), 'utf8'),
    '[Idea](Archive/idea.md)',
  )
  assert.match(
    await fs.readFile(path.join(backup, 'notes', 'Archive', 'idea.md'), 'utf8'),
    /\.\.\/Projects\/art.png/,
  )
  assert.equal(await fs.readFile(path.join(root, 'link.md'), 'utf8'), '[Idea](idea.md)')
  console.log(
    'PASS automatic backup stays consistent across consecutive moves, including favorites and backlinks',
  )
} finally {
  await app.close()
}
