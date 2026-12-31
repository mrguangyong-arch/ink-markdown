import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, createHash } from 'node:crypto'
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  manifestUrl,
  readManifest,
  isNewer,
  Updater,
  DEFAULT_UPDATE_REPO,
  DEFAULT_UPDATE_SOURCE,
} from '../desktop/updates'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const key = publicKey.export({ type: 'spki', format: 'pem' }).toString()
const bytes = Buffer.from('fixture, never run')
const base = {
  product: 'Inky',
  platform: 'win32-x64',
  version: '1.3.0',
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  notes: { en: 'New', 'zh-CN': '新版' },
}
function signed(change: object = {}) {
  const data = JSON.stringify({ ...base, ...change })
  return JSON.stringify({
    data,
    signature: sign(null, Buffer.from(data), privateKey).toString('base64'),
  })
}
test('更新源限制、GitHub Releases 与稳定版比较', () => {
  assert.equal(
    manifestUrl('https://github.com/test-user/inky/'),
    'https://github.com/test-user/inky/releases/latest/download/inky-update.json',
  )
  assert.equal(
    manifestUrl('https://example.org/updates/inky-update.json'),
    'https://example.org/updates/inky-update.json',
  )
  for (const bad of [
    'file:///tmp/inky-update.json',
    'https://user:pass@site/inky-update.json',
    'http://127.0.0.1/inky-update.json',
    'https://site/index.html',
    'https://site/inky-update.json?token=x',
  ])
    assert.throws(() => manifestUrl(bad))
  assert.ok(isNewer('1.10.0', '1.9.8'))
  assert.ok(!isNewer('1.2.0', '1.2.0') && !isNewer('0.9.9', '1.2.0'))
})
test('更新清单验签，拒绝伪造、错平台、超大文件和非法版本', () => {
  assert.deepEqual(readManifest(signed(), key), base)
  for (const value of [
    '{}',
    signed().replace('1.3.0', '9.3.0'),
    signed({ platform: 'mac' }),
    signed({ version: '../x' }),
    signed({ size: 1e10 }),
    signed({ notes: { en: 43 } }),
  ]) {
    assert.throws(() => readManifest(value, key))
  }
})
test('受控源的自动检查、跳过、手动重试、取消、坏包、安装前二次校验与断网', async (t) => {
  const profile = await mkdtemp(path.join(tmpdir(), 'inky-test-'))
  let version = '1.3.0',
    mode = 'ok',
    hits = 0,
    launches = 0
  const server = createServer((req, res) => {
    hits++
    if (req.url === '/inky-update.json') {
      if (mode === 'redirect') {
        res.writeHead(302, { Location: 'file:///tmp/inky-update.json' })
        res.end()
        return
      }
      res.end(mode === 'invalid' ? '{}' : signed({ version }))
      return
    }
    if (req.url !== '/Inky-Setup-1.3.0-x64.exe') {
      res.writeHead(404)
      res.end()
      return
    }
    if (mode === 'hang') {
      res.write(bytes.subarray(0, 4))
      return
    }
    res.end(mode === 'bad' ? Buffer.alloc(bytes.length) : bytes)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    server.closeAllConnections()
    server.close()
    await rm(profile, { recursive: true, force: true })
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw Error()
  const source = 'http://127.0.0.1:' + address.port + '/inky-update.json'
  const make = (launchFailure = false) =>
    new Updater({
      profile,
      version: '1.2.0',
      key,
      portable: false,
      localTest: true,
      launch: async (file) => {
        assert.deepEqual(await readFile(file), bytes)
        if (launchFailure) return 'Cannot open installer'
        launches++
        return ''
      },
    })
  const u = make()
  await u.load()
  await u.automatic()
  assert.equal(hits, 0)
  await u.run({ op: 'configure', source, auto: true })
  assert.equal(await u.automatic(), true)
  assert.equal(u.status.phase, 'available')
  await u.run({ op: 'skip' })
  const resume = make()
  await resume.load()
  assert.equal(resume.status.skipped, '1.3.0')
  await resume.automatic()
  assert.equal(hits, 1)
  version = '1.2.0'
  assert.equal((await u.run({ op: 'check' })).phase, 'current')
  version = '1.3.0'
  mode = 'invalid'
  assert.equal((await u.run({ op: 'check' })).error, 'untrusted')
  mode = 'redirect'
  assert.equal((await u.run({ op: 'check' })).phase, 'error')
  mode = 'ok'
  assert.equal((await u.run({ op: 'check' })).phase, 'available')
  mode = 'hang'
  const download = u.run({ op: 'download' })
  await new Promise((resolve) => setTimeout(resolve, 70))
  await u.run({ op: 'cancel' })
  await download
  assert.equal(u.status.phase, 'available')
  mode = 'bad'
  assert.equal((await u.run({ op: 'download' })).error, 'corrupt')
  assert.deepEqual(await readdir(path.join(profile, 'updates')), [])
  mode = 'ok'
  await u.run({ op: 'check' })
  assert.equal((await u.run({ op: 'download' })).phase, 'ready')
  const cache = path.join(profile, 'updates')
  const file = (await readdir(cache)).find((f) => f.endsWith('.exe'))!
  await writeFile(path.join(cache, file), 'modified')
  assert.equal((await u.run({ op: 'install' })).error, 'corrupt')
  assert.equal(launches, 0)
  await u.run({ op: 'check' })
  await u.run({ op: 'download' })
  await u.run({ op: 'install' })
  assert.equal(launches, 1)
  const failed = make(true)
  await failed.load()
  await failed.run({ op: 'check' })
  await failed.run({ op: 'download' })
  assert.equal((await failed.run({ op: 'install' })).error, 'launch')
  await failed.run({ op: 'check' })
  await failed.run({ op: 'download' })
  assert.equal((await failed.run({ op: 'configure', source: '', auto: false })).phase, 'idle')
  assert.equal((await failed.run({ op: 'install' })).phase, 'idle')
  assert.equal(launches, 1)
  await failed.run({ op: 'configure', source, auto: true })
  server.closeAllConnections()
  server.close()
  const off = make()
  await off.load()
  assert.equal((await off.run({ op: 'check' })).error, 'network')
  await off.run({ op: 'configure', source: '', auto: false })
  assert.equal(off.status.source, '')
})
test('默认 GitHub 更新源生效，且手动清空后重启保持离线', async (t) => {
  assert.equal(manifestUrl(DEFAULT_UPDATE_REPO), DEFAULT_UPDATE_SOURCE)
  const profile = await mkdtemp(path.join(tmpdir(), 'inky-default-update-'))
  t.after(() => rm(profile, { recursive: true, force: true }))
  const make = () =>
    new Updater({
      profile,
      version: '1.3.0',
      key,
      portable: false,
      localTest: false,
      defaultSource: DEFAULT_UPDATE_SOURCE,
      defaultAuto: true,
      launch: async () => '',
    })
  const fresh = make()
  await fresh.load()
  assert.equal(fresh.status.source, DEFAULT_UPDATE_SOURCE)
  assert.equal(fresh.status.auto, true)
  await fresh.run({ op: 'configure', source: '', auto: false })
  assert.equal(fresh.status.source, '')
  assert.equal(fresh.status.auto, false)
  const reloaded = make()
  await reloaded.load()
  assert.equal(reloaded.status.source, '')
  assert.equal(reloaded.status.auto, false)
})
