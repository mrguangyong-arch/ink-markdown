import { _electron as electron } from 'playwright-core'
import electronPath from 'electron'
import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:https'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const out = path.resolve('.test-output')
await fs.mkdir(out, { recursive: true })
const profile = await fs.mkdtemp(path.join(out, 'updates-'))
const { version } = JSON.parse(await fs.readFile('package.json', 'utf8'))
const hostTest = process.argv.includes('--upgrade')
let mode = 'ok',
  hits = 0
const tls = JSON.parse(
  execFileSync('pwsh', ['-NoProfile', '-File', 'tests/loopback-cert.ps1'], {
    encoding: 'utf8',
    windowsHide: true,
  }),
)
const server = createServer(tls, async (req, res) => {
  hits++
  if (req.url === '/inky-update.json') {
    if (mode === 'tampered') {
      res.end('{}')
      return
    }
    res.end(await fs.readFile('release/inky-update.json'))
    return
  }
  if (req.url !== '/Inky-Setup-' + version + '-x64.exe') {
    res.writeHead(404)
    res.end()
    return
  }
  if (mode === 'slow') {
    res.write('wait')
    return
  }
  if (mode === 'broken') {
    res.end('broken')
    return
  }
  createReadStream('release' + req.url).pipe(res)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const src = 'https://127.0.0.1:' + server.address().port + '/inky-update.json'
let app, page
const errors = []
async function launch() {
  app = await electron.launch({
    executablePath: hostTest ? electronPath : path.resolve('release/Inky/Inky.exe'),
    args: hostTest ? [path.resolve('tests/update-host.cjs')] : [],
    env: {
      ...process.env,
      INKY_PROFILE: profile,
      INKY_TEST_LANGUAGE: 'zh-CN',
    },
  })
  // Trust only the ephemeral fixture in this test process, with normal hostname/chain verification.
  await app.evaluate((_, cert) => {
    const tls = process.getBuiltinModule('node:tls')
    tls.setDefaultCACertificates([...tls.getCACertificates('default'), cert])
  }, tls.cert)
  page = await app.firstWindow()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
  await page.waitForSelector('article')
}
const btn = (name) => page.getByRole('button', { name, exact: true })
const q = (s) => page.locator(s)
const phase = async (name) => q('[data-phase="' + name + '"]').waitFor({ timeout: 20000 })
const open = async () => {
  await q('[data-menu=help]').click()
  await btn('检查更新…').click()
  await q('#update-source').waitFor()
}
const close = async () => {
  const closed = app.waitForEvent('close')
  await q('.windows button.close').click()
  await closed
  app = null
}
try {
  await launch()
  await open()
  assert.equal(hits, 0)
  if (!hostTest) await page.screenshot({ path: path.join(out, 'update-default.png'), scale: 'css' })
  await q('#update-source').fill('http://invalid.example/inky-update.json')
  await btn('保存并检查').click()
  await phase('error')
  assert.equal(hits, 0)
  await q('#update-source').fill(src)
  await q('#auto-check').check()
  await btn('保存并检查').click()
  if (!hostTest) {
    await phase('current')
    const cleanQueue = await page.evaluate(async () => {
      try {
        await window.moye.create('旅行手记', '山野漫游笔记.md', false)
      } catch {
        return window.moye.updates({ op: 'install' }).then(
          (s) => s.phase === 'current',
          () => false,
        )
      }
      return false
    })
    assert.equal(cleanQueue, true, 'previous rejected write should not block a subsequent command')
    assert.ok((await q('.updater').innerText()).includes(version))
    await page.screenshot({ path: path.join(out, 'update-settings.png'), scale: 'css' })
    mode = 'tampered'
    await btn('检查更新').click()
    await phase('error')
    await page.getByText('更新清单签名无效或来源不可信。').waitFor()
    await q('#update-source').fill('')
    await btn('保存设置').click()
    await phase('idle')
    assert.equal(await q('#auto-check').isChecked(), false)
    await page.keyboard.press('Escape')
    await q('[data-menu=style]').click()
    await q('[data-language=en]').click()
    await page.keyboard.press('Escape')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(845, 600))
    await q('[data-menu=help]').click()
    await btn('Check for Updates…').click()
    await phase('idle')
    assert.doesNotMatch(await q('.updater').innerText(), /[\p{Script=Han}]/u)
    assert.equal(await q('#update-source').inputValue(), '')
    assert.ok(await q('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await page.screenshot({ path: path.join(out, 'update-english.png'), scale: 'css' })
    await page.keyboard.press('Escape')
    await close()
    console.log('PASS release client configuration, current version, untrusted manifest and opt-out')
  } else {
    await phase('available')
    await page.keyboard.press('Escape')
    await close()
    const prefs = path.join(profile, 'updates.json')
    const config = JSON.parse(await fs.readFile(prefs, 'utf8'))
    await fs.writeFile(prefs, JSON.stringify({ ...config, attempt: 0 }))
    const prior = hits
    await launch()
    await q('[data-menu=help].update-dot').waitFor({ timeout: 10000 })
    assert.equal(hits, prior + 1)
    await open()
    await phase('available')
    await page.screenshot({ path: path.join(out, 'update-release.png'), scale: 'css' })
    await btn('跳过此版本').click()
    await phase('idle')
    await btn('检查更新').click()
    await phase('available')
    mode = 'slow'
    await btn('下载更新').click()
    await phase('downloading')
    await btn('取消下载').click()
    await phase('available')
    mode = 'broken'
    await btn('下载更新').click()
    await phase('error')
    mode = 'ok'
    await btn('检查更新').click()
    await phase('available')
    await btn('下载更新').click()
    await phase('ready')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+e')
    await q('.cm-content').waitFor()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText('unsaved draft')
    const current = path.join(profile, 'Inky 笔记', '旅行手记', '山野漫游笔记.md')
    await fs.writeFile(current, '# External change')
    await open()
    await phase('ready')
    await btn('保存并打开安装程序').click()
    await btn('放弃修改并重新载入').waitFor()
    await assert.rejects(fs.access(path.join(profile, 'handoff.json')))
    assert.equal(await fs.readFile(current, 'utf8'), '# External change')
    await btn('放弃修改并重新载入').click()
    await q('.cm-content').filter({ hasText: 'External change' }).waitFor()
    const queueOK = await page.evaluate(async () => {
      try {
        await window.moye.create('旅行手记', '山野漫游笔记.md', false)
      } catch {
        return window.moye.updates({ op: 'status' }).then((s) => s.phase === 'ready')
      }
      return false
    })
    assert.ok(queueOK)
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText('save-before-update')
    await open()
    await phase('ready')
    await page.screenshot({ path: path.join(out, 'update-ready.png'), scale: 'css' })
    const closed = app.waitForEvent('close', { timeout: 15000 })
    await btn('保存并打开安装程序').click()
    await closed
    app = null
    const launchInfo = JSON.parse(await fs.readFile(path.join(profile, 'handoff.json'), 'utf8'))
    assert.ok(launchInfo.saved)
    assert.ok(launchInfo.file.endsWith('.exe'))
    console.log(
      'PASS verified installer over HTTPS loopback, skip, cancel, damaged download, note saved before simulated setup handoff',
    )
  }
  assert.deepEqual(errors, [])
} catch (e) {
  if (page && !page.isClosed()) {
    console.log((await q('body').innerText()).slice(-300))
    await page.screenshot({ path: path.join(out, 'update-error.png') }).catch(() => {})
  }
  throw e
} finally {
  if (app) await app.close().catch(() => app.process().kill())
  server.closeAllConnections()
  server.close()
}
