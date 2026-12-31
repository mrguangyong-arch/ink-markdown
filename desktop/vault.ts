import { randomUUID, createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { localLinks, relink } from './relink'
import { Library, replaceFile } from './library'
import {
  ext,
  label,
  parent,
  type Backup,
  type Doc,
  type Prefs,
  type Snapshot,
  type SnapshotKind,
} from '../src/shared'
import { t } from '../src/i18n'

const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const invalid = (): never => {
  throw new Error(t('本地恢复记录不可用或已损坏。'))
}
const uuid = /^[0-9a-f-]{36}$/
const recordId = /^[0-9a-f]{64}-\d{13}-[0-9a-f-]{36}$/
const supported = /\.(md|markdown|png|jpe?g|gif|bmp|ico|avif|webp)$/i
const safe = (name: string) =>
  name &&
  !name.startsWith('.') &&
  !/[<>:"/\\|?*\u0000-\u001f]|[ .]$/.test(name) &&
  !['node_modules', '$recycle.bin', 'system volume information'].includes(name.toLowerCase())
const isNote = (name: string) =>
  typeof name === 'string' && ext.test(name) && name.split('/').every(safe)
type RecordFile = Snapshot & Pick<Doc, 'text' | 'bom' | 'crlf'> & { relocatedText?: string }
type Manifest = Backup & { prefs: Partial<Prefs>; files: Record<string, string> }

async function plain(file: string, folder = false) {
  const stat = await fs.lstat(file)
  if (folder ? !stat.isDirectory() : !stat.isFile()) invalid()
  return stat
}
async function ensure(dir: string) {
  try {
    await fs.mkdir(dir)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
  }
  await plain(dir, true)
}
// Never accept a path from a record as a source or destination for copying.
async function copyTree(source: string, dest: string, verify?: Record<string, string>) {
  const files: Record<string, string> = Object.create(null)
  let bytes = 0,
    count = 0
  const walk = async (from: string, to: string, prefix: string) => {
    await plain(from, true)
    await fs.mkdir(to)
    for (const entry of await fs.readdir(from, { withFileTypes: true })) {
      if (!safe(entry.name) || entry.isSymbolicLink()) continue
      const src = path.join(from, entry.name),
        target = path.join(to, entry.name)
      const rel = prefix + entry.name
      if (entry.isDirectory()) await walk(src, target, rel + '/')
      else if (entry.isFile() && supported.test(entry.name)) {
        const stat = await plain(src)
        bytes += stat.size
        if (++count > 10000 || bytes > 512 * 1024 * 1024)
          throw new Error(t('文档库备份上限为 1 万个文件和 512 MB。'))
        const data = await fs.readFile(src)
        if (data.length !== stat.size) invalid()
        files[rel] = digest(data)
        if (verify && verify[rel] !== files[rel]) invalid()
        await fs.writeFile(target, data, { flag: 'wx' })
      }
    }
  }
  await walk(source, dest, '')
  if (verify && Object.keys(verify).length !== count) invalid()
  return { files, count, bytes }
}

export class Vault {
  private active = new Map<string, string>()
  private home: string
  constructor(
    profile: string,
    private lib: Library,
  ) {
    this.home = path.join(profile, '.inky-safety', digest(lib.root.toLowerCase()))
  }
  async directory(kind: SnapshotKind | 'backups') {
    if (!['draft', 'history', 'backups'].includes(kind)) invalid()
    await ensure(path.dirname(this.home))
    await ensure(this.home)
    const dir = path.join(this.home, kind)
    await ensure(dir)
    return dir
  }
  private async ids(kind: SnapshotKind, file = '') {
    const dir = await this.directory(kind)
    return (await fs.readdir(dir))
      .filter((n) => recordId.test(n) && (!file || n.startsWith(digest(file) + '-')))
      .sort()
      .reverse()
  }
  async preview(kind: SnapshotKind, id: string): Promise<RecordFile> {
    if (!recordId.test(id)) invalid()
    const file = path.join(await this.directory(kind), id)
    await plain(file)
    const data = JSON.parse(await fs.readFile(file, 'utf8'))
    if (
      data.id !== id ||
      !isNote(data.path) ||
      typeof data.text !== 'string' ||
      !Number.isFinite(data.time)
    )
      invalid()
    return data
  }
  unreadableDrafts = false
  async records(kind: SnapshotKind, file: string): Promise<Snapshot[]> {
    if (kind === 'history' && !file) return []
    if (kind === 'draft') this.unreadableDrafts = false
    const out: Snapshot[] = []
    for (const id of await this.ids(kind, kind === 'history' ? file : '')) {
      if (kind === 'history') out.push({ id, path: file, time: Number(id.split('-')[1]) })
      else {
        try {
          const data = await this.preview(kind, id)
          out.push({ id, path: data.path, time: data.time })
        } catch {
          this.unreadableDrafts = true
        }
      }
    }
    return out.sort((a, b) => b.time - a.time)
  }
  private async record(
    kind: SnapshotKind,
    doc: Pick<Doc, 'path' | 'text' | 'bom' | 'crlf'>,
    id?: string,
    time = Date.now(),
    relocatedText?: string,
  ) {
    if (!isNote(doc.path)) invalid()
    const key = id || digest(doc.path) + '-' + time + '-' + randomUUID()
    const data: RecordFile = {
      id: key,
      time,
      path: doc.path,
      text: doc.text,
      relocatedText,
      bom: doc.bom,
      crlf: doc.crlf,
    }
    await replaceFile(path.join(await this.directory(kind), key), JSON.stringify(data))
    return key
  }
  // Draft I/O stays responsive even while a library backup holds the mutation queue.
  private draftTail = Promise.resolve()
  private draftOperation(op: () => Promise<void>) {
    const result = this.draftTail.then(op)
    this.draftTail = result.catch(() => {})
    return result
  }
  stage(doc: Doc, dirty = true) {
    return this.draftOperation(async () => {
      const id = this.active.get(doc.path)
      if (dirty) this.active.set(doc.path, await this.record('draft', doc, id))
      else if (id) await this.discard(id)
    })
  }
  async discard(id: string) {
    if (!recordId.test(id)) invalid()
    await fs.unlink(path.join(await this.directory('draft'), id))
    for (const [file, key] of this.active) if (key === id) this.active.delete(file)
  }
  async save(doc: Doc) {
    const old = await this.lib.read(doc.path).catch(() => null)
    if (old && old.version === doc.version && old.text !== doc.text) {
      await this.record('history', old)
      const dir = await this.directory('history')
      const entries = await this.ids('history', doc.path)
      for (const id of entries.slice(30)) await fs.unlink(path.join(dir, id))
    }
    const saved = await this.lib.write(doc)
    await this.draftOperation(async () => {
      const id = this.active.get(doc.path)
      if (id && (await this.preview('draft', id)).text === doc.text) await this.discard(id)
    }).catch(() => {})
    return saved
  }
  async relocate(from: string, to: string) {
    if (from === to) return
    const dir = await this.directory('history')
    const folder = (await fs.stat(await this.lib.location(to))).isDirectory()
    for (const id of await this.ids('history', folder ? '' : from)) {
      const record = await this.preview('history', id).catch(() => null)
      if (!record) continue
      if (record.path === from || record.path.startsWith(from + '/')) {
        const body = record.relocatedText ?? record.text
        const moved = relink(body, localLinks(body, record.path), record.path, from, to, folder)
        await this.record(
          'history',
          { ...record, path: to + record.path.slice(from.length) },
          undefined,
          record.time,
          moved === record.text ? undefined : moved,
        )
        await fs.unlink(path.join(dir, id))
      }
    }
  }
  async copy(kind: SnapshotKind, id: string) {
    const data = await this.preview(kind, id)
    const dir = parent(data.path)
    const destination = dir && (await this.lib.location(dir).catch(() => null)) ? dir : ''
    const suffix = ' - ' + t('恢复副本') + ' ' + randomUUID().slice(0, 6) + '.md'
    const body = data.relocatedText ?? data.text
    const text = (data.bom ? '\ufeff' : '') + (data.crlf ? body.replace(/\r?\n/g, '\r\n') : body)
    const file = await this.lib.create(destination, label(data.path).slice(0, 145) + suffix, false, text)
    if (kind === 'draft') await this.discard(id)
    return file
  }
  private async metadata(id: string): Promise<Manifest> {
    if (!uuid.test(id)) invalid()
    const folder = path.join(await this.directory('backups'), id)
    await plain(folder, true)
    const manifest = path.join(folder, 'manifest.json')
    await plain(manifest)
    const value = JSON.parse(await fs.readFile(manifest, 'utf8'))
    if (
      value.id !== id ||
      !Number.isFinite(value.time) ||
      typeof value.automatic !== 'boolean' ||
      !value.files ||
      !value.prefs
    )
      invalid()
    return value
  }
  async backups() {
    const out: Backup[] = []
    for (const id of await fs.readdir(await this.directory('backups'))) {
      if (!uuid.test(id)) continue
      try {
        const { time, count, bytes, automatic } = await this.metadata(id)
        out.push({ id, time, count, bytes, automatic })
      } catch {
        /* A partial copy without a valid manifest is never offered for restore. */
      }
    }
    return out.sort((a, b) => b.time - a.time)
  }
  private async removeIncompleteOrExpired(id: string) {
    if (!uuid.test(id)) invalid()
    const base = await fs.realpath(await this.directory('backups'))
    const dir = path.join(base, id)
    await plain(dir, true)
    if (path.dirname(await fs.realpath(dir)) !== base) invalid()
    await fs.rm(dir, { recursive: true })
  }
  async backup(automatic: boolean, prefs: Partial<Prefs>) {
    const existing = automatic ? (await this.backups()).filter((x) => x.automatic) : []
    if (existing.some((x) => new Date(x.time).toDateString() === new Date().toDateString())) return
    const id = randomUUID(),
      time = Date.now()
    const dir = path.join(await this.directory('backups'), id)
    await fs.mkdir(dir)
    try {
      const tree = await copyTree(this.lib.root, path.join(dir, 'notes'))
      const data: Manifest = { id, time, automatic, prefs, ...tree }
      await replaceFile(path.join(dir, 'manifest.json'), JSON.stringify(data))
    } catch (e) {
      await this.removeIncompleteOrExpired(id).catch(() => {})
      throw e
    }
    for (const old of existing.slice(6)) await this.removeIncompleteOrExpired(old.id)
  }
  async restore(id: string, location: string) {
    const data = await this.metadata(id)
    const source = path.join(await this.directory('backups'), id, 'notes')
    const target = await fs.realpath(location)
    const relative = path.relative(await fs.realpath(this.home), target)
    if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))
      invalid()
    const root = await fs.mkdtemp(path.join(target, 'Inky - ' + t('恢复副本') + '-'))
    const notes = path.join(root, 'Notes')
    await copyTree(source, notes, data.files)
    const paths = (v: unknown) =>
      Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.split('/').every(safe)) : []
    const prefs = {
      stars: paths(data.prefs.stars),
      recent: paths(data.prefs.recent),
      closed: paths(data.prefs.closed),
    }
    return { root: notes, prefs }
  }
}
