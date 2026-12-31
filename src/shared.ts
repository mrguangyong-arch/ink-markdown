import type { UpdateRequest, UpdateStatus } from './update-types'
import type { Language } from './i18n'
export type Entry = { path: string; folder: boolean }
export type Trash = Entry & { id: string; time: number; size?: number }
export type Doc = {
  path: string
  text: string
  version: string
  modified: number
  bom: boolean
  crlf: boolean
}
export type SnapshotKind = 'history' | 'draft'
export type Snapshot = { id: string; time: number; path: string }
export type Backup = { id: string; time: number; bytes: number; count: number; automatic: boolean }
export type Protection = {
  drafts: Snapshot[]
  history: Snapshot[]
  backups: Backup[]
  auto: boolean
  error?: string
  unreadableDrafts?: boolean
}
export type Hit = { path: string; snippet: string; line: number }
export type Prefs = {
  language: Language
  layout: number
  theme: 'light' | 'dark' | 'system'
  size: number
  serif: boolean
  side: boolean
  recent: string[]
  stars: string[]
  closed: string[]
}
export type LibraryInfo = {
  root: string
  entries: Entry[]
  prefs: Prefs
  target?: string
  warning?: string
  drafts?: boolean
}
export type MenuAction = 'minimize' | 'maximize' | 'close' | 'approved' | 'cancel'
export const ext = /\.(markdown|md)$/i
export const basename = (path: string) => path.split('/').at(-1) || ''
export const parent = (path: string) => path.split('/').slice(0, -1).join('/')
export const join = (dir: string, name: string) => (dir ? dir + '/' + name : name)
export const label = (path: string) => basename(path).replace(ext, '')
export const defaults: Prefs = {
  language: 'zh-CN',
  layout: 2,
  theme: 'light',
  size: 16,
  serif: false,
  side: true,
  recent: [],
  stars: [],
  closed: [],
}
export interface Commands {
  stage(root: string, doc: Doc, dirty: boolean): Promise<void>
  protection(file: string): Promise<Protection>
  preview(kind: SnapshotKind, id: string): Promise<string>
  recover(kind: SnapshotKind, id: string): Promise<string>
  discard(id: string): Promise<void>
  autoBackup(value: boolean): Promise<void>
  backup(): Promise<void>
  restoreBackup(id: string): Promise<LibraryInfo | null>
  revealBackups(): Promise<void>
  diagnostics(): Promise<string>
  feedback(text: string): Promise<boolean>
  openPending(): Promise<LibraryInfo | null>
  init(): Promise<LibraryInfo>
  updates(request: UpdateRequest): Promise<UpdateStatus>
  pick(kind: 'folder' | 'file' | 'home'): Promise<LibraryInfo | null>
  entries(): Promise<Entry[]>
  open(path: string): Promise<Doc>
  save(root: string, doc: Doc): Promise<Doc>
  saveAs(doc: Doc): Promise<LibraryInfo | null>
  image(doc: string, paste?: Uint8Array): Promise<string | null>
  create(dir: string, name: string, folder: boolean, text?: string): Promise<string>
  rename(path: string, name: string): Promise<string>
  trash(path: string): Promise<void>
  restore(id: string): Promise<string>
  deleted(): Promise<Trash[]>
  search(term: string, limit?: number): Promise<Hit[]>
  prefs(value: Prefs): Promise<void>
  reveal(path: string): Promise<void>
  external(url: string): Promise<void>
  imageBytes(file: string): Promise<Uint8Array>
  html(file: string, html: string): Promise<boolean>
  move(path: string, dir: string, copyImages?: boolean): Promise<string>
  purge(ids: string[]): Promise<void>
  pdf(path: string): Promise<boolean>
  window(action: MenuAction): Promise<void>
}
export type Notice =
  'externalFile' | 'backupFailed' | 'update' | 'refresh' | 'closing' | 'maximized' | 'normal'
export type Bridge = Commands & { listen(cb: (event: Notice) => void): () => void }
declare global {
  interface Window {
    moye: Bridge
  }
}
