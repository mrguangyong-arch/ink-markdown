import { Vault } from './vault'
import { Updater, DEFAULT_UPDATE_SOURCE } from './updates'
import { publicKey } from './update-key.json'
import { t, setLanguage, language, type Language } from '../src/i18n'
import { app, BrowserWindow, protocol, dialog, shell, ipcMain, Menu, session } from 'electron'
import fs from 'node:fs/promises'
import { watch, type FSWatcher } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library, replaceFile } from './library'
import {
  defaults,
  ext,
  label,
  type Commands,
  type Prefs,
  type LibraryInfo,
  type Notice,
} from '../src/shared'

app.setName('Inky')
app.setAppUserModelId('Inky.Markdown.Reader')
const testProfile = process.env.INKY_PROFILE || process.env.MOYE_PROFILE
if (testProfile) app.setPath('userData', path.resolve(testProfile))
protocol.registerSchemesAsPrivileged([
  { scheme: 'moye', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
const profile = app.getPath('userData')
const settingsFile = path.join(profile, 'settings.json')
const homePath = (lang: Language) => path.join(profile, lang === 'en' ? 'Inky Notes' : 'Inky 笔记')
async function sampleLibrary() {
  const home = homePath(language)
  try {
    await fs.access(home)
  } catch {
    await fs.cp(path.join(__dirname, language === 'en' ? '../samples-en' : '../samples'), home, {
      recursive: true,
      force: false,
    })
  }
  return home
}
async function initialLanguage(): Promise<Language> {
  const forced = testProfile && process.env.INKY_TEST_LANGUAGE
  if (forced === 'en' || forced === 'zh-CN') return forced
  try {
    const lang = (
      await fs.readFile(path.join(path.dirname(process.execPath), 'Inky.language'), 'utf8')
    ).trim()
    if (lang === 'zh-CN' || lang === 'en') return lang
  } catch {}
  if (testProfile) return 'zh-CN'
  return app.getSystemLocale().toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}
const index = path.join(__dirname, '../dist/index.html')

type Settings = {
  automatic?: Record<string, boolean>
  root: string
  look: Partial<Prefs>
  stores: Record<string, Partial<Prefs>>
}
let settings: Settings = { root: '', look: {}, stores: {} }
let win: BrowserWindow, lib: Library, watcher: FSWatcher | undefined
let vault: Vault
let pendingFile: string | undefined
let initialized = false
let backups = Promise.resolve()
const autoDays = new Map<string, string>()
const backupErrors = new Set<string>()
const events: string[] = []
function record(event: string) {
  events.push(new Date().toISOString() + '  ' + event)
  if (events.length > 24) events.shift()
}
function movedPreferences(from: string, to: string) {
  const prior = settings.stores[lib.root] || {}
  const remap = (paths: string[] = []) =>
    paths.map((p) => (p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p))
  settings.stores[lib.root] = {
    recent: remap(prior.recent),
    stars: remap(prior.stars),
    closed: remap(prior.closed),
  }
}
function scheduleBackup() {
  const root = lib.root,
    day = new Date().toDateString(),
    store = vault,
    prefs = settings.stores[root] || {}
  if (settings.automatic?.[root] === false || autoDays.get(root) === day) return
  autoDays.set(root, day)
  backups = backups
    .then(() => store.backup(true, prefs))
    .then(() => {
      backupErrors.delete(root)
      record('backup.ok')
    })
    .catch(() => {
      backupErrors.add(root)
      autoDays.delete(root)
      record('backup.error')
      if (lib.root === root) notice('backupFailed')
    })
}
function receive(file?: string) {
  if (file !== undefined) pendingFile = file
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.focus()
  if (initialized && pendingFile !== undefined) notice('externalFile')
}
async function openPath(value: string) {
  if (!value) throw new Error(t('请选择一个 Markdown 文件或文件夹。'))
  const file = await fs.realpath(value)
  if ((await fs.stat(file)).isDirectory()) return select(file)
  if (!ext.test(file)) throw new Error(t('请选择一个 Markdown 文件或文件夹。'))
  const relative = path.relative(lib.root, file).split(path.sep).join('/')
  if (!relative.startsWith('../') && !path.isAbsolute(relative)) return select(lib.root, relative)
  return select(path.dirname(file), path.basename(file))
}
let closing = false,
  approved = false
let pending: Promise<void> = Promise.resolve()
function persist() {
  const data = JSON.stringify(settings, null, 2)
  pending = pending.catch(() => {}).then(() => replaceFile(settingsFile, data))
  return pending
}
function notice(event: Notice) {
  if (win && !win.isDestroyed()) win.webContents.send('notice', event)
}
let timer: ReturnType<typeof setTimeout>
function monitor() {
  watcher?.close()
  try {
    watcher = watch(lib.root, { recursive: true }, (_, filename) => {
      if (filename && path.basename(filename).startsWith('.moye-')) return
      lib.invalidateSearch(filename)
      clearTimeout(timer)
      timer = setTimeout(() => notice('refresh'), 360)
    })
    watcher.on('error', () => watcher?.close())
  } catch {
    /* Network shares may not support watching. */
  }
}
async function select(root: string, target?: string): Promise<LibraryInfo> {
  const real = await fs.realpath(root)
  const candidate = new Library(real)
  const entries = await candidate.list()
  if (target && !entries.some((e) => e.path === target && !e.folder))
    throw new Error(t('该文档不能在此目录中打开。'))
  const prefs = { ...defaults, ...settings.look, ...settings.stores[real] }
  // Apply the new default to the original 17 px preset once. Preserve custom sizes.
  if (!settings.look.layout && prefs.size === 17) prefs.size = defaults.size
  if (!settings.stores[real] && real === homePath('zh-CN')) {
    prefs.recent = ['旅行手记/山野漫游笔记.md']
    prefs.stars = ['学习笔记/Markdown 语法速查.md', '旅行手记/海边的夏日.md']
    prefs.closed = ['工作记录']
  }
  if (!settings.stores[real] && real === homePath('en')) {
    prefs.recent = ['Travel Journal/A Day in the Mountains.md']
    prefs.stars = ['Study Notes/Markdown Cheat Sheet.md', 'Travel Journal/Summer by the Sea.md']
    prefs.closed = ['Work']
  }
  const safeStore = new Vault(profile, candidate)
  const drafts = await safeStore.records('draft', '').catch(() => {
    record('draft.read.error')
    return []
  })
  const prior = settings.root
  settings.root = real
  try {
    await persist()
  } catch (e) {
    settings.root = prior
    throw e
  }
  lib = candidate
  vault = safeStore
  record('library.open')
  monitor()
  return { root: real, entries, prefs, target, drafts: drafts.length > 0 || vault.unreadableDrafts }
}
async function init() {
  await fs.mkdir(profile, { recursive: true })
  // Read legacy preferences once. Never move, rewrite or duplicate users' notes.
  try {
    settings = JSON.parse(await fs.readFile(settingsFile, 'utf8'))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      const legacy = testProfile
        ? process.env.INKY_TEST_LEGACY
        : path.join(app.getPath('appData'), '墨页')
      if (legacy)
        try {
          settings = JSON.parse(await fs.readFile(path.join(legacy, 'settings.json'), 'utf8'))
        } catch {}
    }
  }
  settings.look ??= {}
  settings.stores ??= {}
  setLanguage(settings.look.language || (await initialLanguage()))
  settings.look.language = language
  const arg = process.argv.slice(app.isPackaged ? 1 : 2).find((f) => !f.startsWith('-') && ext.test(f))
  try {
    if (arg) {
      const file = await fs.realpath(arg)
      return await select(path.dirname(file), path.basename(file))
    }
    return await select(settings.root || (await sampleLibrary()))
  } catch {
    return {
      ...(await select(await sampleLibrary())),
      warning: t('上次的文档库或指定文件无法访问，已打开示例文档库。'),
    }
  }
}
let writes: Promise<unknown> = Promise.resolve()
function serial<T>(operation: () => Promise<T>) {
  // A backup must see either side of a move, never a mixture of both.
  const active = lib
  const result = writes.then(async () => {
    await backups
    if (active !== lib) throw new Error(t('路径不在当前文档库内或名称无效。'))
    return operation()
  })
  // Only the caller owns the failure. Subsequent writes and install waits need a settled queue.
  writes = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}
let updater: Updater
const commands: Commands = {
  async updates(request) {
    if (request.op === 'install') {
      await writes
      await backups
      await pending
    }
    return updater.run(request)
  },
  async init() {
    const info = await init()
    initialized = true
    if (pendingFile !== undefined) setTimeout(() => notice('externalFile'), 100)
    return info
  },
  async openPending() {
    const value = pendingFile
    pendingFile = undefined
    return value === undefined ? null : openPath(value)
  },
  async pick(kind) {
    if (kind === 'home') return select(await sampleLibrary())
    const folder = kind === 'folder'
    const picked = await dialog.showOpenDialog(win, {
      title: folder ? t('选择文档库文件夹') : t('打开 Markdown 文档'),
      properties: [folder ? 'openDirectory' : 'openFile'],
      filters: folder ? [] : [{ name: t('Markdown 文档'), extensions: ['md', 'markdown'] }],
    })
    if (picked.canceled) return null
    return openPath(picked.filePaths[0])
  },
  entries: () => lib.list(),
  open: (file) => lib.read(file),
  async saveAs(doc) {
    const choice = await dialog.showSaveDialog(win, {
      title: t('另存为新的 Markdown 文件'),
      defaultPath: label(doc.path) + ' - ' + t('副本') + '.md',
      filters: [{ name: t('Markdown 文档'), extensions: ['md', 'markdown'] }],
    })
    if (choice.canceled || !choice.filePath) return null
    const file = choice.filePath
    if (!ext.test(file)) throw new Error(t('请选择 .md 或 .markdown 文件名。'))
    const dest = await fs.realpath(path.dirname(file))
    const name = path.basename(file)
    const content =
      (doc.bom ? '\ufeff' : '') + (doc.crlf ? doc.text.replace(/\r?\n/g, '\r\n') : doc.text)
    if (Buffer.byteLength(content) > 16 * 1024 * 1024) throw new Error(t('文档超过 16 MB，无法另存。'))
    const destination = new Library(dest)
    await serial(() => destination.create('', name, false, content))
    await vault.stage(doc, false).catch(() => record('draft.cleanup.error'))
    const relative = path.relative(lib.root, path.join(dest, name)).split(path.sep).join('/')
    if (!relative.startsWith('../') && !path.isAbsolute(relative)) {
      try {
        return await select(lib.root, relative)
      } catch {
        /* A hidden subdirectory can be opened as a separate library. */
      }
    }
    return select(dest, name)
  },
  async image(doc, paste) {
    const library = lib
    if (paste) return serial(() => library.addImage(doc, paste))
    const choice = await dialog.showOpenDialog(win, {
      title: t('插入本地图片'),
      properties: ['openFile'],
      filters: [
        { name: t('图片'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'ico'] },
      ],
    })
    if (choice.canceled) return null
    const source = await fs.realpath(choice.filePaths[0])
    return serial(() => library.addImage(doc, source))
  },
  async stage(root, doc, dirty) {
    if (root !== lib.root) throw new Error(t('路径不在当前文档库内或名称无效。'))
    await vault.stage(doc, dirty)
  },
  save: (root, doc) =>
    serial(async () => {
      if (root !== lib.root) throw new Error(t('路径不在当前文档库内或名称无效。'))
      const result = await vault.save(doc)
      scheduleBackup()
      return result
    }),
  create: (dir, name, folder, text) =>
    serial(async () => {
      const target = await lib.create(dir, name, folder, text)
      if (text) scheduleBackup()
      return target
    }),
  rename: (file, name) =>
    serial(async () => {
      const target = await lib.rename(file, name)
      movedPreferences(file, target)
      await vault.relocate(file, target).catch(() => record('history.rename.error'))
      scheduleBackup()
      return target
    }),
  move: (file, dir, copyImages) =>
    serial(async () => {
      const target = await lib.move(file, dir, copyImages)
      movedPreferences(file, target)
      await vault.relocate(file, target).catch(() => record('history.move.error'))
      scheduleBackup()
      return target
    }),
  purge: (ids) => serial(() => lib.purge(ids)),
  async protection(file) {
    const store = vault,
      root = lib.root
    await writes
    await backups
    return {
      history: await store.records('history', file),
      drafts: await store.records('draft', ''),
      unreadableDrafts: store.unreadableDrafts,
      backups: await store.backups(),
      auto: settings.automatic?.[root] !== false,
      error: backupErrors.has(root)
        ? t('上次的自动备份未完成。请检查可用空间、权限和文档库大小。')
        : undefined,
    }
  },
  preview: async (kind, id) => (await vault.preview(kind, id)).text,
  discard: (id) => serial(() => vault.discard(id)),
  recover: (kind, id) => serial(() => vault.copy(kind, id)),
  async autoBackup(value) {
    settings.automatic ??= {}
    settings.automatic[lib.root] = !!value
    await persist()
  },
  backup: () =>
    serial(async () => {
      await backups
      await vault.backup(false, settings.stores[lib.root] || {})
      backupErrors.delete(lib.root)
    }),
  async revealBackups() {
    await shell.openPath(await vault.directory('backups'))
  },
  async restoreBackup(id) {
    const picked = await dialog.showOpenDialog(win, {
      title: t('选择恢复位置'),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (picked.canceled) return null
    return serial(async () => {
      await backups
      const result = await vault.restore(id, picked.filePaths[0])
      const real = await fs.realpath(result.root)
      settings.stores[real] = result.prefs
      return select(real)
    })
  },
  async diagnostics() {
    return [
      'Inky ' + app.getVersion() + ' / ' + (updater.status.portable ? 'Portable' : 'Installed'),
      process.platform + ' ' + process.arch + ' / Electron ' + process.versions.electron,
      'Language ' +
        language +
        ' / Update ' +
        updater.status.phase +
        ' / Auto backup ' +
        (settings.automatic?.[lib.root] !== false),
      '',
      ...events,
    ].join('\n')
  },
  async feedback(text) {
    const picked = await dialog.showSaveDialog(win, {
      title: t('诊断与反馈'),
      defaultPath: 'Inky-feedback.txt',
      filters: [{ name: 'Text', extensions: ['txt'] }],
    })
    if (picked.canceled || !picked.filePath) return false
    if (!/\.txt$/i.test(picked.filePath)) throw new Error(t('请选择 .txt 文件名。'))
    await replaceFile(picked.filePath, text)
    return true
  },
  imageBytes: async (file) => new Uint8Array(await lib.image(file)),
  async html(file, html) {
    const picked = await dialog.showSaveDialog(win, {
      title: t('导出 HTML'),
      defaultPath: label(file) + '.html',
      filters: [{ name: 'HTML', extensions: ['html'] }],
    })
    if (picked.canceled || !picked.filePath) return false
    if (!/\.html$/i.test(picked.filePath)) throw new Error(t('请选择 .html 文件名。'))
    await replaceFile(picked.filePath, html)
    return true
  },
  trash: (file) => serial(() => lib.remove(file)),
  restore: (id) => serial(() => lib.restore(id)),
  deleted: () => lib.deleted(),
  search: (q, limit) => lib.search(q, limit),
  async prefs(value) {
    const { recent, stars, closed, theme, side, serif, size } = value
    setLanguage(value.language)
    settings.look = { layout: defaults.layout, theme, side, serif, size, language }
    settings.stores[lib.root] = { recent, stars, closed }
    await persist()
  },
  async reveal(file) {
    const location = await lib.location(file)
    if (file) shell.showItemInFolder(location)
    else await shell.openPath(location)
  },
  async external(value) {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error(t('仅支持打开网页链接。'))
    await shell.openExternal(url.href)
  },
  async pdf(file) {
    const picked = await dialog.showSaveDialog(win, {
      title: t('导出 PDF'),
      defaultPath: label(file) + '.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    if (picked.canceled || !picked.filePath) return false
    if (!/\.pdf$/i.test(picked.filePath)) throw new Error(t('请选择 .pdf 文件名。'))
    const data = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.65, right: 0.6, bottom: 0.7, left: 0.6 },
    })
    await fs.writeFile(picked.filePath, data)
    return true
  },
  async window(action) {
    if (action === 'minimize') win.minimize()
    if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize()
    if (action === 'close') win.close()
    if (action === 'cancel') closing = false
    if (action === 'approved' && closing) {
      await writes
      await backups
      await pending.catch(() => {})
      approved = true
      win.close()
    }
  },
}
async function start() {
  const portable = await fs.access(path.join(path.dirname(process.execPath), 'Uninstall.exe')).then(
    () => false,
    () => true,
  )
  updater = new Updater({
    profile,
    version: app.getVersion(),
    key: publicKey,
    portable,
    localTest: !!testProfile,
    defaultSource: testProfile ? '' : DEFAULT_UPDATE_SOURCE,
    defaultAuto: !testProfile,
    launch: (file) => shell.openPath(file),
  })
  await updater.load()
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_web, _perm, done) => done(false))
  protocol.handle('moye', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.host !== 'image') return new Response(null, { status: 403 })
      const file = decodeURIComponent(url.pathname.slice(1))
      const ext = path.extname(file).slice(1).toLowerCase()
      const bytes = await lib.image(file)
      return new Response(new Uint8Array(bytes), {
        headers: {
          'Content-Type': 'image/' + (ext === 'jpg' ? 'jpeg' : ext),
          'Cache-Control': 'no-store',
        },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  for (const [name, callback] of Object.entries(commands)) {
    ipcMain.handle('moye:' + name, async (event, ...args) => {
      if (
        event.sender !== win.webContents ||
        !event.senderFrame ||
        fileURLToPath(event.senderFrame.url) !== index
      )
        throw new Error(t('来源不受信任。'))
      try {
        const result = await (callback as (...args: unknown[]) => unknown)(...args)
        if (
          [
            'save',
            'backup',
            'restoreBackup',
            'recover',
            'updates',
            'move',
            'purge',
            'html',
            'pdf',
          ].includes(name)
        )
          record(name + '.ok')
        return result
      } catch (err) {
        record(name + '.error')
        throw err
      }
    })
  }
  win = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 840,
    minHeight: 570,
    frame: false,
    show: false,
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, 'icon.png'),
    title: 'Inky',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })
  ipcMain.on('externalDrop', (event, value) => {
    if (
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame &&
      typeof value === 'string'
    )
      receive(value)
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('maximize', () => notice('maximized'))
  win.on('unmaximize', () => notice('normal'))
  win.on('close', (e) => {
    if (!initialized || approved || win.webContents.isCrashed()) return
    e.preventDefault()
    if (!closing) {
      closing = true
      notice('closing')
    }
  })
  win.on('closed', () => watcher?.close())
  win.once('ready-to-show', () => {
    win.show()
    if (updater.status.auto)
      setTimeout(
        () =>
          void updater.automatic().then((available) => {
            if (available) notice('update')
          }),
        1600,
      )
  })
  void win.loadFile(index)
}
if (app.isPackaged && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_event, args, workingDirectory) => {
    const file = args.slice(1).find((f) => !f.startsWith('-') && ext.test(f))
    receive(file ? path.resolve(workingDirectory, file) : undefined)
  })
  app.whenReady().then(start)
}
app.on('window-all-closed', () => app.quit())
