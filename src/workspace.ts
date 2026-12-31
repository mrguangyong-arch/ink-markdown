import { waitForRendering } from './diagrams'
import { t, setLanguage, type Message } from './i18n'
import {
  defaults,
  basename,
  parent,
  label,
  type Doc,
  type Entry,
  type Prefs,
  type LibraryInfo,
  type Notice,
  type SnapshotKind,
} from './shared'

export type Mode = 'read' | 'edit' | 'source'
export type Modal =
  | { kind: 'new' | 'folder' | 'copy'; dir: string }
  | { kind: 'rename' | 'delete'; entry: Entry }
  | { kind: 'updates' | 'diagnostics' }
  | { kind: 'safety'; tab: SnapshotKind | 'backups' }
  | { kind: 'move'; file: string; dir?: string }
  | { kind: 'search' | 'stars' | 'recent' | 'trash' | 'settings' | 'conflict' | 'keys' | 'failed' }
export type Menu = 'file' | 'edit' | 'paragraph' | 'format' | 'view' | 'style' | 'help'
export type Pop = {
  kind: 'library' | 'item' | 'stats' | Menu
  x: number
  y: number
  entry?: Entry
}
const api = window.moye
export const message = (e: unknown) =>
  String((e as Error).message || e).replace(/^Error invoking remote method .*?: Error: /, '')
const unique = (values: string[]) => Array.from(new Set(values))
const toggle = (items: string[], path: string) =>
  items.includes(path) ? items.filter((p) => p !== path) : [path, ...items]

