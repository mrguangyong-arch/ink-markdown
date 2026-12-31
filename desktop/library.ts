import { t, type Message } from '../src/i18n'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { basename, ext, join, parent, type Entry, type Trash, type Doc, type Hit } from '../src/shared'
import { localLinks, pathKey, relink } from './relink'

const recycle = '.moye-trash'
const maxDocument = 16 * 1024 * 1024
const imageType = /\.(jpe?g|webp|png|gif|avif|bmp|ico)$/i
type ImageCopy = { path: string; digest: string }
type LinkEdit = {
  path: string
  previous: string
  next: string
  backup: string
  temp: string
  applied: boolean
}
const compareNames = new Intl.Collator('zh-CN', { numeric: true }).compare
const ignored = new Set(['node_modules', '$recycle.bin', 'system volume information'])
const fail = (message: Message): never => {
  throw new Error((message === conflict ? '[INKY_CONFLICT] ' : '') + t(message))
}
const version = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')
const invalid = (part: string) =>
  !part ||
  part.startsWith('.') ||
  /[ .]$|[\u0000-\u001f<>:"/\\|?*]/.test(part) ||
  /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part) ||
  ignored.has(part.toLowerCase())
const conflict = '磁盘文件已变化，未覆盖原文件。'
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'

function decode(raw: Buffer) {
  let content: string
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(raw)
  } catch {
    return fail('无法解码文件，请先将文档转换为 UTF-8。')
  }
  if (content.includes('\0')) fail('文档包含二进制数据，无法安全编辑。')
  return content
}
async function checkVersion(file: string, expected: string) {
  const current = await fs.readFile(file).catch((e) => (missing(e) ? null : Promise.reject(e)))
  if (!current || version(current) !== expected) fail(conflict)
}
async function moveExclusive(file: string, dest: string, expected: string) {
  await checkVersion(file, expected)
  // rename() can replace a destination created concurrently. Claim it exclusively.
  try {
    await fs.link(file, dest)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (!['EXDEV', 'ENOTSUP', 'EPERM', 'ENOSYS'].includes(code || '')) throw error
    await fs.copyFile(file, dest, fs.constants.COPYFILE_EXCL)
  }
  try {
    await checkVersion(dest, expected)
    await checkVersion(file, expected)
    await fs.unlink(file)
  } catch (error) {
    await checkVersion(dest, expected)
      .then(() => fs.unlink(dest))
      .catch(() => {})
    throw error
  }
}
async function stat(file: string) {
  try {
    return await fs.lstat(file)
  } catch (e) {
    if (!missing(e)) throw e
  }
}
function newName(value: string, folder: boolean) {
  const name = value.trim()
  if (invalid(name) || name.length > 180) fail('请使用有效名称，避免特殊字符、点开头或系统保留名。')
  return folder || ext.test(name) ? name : name + '.md'
}
export async function replaceFile(file: string, data: string | Buffer, check?: () => Promise<void>) {
  const temp = path.join(path.dirname(file), '.moye-' + randomUUID() + '.tmp')
  try {
    await fs.writeFile(temp, data, { flag: 'wx', flush: true })
    await check?.()
    await fs.rename(temp, file)
  } finally {
    await fs.unlink(temp).catch(() => {})
  }
}
export class Library {
  constructor(public readonly root: string) {}
  // Validate each component. A directory junction must never expand the scope of the library.
  private async resolve(rel: string, internal = false) {
    const parts = rel ? rel.split('/') : []
    let file = this.root
    for (const [index, part] of parts.entries()) {
      if (invalid(part) && !(internal && !index && part === recycle))
        fail('路径不在当前文档库内或名称无效。')
      file = path.join(file, part)
      const info = await stat(file)
      if (info?.isSymbolicLink()) fail('不能访问符号链接。')
    }
    return file
  }
  private async document(rel: string) {
    if (!ext.test(rel)) fail('请选择 .md 或 .markdown 文档。')
    return this.resolve(rel)
  }
  async image(rel: string) {
    if (!imageType.test(rel)) fail('不支持的图片类型。')
    return fs.readFile(await this.resolve(rel))
  }
  async addImage(doc: string, data: Uint8Array | string) {
    const dest = path.dirname(await this.document(doc))
    let suffix = '.png'
    if (typeof data === 'string') {
      if (!imageType.test(data)) return fail('请选择本地图片。')
      suffix = path.extname(data)
      const local = path.relative(this.root, data).split(path.sep).join('/')
      if (!path.isAbsolute(local) && !local.startsWith('../') && !local.split('/').some(invalid)) {
        await this.resolve(local)
        return path.relative(dest, data).split(path.sep).join('/')
      }
      if ((await fs.stat(data)).size > 25 * 1024 * 1024) return fail('图片超过 25 MB。')
      data = await fs.readFile(data)
    } else if (
      !(data instanceof Uint8Array) ||
      data[0] !== 0x89 ||
      data[1] !== 0x50 ||
      data[2] !== 0x4e ||
      data[3] !== 0x47
    ) {
      return fail('剪贴板图片格式无效。')
    }
    if (data.length > 25 * 1024 * 1024) return fail('图片超过 25 MB。')
    const name = 'image-' + randomUUID().slice(0, 12) + suffix
    await fs.writeFile(path.join(dest, name), data, { flag: 'wx' })
    return name
  }
  async list(cancelled = () => false) {
    const out: Entry[] = []
    const scan = async (dir: string) => {
      const items = await fs.readdir(await this.resolve(dir), { withFileTypes: true })
      items.sort(
        (a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || compareNames(a.name, b.name),
      )
      for (const item of items) {
        if (cancelled()) return
        if (invalid(item.name) || item.isSymbolicLink()) continue
        const rel = join(dir, item.name)
        if (item.isDirectory()) {
          out.push({ path: rel, folder: true })
          await scan(rel).catch(() => {})
        } else if (item.isFile() && ext.test(item.name)) out.push({ path: rel, folder: false })
      }
    }
    await scan('')
    return out
  }
  async read(rel: string): Promise<Doc> {
    const file = await this.document(rel)
    const info = await fs.stat(file)
    if (info.size > maxDocument) fail('文档超过 16 MB，请先拆分文件。')
    const raw = await fs.readFile(file)
    const content = decode(raw)
    return {
      path: rel,
      text: content.replace(/\r\n/g, '\n'),
      version: version(raw),
      modified: info.mtimeMs,
      crlf: (content.match(/\r\n/g)?.length || 0) > (content.match(/(?<!\r)\n/g)?.length || 0),
      bom: raw[0] === 239 && raw[1] === 187 && raw[2] === 191,
    }
  }
  async write(doc: Doc): Promise<Doc> {
    const file = await this.document(doc.path)
    const raw = Buffer.from(
      (doc.bom ? '\uFEFF' : '') + (doc.crlf ? doc.text.replace(/\r?\n/g, '\r\n') : doc.text),
    )
    if (raw.length > maxDocument) fail('文档超过 16 MB，无法保存。')
    await replaceFile(file, raw, () => checkVersion(file, doc.version))
    this.changed(doc.path)
    return { ...doc, version: version(raw), modified: (await fs.stat(file)).mtimeMs }
  }
  async create(dir: string, name: string, folder = false, text = '') {
    const rel = join(dir, newName(name, folder))
    const file = await this.resolve(rel)
    if (await stat(file)) fail('这个名称已被使用，请换一个。')
    if (folder) await fs.mkdir(file)
    else await fs.writeFile(file, text, { flag: 'wx' })
    this.changed(rel)
    return rel
  }
  private async entry(rel: string) {
    if (!rel) return fail('不能修改文档库根目录。')
    const file = await this.resolve(rel)
    const info = await fs.lstat(file)
    const folder = info.isDirectory()
    if (!folder && !(info.isFile() && ext.test(rel))) fail('只能操作 Markdown 文档。')
    return { file, folder }
  }
  async rename(rel: string, name: string) {
    const { folder } = await this.entry(rel)
    return this.relocate(rel, join(parent(rel), newName(name, folder)), folder)
  }
  async move(rel: string, dir: string, copyImages = false) {
    if ((await this.entry(rel)).folder) fail('只能操作 Markdown 文档。')
    if (typeof dir !== 'string' || (dir && !(await this.entry(dir)).folder))
      fail('路径不在当前文档库内或名称无效。')
    return this.relocate(rel, join(dir, basename(rel)), false, copyImages === true)
  }
  private async copyImages(links: ReturnType<typeof localLinks>, dir: string, copies: ImageCopy[]) {
    const mapped = new Map<string, string>()
    const names = new Set((await fs.readdir(await this.resolve(dir))).map(pathKey))
    for (const { absolute } of links) {
      if (
        !imageType.test(absolute) ||
        mapped.has(pathKey(absolute)) ||
        pathKey(parent(absolute)) === pathKey(dir)
      )
        continue
      const source = await this.resolve(absolute)
      const info = await stat(source)
      if (!info?.isFile()) continue
      if (info.size > 25 * 1024 * 1024) fail('图片超过 25 MB。')
      const { name, ext } = path.posix.parse(absolute)
      let filename = name + ext
      for (let i = 2; names.has(pathKey(filename)); i++) filename = name + '-' + i + ext
      const rel = join(dir, filename)
      const digest = version(await fs.readFile(source))
      const destination = await this.resolve(rel)
      await fs.copyFile(source, destination, fs.constants.COPYFILE_EXCL)
      copies.push({ path: rel, digest })
      await checkVersion(destination, digest)
      names.add(pathKey(filename))
      mapped.set(pathKey(absolute), rel)
    }
    return mapped
  }
  private async stageLinks(
    rel: string,
    target: string,
    folder: boolean,
    updates: LinkEdit[],
    copies?: ImageCopy[],
  ) {
    let expected = ''
    // Stage only affected files on disk. Preserve each original until the final move succeeds.
    for (const item of await this.list()) {
      if (item.folder) continue
      const moving = pathKey(item.path) === pathKey(rel)
      const file = await this.document(item.path)
      if ((await fs.stat(file)).size > maxDocument) {
        if (moving) fail('文档超过 16 MB，请先拆分文件。')
        continue
      }
      const raw = await fs.readFile(file)
      let text: string
      try {
        text = decode(raw)
      } catch (error) {
        if (moving) throw error
        continue
      }
      const links = localLinks(text, item.path)
      const images = moving && copies ? await this.copyImages(links, parent(target), copies) : undefined
      const rewritten = relink(text, links, item.path, rel, target, folder, images)
      if (moving) expected = version(raw)
      if (rewritten === text) continue
      const output = Buffer.from(
        (raw[0] === 239 && raw[1] === 187 && raw[2] === 191 ? '\ufeff' : '') + rewritten,
      )
      if (output.length > maxDocument) fail('文档超过 16 MB，无法保存。')
      const temp = path.join(path.dirname(file), '.moye-' + randomUUID() + '.tmp')
      const edit = {
        path: item.path,
        previous: version(raw),
        next: version(output),
        backup: temp + '.bak',
        temp,
        applied: false,
      }
      if (moving) expected = edit.next
      updates.push(edit)
      await fs.writeFile(edit.backup, raw, { flag: 'wx', flush: true })
      await fs.writeFile(temp, output, { flag: 'wx', flush: true })
    }
    if (!folder && !expected) fail(conflict)
    return expected
  }
  private async relocate(rel: string, target: string, folder: boolean, copyImages = false) {
    if (target === rel) return rel
    const dest = await this.resolve(target)
    if (await stat(dest)) fail('这个名称已被使用，请换一个。')
    const updates: LinkEdit[] = []
    const copies: ImageCopy[] = []
    try {
      const expected = await this.stageLinks(
        rel,
        target,
        folder,
        updates,
        copyImages ? copies : undefined,
      )
      for (const edit of updates) {
        const file = await this.document(edit.path)
        await checkVersion(file, edit.previous)
        await fs.rename(edit.temp, file)
        edit.applied = true
        this.changed(edit.path)
      }
      const file = await this.resolve(rel)
      if (await stat(await this.resolve(target))) fail('这个名称已被使用，请换一个。')
      if (folder) {
        await fs.rename(file, dest)
        for (const edit of updates) {
          if (pathKey(edit.path).startsWith(pathKey(rel) + '/'))
            edit.backup = path.join(dest, path.relative(file, edit.backup))
        }
      } else await moveExclusive(file, dest, expected)
      this.changed(rel)
      this.evict(target)
      return target
    } catch (error) {
      const retained: string[] = []
      for (const edit of updates.reverse()) {
        if (!edit.applied) continue
        try {
          const file = await this.document(edit.path)
          await checkVersion(file, edit.next)
          await fs.rename(edit.backup, file)
          this.changed(edit.path)
        } catch {
          // A concurrent editor owns this newer version. Keep our original for recovery.
          retained.push(path.relative(this.root, edit.backup))
          edit.backup = ''
        }
      }
      for (const copy of copies) {
        try {
          const file = await this.resolve(copy.path)
          await checkVersion(file, copy.digest)
          await fs.unlink(file)
        } catch {
          // Do not delete a copied image that has since been edited externally.
        }
      }
      if (retained.length)
        throw new Error(t('部分链接未能自动还原，原文件备份保留在 {file}。', retained.join(', ')), {
          cause: error,
        })
      throw error
    } finally {
      for (const edit of updates) {
        if (!edit.applied) await fs.unlink(edit.temp).catch(() => {})
        if (edit.backup) await fs.unlink(edit.backup).catch(() => {})
      }
    }
  }
  async remove(rel: string) {
    const { file, folder } = await this.entry(rel)
    if (folder && (await fs.readdir(file)).length) fail('只能删除空文件夹，请先移出其中的文件。')
    const id = randomUUID()
    const store = await this.resolve(join(recycle, id), true)
    await fs.mkdir(store, { recursive: true })
    const record: Trash = { id, path: rel, folder, time: Date.now() }
    await fs.writeFile(path.join(store, 'record.json'), JSON.stringify(record), { flag: 'wx' })
    await fs.rename(file, path.join(store, 'content'))
    this.changed(rel)
  }
  private async record(id: string): Promise<Trash> {
    if (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id))
      fail('回收站记录无效。')
    const root = join(recycle, id)
    const item = JSON.parse(
      await fs.readFile(await this.resolve(join(root, 'record.json'), true), 'utf8'),
    )
    const info = await fs.lstat(await this.resolve(join(root, 'content'), true))
    if (
      !item.path ||
      typeof item.path !== 'string' ||
      !Number.isSafeInteger(item.time) ||
      item.time < 0 ||
      item.id !== id ||
      item.folder !== info.isDirectory() ||
      (!item.folder && (!info.isFile() || !ext.test(item.path)))
    )
      fail('回收站记录损坏。')
    await this.resolve(item.path)
    return {
      id,
      path: item.path,
      time: Number(item.time),
      folder: item.folder,
      size: item.folder ? 0 : info.size,
    }
  }
  async deleted() {
    const dir = await this.resolve(recycle, true)
    if (!(await stat(dir))) return []
    const items: Trash[] = []
    for (const id of await fs.readdir(dir)) {
      try {
        items.push(await this.record(id))
      } catch {
        /* Skip incomplete records. */
      }
    }
    return items.sort((a, b) => b.time - a.time)
  }
  async purge(ids: string[]) {
    if (!Array.isArray(ids)) fail('回收站记录无效。')
    const selected: Trash[] = []
    for (const id of new Set(ids)) {
      const item = await this.record(id)
      const dir = await this.resolve(join(recycle, id), true)
      if (
        (await fs.readdir(dir)).length !== 2 ||
        (item.folder && (await fs.readdir(path.join(dir, 'content'))).length)
      )
        fail('回收站记录损坏。')
      selected.push(item)
    }
    for (const { id, folder } of selected) {
      const dir = await this.resolve(join(recycle, id), true)
      const content = await this.resolve(join(join(recycle, id), 'content'), true)
      // Never recursively remove an untrusted directory, even for an empty-folder record.
      if (folder) await fs.rmdir(content)
      else await fs.unlink(content)
      await fs.unlink(path.join(dir, 'record.json'))
      await fs.rmdir(dir)
    }
  }
  async restore(id: string) {
    const item = await this.record(id)
    const target = await this.resolve(item.path)
    if (await stat(target)) fail('原位置已有同名文件，请先为它改名。')
    const store = await this.resolve(join(recycle, id), true)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.rename(path.join(store, 'content'), target)
    this.changed(item.path)
    await fs.unlink(path.join(store, 'record.json')).catch(() => {})
    await fs.rmdir(store).catch(() => {})
    return item.path
  }
  async location(rel: string) {
    return rel ? (await this.entry(rel)).file : this.root
  }
  private searchId = 0
  private searchBytes = 0
  private index = new Map<string, { stamp: string; text: string; folded: string; bytes: number }>()
  private evict(rel: string) {
    const cached = this.index.get(rel)
    if (!cached) return
    this.searchBytes -= cached.bytes
    this.index.delete(rel)
  }
  private changed(rel: string) {
    ++this.searchId
    this.evict(rel)
  }
  invalidateSearch(filename?: string | null) {
    if (filename) this.changed(filename.replaceAll('\\', '/'))
    else {
      ++this.searchId
      this.searchBytes = 0
      this.index.clear()
    }
  }
  private async metadata(rel: string, parents: Map<string, Promise<string>>) {
    const dir = parent(rel)
    let directory = parents.get(dir)
    if (!directory) {
      directory = this.resolve(dir)
      parents.set(dir, directory)
    }
    const file = path.join(await directory, basename(rel))
    const info = await fs.lstat(file, { bigint: true })
    if (!info.isFile() || info.size > maxDocument) return null
    const stamp = [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
    return { file, stamp, size: Number(info.size) }
  }
  private async searchText(rel: string, file: string, stamp: string, cancelled: () => boolean) {
    const cached = this.index.get(rel)
    if (cached?.stamp === stamp) return cached
    this.evict(rel)
    const raw = await fs.readFile(file)
    if (cancelled() || raw.length > maxDocument) return null
    const text = decode(raw).replace(/\r\n/g, '\n')
    const folded = text.toLowerCase()
    const bytes = (text.length + folded.length + rel.length) * 2 + 256
    const entry = { stamp, text, folded, bytes }
    // Retain a stable subset instead of evicting the entire cache on every oversized scan.
    if (bytes <= 4 * 1024 * 1024 && this.searchBytes + bytes <= 32 * 1024 * 1024) {
      this.index.set(rel, entry)
      this.searchBytes += bytes
    }
    return entry
  }
  async search(term: string, limit = 100) {
    const id = ++this.searchId,
      q = term.trim().toLowerCase()
    if (!q) return []
    const maxHits = Number.isFinite(limit) ? Math.max(1, Math.min(10001, Math.floor(limit))) : 100
    const cancelled = () => id !== this.searchId
    const files = (await this.list(cancelled)).filter((x) => !x.folder)
    if (cancelled()) return []
    const live = new Set(files.map((f) => f.path))
    for (const rel of this.index.keys()) if (!live.has(rel)) this.evict(rel)
    const hits: Hit[] = []
    files.sort(
      (a, b) => Number(b.path.toLowerCase().includes(q)) - Number(a.path.toLowerCase().includes(q)),
    )
    for (let i = 0; i < files.length && hits.length < maxHits; i += 12) {
      if (cancelled()) return []
      const parents = new Map<string, Promise<string>>()
      const batch = await Promise.all(
        files.slice(i, i + 12).map(async ({ path: rel }) => ({
          rel,
          info: await this.metadata(rel, parents).catch(() => null),
        })),
      )
      const check = async ({ rel, info }: (typeof batch)[number]) => {
        if (cancelled()) return
        const body =
          info && (await this.searchText(rel, info.file, info.stamp, cancelled).catch(() => null))
        const index = body?.folded.indexOf(q) ?? -1
        if (index < 0 && !rel.toLowerCase().includes(q)) return
        const text = body?.text || ''
        const snippet = text
          .slice(Math.max(0, index - 34), Math.max(0, index) + 80)
          .replace(/[#*\n]+/g, ' ')
          .trim()
        let line = 1
        for (let p = 0; p < index; p++) if (text.charCodeAt(p) === 10) line++
        // A V8 substring can retain its whole parent document outside the cache budget.
        return { path: rel, snippet: Buffer.from(snippet).toString(), line }
      }
      // Avoid holding several 16 MB documents and their case-folded copies simultaneously.
      if (batch.some(({ info }) => info && info.size > 1024 * 1024)) {
        for (const item of batch) {
          const hit = await check(item)
          if (hit) hits.push(hit)
        }
      } else {
        for (const hit of await Promise.all(batch.map(check))) if (hit) hits.push(hit)
      }
    }
    return cancelled() ? [] : hits.slice(0, maxHits)
  }
}
