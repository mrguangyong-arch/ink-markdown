import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { Vault } from '../desktop/vault'
import { Library } from '../desktop/library'
import { defaults } from '../src/shared'

async function fixture() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'inky-vault-'))
  const root = path.join(profile, 'notes')
  await fs.mkdir(root)
  const lib = new Library(root)
  const vault = new Vault(profile, lib)
  const file = await lib.create('', '初稿', false, '\ufeffA\r\nB')
  const doc = await lib.read(file)
  return { profile, root, lib, vault, file, doc }
}
test('crash drafts survive restart, preserve external edits and concurrent new drafts', async () => {
  const { profile, root, lib, vault, file, doc } = await fixture()
  const draft = { ...doc, text: 'before crash' }
  await vault.stage(draft)
  await fs.writeFile(path.join(root, file), 'external')
  await assert.rejects(vault.save(draft), /INKY_CONFLICT/)
  const next = new Vault(profile, lib)
  const [entry] = await next.records('draft', file)
  assert.equal((await next.preview('draft', entry.id)).text, draft.text)
  await next.stage({ ...doc, text: 'edited again' })
  assert.equal((await next.records('draft', file)).length, 2)
  const copy = await next.copy('draft', entry.id)
  assert.equal((await lib.read(copy)).text, draft.text)
  assert.equal((await lib.read(file)).text, 'external')
  assert.equal((await next.records('draft', file)).length, 1)
  await assert.rejects(next.preview('draft', '../settings'))
})
test('history keeps old content, follows renames and never drops a later draft', async () => {
  const { vault, doc, file, lib } = await fixture()
  const newer = { ...doc, text: 'newer' }
  await vault.stage(newer)
  const saved = await vault.save({ ...doc, text: 'middle' })
  assert.equal((await vault.records('draft', file)).length, 1)
  await vault.save({ ...saved, text: newer.text })
  assert.equal((await vault.records('draft', file)).length, 0)
  const moved = await lib.rename(file, '改名')
  await vault.relocate(file, moved)
  const entries = await vault.records('history', moved)
  assert.equal(entries.length, 2)
  const copy = await vault.copy('history', entries[1].id)
  assert.equal((await lib.read(copy)).text, doc.text)
  assert.equal((await lib.read(copy)).bom, true)
  assert.equal((await lib.read(copy)).crlf, true)
})
test('daily backups are per library, include images and preferences, restore to fresh folders', async () => {
  const { profile, root, vault, file, doc } = await fixture()
  await fs.writeFile(path.join(root, 'image.png'), 'image')
  await fs.writeFile(path.join(root, 'secret.env'), 'private')
  await fs.mkdir(path.join(root, 'empty'))
  await fs.mkdir(path.join(root, '.moye-trash'))
  await fs.writeFile(path.join(root, '.moye-trash', 'old.md'), 'private')
  const prefs = { ...defaults, stars: [file] }
  await vault.backup(true, prefs)
  await vault.backup(true, prefs)
  const [backup] = await vault.backups()
  assert.equal((await vault.backups()).length, 1)
  assert.equal(backup.count, 2)
  await fs.writeFile(path.join(root, file), 'external')
  const restored = await vault.restore(backup.id, profile)
  assert.deepEqual(restored.prefs.stars, [file])
  assert.equal((await new Library(restored.root).read(file)).text, doc.text)
  assert.equal(await fs.readFile(path.join(restored.root, 'image.png'), 'utf8'), 'image')
  assert.deepEqual((await fs.readdir(restored.root)).sort(), ['empty', 'image.png', file].sort())
  assert.notEqual((await vault.restore(backup.id, profile)).root, restored.root)
  assert.equal(await fs.readFile(path.join(root, file), 'utf8'), 'external')
  await assert.rejects(vault.restore('..', profile))
  const other = new Vault(profile, new Library(restored.root))
  assert.deepEqual(await other.backups(), [])
})
test('corrupted draft does not hide separate healthy drafts', async () => {
  const { vault, doc } = await fixture()
  await vault.stage({ ...doc, text: 'valid' })
  async function corrupt() {
    const dir = await vault.directory('draft')
    await fs.writeFile(path.join(dir, 'a'.repeat(64) + '-1700000000000-' + 'a'.repeat(36)), '{')
  }
  await corrupt()
  assert.equal((await vault.records('draft', '')).length, 1)
  assert.equal(vault.unreadableDrafts, true)
})
test('recovered history retains original image when moving between folders with duplicate image names', async () => {
  const { vault, lib, file, doc, root } = await fixture()
  const withImage = await lib.write({ ...doc, text: '![x](photo.png)' })
  await fs.writeFile(path.join(root, 'photo.png'), 'original')
  await vault.save({ ...withImage, text: 'new' })
  const dir = await lib.create('', 'Folder', true)
  await fs.writeFile(path.join(root, dir, 'photo.png'), 'different')
  const dest = await lib.move(file, dir)
  await vault.relocate(file, dest)
  const [snapshot] = await vault.records('history', dest)
  assert.equal((await vault.preview('history', snapshot.id)).text, withImage.text)
  const recovered = await vault.copy('history', snapshot.id)
  assert.equal((await lib.read(recovered)).text, '![x](../photo.png)')
})
test('30-version cap, manual backup retention and integrity check on restore', async () => {
  const { lib, vault, doc, profile, file } = await fixture()
  let note = doc
  for (let i = 1; i <= 32; i++) note = await vault.save({ ...note, text: String(i) })
  const versions = await vault.records('history', file)
  assert.equal(versions.length, 30)
  assert.equal((await vault.preview('history', versions[0].id)).text, '31')
  assert.equal((await vault.preview('history', versions.at(-1)!.id)).text, '2')
  await vault.backup(false, {})
  const [manual] = await vault.backups()
  const backups = await vault.directory('backups')
  // Advance sample timestamps on disk to exercise the rolling 7-day policy without changing system time.
  for (let day = 0; day < 9; day++) {
    await vault.backup(true, {})
    const latest = (await vault.backups()).find((x) => x.automatic)!
    const file = path.join(backups, latest.id, 'manifest.json')
    const meta = JSON.parse(await fs.readFile(file, 'utf8'))
    meta.time = Date.UTC(2020, 0, day + 1)
    await fs.writeFile(file, JSON.stringify(meta))
  }
  const list = await vault.backups()
  assert.equal(list.filter((x) => x.automatic).length, 7)
  assert.ok(list.some((x) => x.id === manual.id))
  await fs.writeFile(path.join(backups, manual.id, 'notes', file), 'damaged')
  await assert.rejects(vault.restore(manual.id, profile))
  assert.equal((await lib.read(file)).text, '32')
})