class Workspace {
  root = ''
  entries: Entry[] = []
  prefs: Prefs = defaults
  doc: Doc | null = null
  mode: Mode = 'read'
  modal: Modal | null = null
  pop: Pop | null = null
  toast = ''
  status: Message = '已保存'
  saveError = ''
  busy = false
  initialized = false
  hasUpdate = false
  installing = false
  maximized = false
  focus = false
  panel: 'files' | 'toc' = 'files'
  find = false
  currentLine = 1
  anchor = ''
  scrollVersion = 0
  editorKey = 0
  revision = 0
  private listeners = new Set<() => void>()
  private saved = ''
  private autoTimer = 0
  private draftTimer = 0
  private lastDraft = 0
  private waitingFile = false
  private async acceptFile() {
    if (this.busy || this.modal || !this.initialized || !this.waitingFile) return
    this.waitingFile = false
    await this.guard(async () => {
      const info = await api.openPending()
      if (info) await this.apply(info)
    })
  }
  private stage = () => {
    window.clearTimeout(this.draftTimer)
    this.draftTimer = 0
    if (!this.doc) return
    this.lastDraft = Date.now()
    void api
      .stage(this.root, this.doc, this.dirty || !!this.saving)
      .catch(() => this.say(t('无法保存恢复草稿，请及时保存文档。')))
  }
  private toastTimer = 0
  private saving: Promise<boolean> | null = null
  private backStack: string[] = []
  private nextStack: string[] = []
  private checking = 0
  get files() {
    return this.entries.filter((e) => !e.folder)
  }
  get current() {
    return this.doc?.path || ''
  }
  get dirty() {
    return !!this.doc && this.doc.text !== this.saved
  }
  get canBack() {
    return this.backStack.length > 0
  }
  get canNext() {
    return this.nextStack.length > 0
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  notify = () => {
    this.revision++
    this.listeners.forEach((fn) => fn())
    if (this.waitingFile && !this.modal && !this.busy && this.initialized)
      queueMicrotask(() => void this.acceptFile())
  }
  snapshot = () => this.revision
  say = (text: string) => {
    clearTimeout(this.toastTimer)
    this.toast = text
    this.toastTimer = window.setTimeout(() => {
      this.toast = ''
      this.notify()
    }, 3200)
    this.notify()
  }
  report = (e: unknown) => this.say(message(e))
  async init() {
    try {
      await this.apply(await api.init())
    } catch (e) {
      this.report(e)
    } finally {
      this.initialized = true
      this.notify()
    }
  }
  private async apply(info: LibraryInfo) {
    this.panel = 'files'
    this.root = info.root
    this.entries = info.entries
    this.prefs = info.prefs
    setLanguage(this.prefs.language)
    this.backStack = []
    this.nextStack = []
    this.load(null)
    const first =
      info.target ||
      this.prefs.recent.find((p) => this.files.some((f) => f.path === p)) ||
      this.files[0]?.path
    if (first) await this.read(first).catch(this.report)
    if (info.drafts) this.show({ kind: 'safety', tab: 'draft' })
    if (info.warning) this.say(info.warning)
  }
  private load(doc: Doc | null, mode: Mode = 'read', line = 1, anchor = '') {
    clearTimeout(this.draftTimer)
    this.lastDraft = this.draftTimer = 0
    this.doc = doc
    this.saved = doc?.text || ''
    this.mode = mode
    this.status = '已保存'
    this.find = false
    this.currentLine = line
    this.anchor = anchor
    this.editorKey++
    this.scrollVersion++
    this.notify()
  }
  update = (patch: Partial<Prefs>) => {
    this.prefs = { ...this.prefs, ...patch }
    if (patch.language) {
      setLanguage(patch.language)
      this.toast = ''
    }
    api.prefs(this.prefs).catch(this.report)
    this.notify()
  }
  recent(path: string) {
    this.update({
      recent: unique([path, ...this.prefs.recent]).slice(0, 40),
      closed: this.prefs.closed.filter((dir) => !path.startsWith(dir + '/')),
    })
  }
  favorite(path = this.current) {
    if (path) this.update({ stars: toggle(this.prefs.stars, path) })
  }
  folder(dir: string) {
    this.update({ closed: toggle(this.prefs.closed, dir) })
  }
  changeSize(n: number) {
    this.update({ size: Math.max(13, Math.min(26, n)) })
  }
  showPanel(panel: 'files' | 'toc') {
    this.panel = panel
    this.pop = null
    this.focus = false
    if (!this.prefs.side) this.update({ side: true })
    else this.notify()
  }
  show(modal: Modal | null) {
    if (this.installing && !modal) return
    if (modal?.kind === 'updates') this.hasUpdate = false
    this.toast = ''
    this.modal = modal
    this.pop = null
    this.notify()
  }
  popup(pop: Pop | null) {
    this.pop = pop
    this.notify()
  }
  setFind(show: boolean) {
    if (!this.doc) return
    this.find = show
    this.pop = null
    this.notify()
  }
  setFocus() {
    this.focus = !this.focus
    this.pop = null
    this.notify()
  }
  setMode(mode: Mode, line = this.currentLine) {
    if (!this.doc || this.busy) return
    this.mode = mode
    this.currentLine = line
    this.pop = null
    this.anchor = ''
    this.scrollVersion++
    this.notify()
  }
  change = (text: string) => {
    if (!this.doc) return
    this.doc = { ...this.doc, text }
    const remaining = 120 - (Date.now() - this.lastDraft)
    if (remaining <= 0) this.stage()
    else if (!this.draftTimer) this.draftTimer = window.setTimeout(this.stage, remaining)
    this.status = this.dirty ? '未保存' : '已保存'
    clearTimeout(this.autoTimer)
    this.autoTimer = window.setTimeout(() => void this.flush(), 820)
    this.notify()
  }
  private async saveChanges() {
    while (this.dirty && this.doc) {
      this.status = '保存中…'
      this.notify()
      const current = this.doc
      try {
        const result = await api.save(this.root, current)
        this.saved = result.text
        this.doc = { ...result, text: this.doc.text }
        this.status = '已保存'
      } catch (e) {
        this.status = '保存失败'
        if (message(e).includes('[INKY_CONFLICT]')) this.show({ kind: 'conflict' })
        else {
          this.saveError = message(e)
          this.show({ kind: 'failed' })
        }
        return false
      } finally {
        this.notify()
      }
    }
    return true
  }
  flush() {
    clearTimeout(this.autoTimer)
    if (this.draftTimer) this.stage()
    if (!this.saving)
      this.saving = this.saveChanges().finally(() => {
        this.saving = null
      })
    return this.saving
  }
  async guard(action: () => Promise<void>, discard = false) {
    if (this.busy) return
    this.busy = true
    this.pop = null
    this.notify()
    try {
      if (discard || (await this.flush())) await action()
    } catch (e) {
      this.report(e)
    } finally {
      this.busy = false
      this.notify()
    }
  }
  private async read(path: string, line = 1, anchor = '', mode: Mode = 'read') {
    const file = await api.open(path)
    this.load(file, mode, line, anchor)
    this.recent(path)
  }
  open(path: string, line = 1, anchor = '') {
    return this.guard(async () => {
      const old = this.current
      await this.read(path, line, anchor)
      this.modal = null
      if (old && old !== path) {
        this.backStack.push(old)
        this.nextStack = []
      }
    })
  }
  navigate(back: boolean) {
    const stack = back ? this.backStack : this.nextStack
    if (!stack.length) return
    return this.guard(async () => {
      const old = this.current,
        dest = stack.pop()!
      await this.read(dest)
      if (old) (back ? this.nextStack : this.backStack).push(old)
    })
  }
  pick(kind: 'file' | 'folder' | 'home') {
    return this.guard(async () => {
      const info = await api.pick(kind)
      if (info) {
        this.modal = null
        await this.apply(info)
      }
    })
  }
  private paths(from: string, to?: string) {
    const map = (paths: string[]) =>
      paths.flatMap((path) =>
        path === from || path.startsWith(from + '/')
          ? to
            ? [to + path.slice(from.length)]
            : []
          : [path],
      )
    this.backStack = map(this.backStack)
    this.nextStack = map(this.nextStack)
    this.update({
      recent: map(this.prefs.recent),
      stars: map(this.prefs.stars),
      closed: map(this.prefs.closed),
    })
    if (to && this.doc && (this.current === from || this.current.startsWith(from + '/')))
      this.doc = { ...this.doc, path: to + this.current.slice(from.length) }
  }
  async submit(value = '') {
    const m = this.modal
    if (!m || this.busy) return
    this.busy = true
    this.notify()
    try {
      if (m.kind !== 'copy' && !(await this.flush())) return
      if (m.kind === 'new' || m.kind === 'folder' || m.kind === 'copy') {
        const folder = m.kind === 'folder',
          copy = m.kind === 'copy'
        const path = await api.create(m.dir, value, folder, copy ? this.doc?.text || '' : '')
        this.entries = await api.entries()
        if (folder)
          this.update({ closed: this.prefs.closed.filter((dir) => !path.startsWith(dir + '/')) })
        else {
          const old = this.current
          if (copy && this.doc) await api.stage(this.root, this.doc, false).catch(this.report)
          await this.read(path, 1, '', 'edit')
          if (old) {
            this.backStack.push(old)
            this.nextStack = []
          }
        }
      } else if (m.kind === 'rename') {
        const dest = await api.rename(m.entry.path, value)
        await this.afterMove(m.entry.path, dest)
      } else if (m.kind === 'delete') {
        const removed = m.entry.path
        await api.trash(removed)
        this.paths(removed)
        if (removed === this.current) this.load(null)
        this.entries = await api.entries()
        const next =
          this.prefs.recent.find((p) => this.files.some((e) => e.path === p)) || this.files[0]?.path
        if (!this.doc && next) await this.read(next)
        this.say(t('已移入回收站'))
      }
      this.modal = null
    } finally {
      this.busy = false
      this.notify()
    }
  }
  private async afterMove(from: string, to: string) {
    this.paths(from, to)
    this.entries = await api.entries()
    if (this.doc) await this.read(this.current, this.currentLine, '', this.mode)
  }
  move(file: string, dir: string, images: boolean) {
    return this.guard(async () => {
      const dest = await api.move(file, dir, images)
      await this.afterMove(file, dest)
      this.modal = null
      this.say(t('已移动文档'))
    })
  }
  protection(tab: SnapshotKind | 'backups' = 'history') {
    return this.guard(async () => this.show({ kind: 'safety', tab }))
  }
  recover(kind: SnapshotKind, id: string) {
    return this.guard(async () => {
      const file = await api.recover(kind, id)
      this.entries = await api.entries()
      await this.read(file)
      this.modal = null
      this.say(t('已恢复') + ' ' + basename(file))
    })
  }
  restoreBackup(id: string) {
    return this.guard(async () => {
      const result = await api.restoreBackup(id)
      if (!result) return
      this.modal = null
      await this.apply(result)
      this.say(t('备份已恢复到新文档库'))
    })
  }
  restore(id: string) {
    return this.guard(async () => {
      const file = await api.restore(id)
      this.entries = await api.entries()
      this.modal = null
      if (this.files.some((e) => e.path === file)) await this.read(file)
      this.say(t('已恢复') + ' ' + basename(file))
    })
  }
  reload() {
    return this.guard(async () => {
      await this.read(this.current, this.currentLine, '', this.mode)
      if (this.doc) await api.stage(this.root, this.doc, false)
      this.modal = null
    }, true)
  }
  saveAs() {
    return this.guard(async () => {
      clearTimeout(this.autoTimer)
      if (this.saving) await this.saving
      if (!this.doc) return
      const result = await api.saveAs(this.doc).finally(() => {
        if (this.dirty && !this.modal) this.autoTimer = window.setTimeout(() => void this.flush(), 820)
      })
      if (!result) return
      clearTimeout(this.autoTimer)
      this.modal = null
      await this.apply(result)
      this.say(t('已另存并打开新文件'))
    }, true)
  }
  async refresh() {
    if (this.busy || !this.root) return
    const id = ++this.checking
    try {
      const entries = await api.entries()
      if (this.busy || id !== this.checking) return
      this.entries = entries
      this.notify()
      const prev = this.doc
      if (!prev || this.dirty || this.saving) return
      if (!entries.some((e) => e.path === prev.path)) {
        this.status = '原文件已移走'
        this.notify()
        return
      }
      const next = await api.open(prev.path)
      if (prev !== this.doc || this.busy || this.saving || this.dirty || id !== this.checking) return
      if (next.version !== prev.version) {
        this.load(next, this.mode, this.currentLine)
        this.say(t('已载入外部修改'))
      }
    } catch (e) {
      this.report(e)
    }
  }
  async exportPDF(html = false) {
    if (!this.doc) return
    this.setMode('read')
    this.setFind(false)
    await this.guard(async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      )
      await waitForRendering()
      if (html) return (await import('./export-html')).exportHTML()
      await document.fonts.ready
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})))
      if (await api.pdf(this.current)) this.say(t('PDF 已导出'))
    })
  }
  handle = async (event: Notice) => {
    if (event === 'backupFailed') return this.say(t('自动备份失败，请查看「历史版本与备份」。'))
    if (event === 'externalFile') {
      this.waitingFile = true
      return this.acceptFile()
    }
    if (event === 'update') {
      if (this.modal?.kind !== 'updates') {
        this.hasUpdate = true
        this.say(t('发现新版 Inky，可在「帮助」中查看。'))
      }
      return
    }
    if (event === 'refresh') return this.refresh()
    if (event === 'closing') {
      if (this.busy) return api.window('cancel')
      this.busy = true
      this.notify()
      try {
        if (await this.flush()) return await api.window('approved')
      } catch (e) {
        this.report(e)
      }
      this.busy = false
      this.notify()
      await api.window('cancel')
    } else {
      this.maximized = event === 'maximized'
      this.notify()
    }
  }
  newFile(dir = parent(this.current)) {
    this.show({ kind: 'new', dir })
  }
  rename(entry: Entry = { path: this.current, folder: false }) {
    if (entry.path) this.show({ kind: 'rename', entry })
  }
  copy() {
    this.show({ kind: 'copy', dir: parent(this.current) })
  }
  get title() {
    return label(this.current)
  }
}
export const ws = new Workspace()
