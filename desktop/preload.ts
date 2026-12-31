import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Bridge, Commands, Notice } from '../src/shared'

function command<K extends keyof Commands>(name: K) {
  return (...args: Parameters<Commands[K]>) => ipcRenderer.invoke('moye:' + name, ...args)
}
const api: Bridge = {
  init: command('init'),
  openPending: command('openPending'),
  move: command('move'),
  purge: command('purge'),
  imageBytes: command('imageBytes'),
  html: command('html'),
  stage: command('stage'),
  protection: command('protection'),
  preview: command('preview'),
  recover: command('recover'),
  discard: command('discard'),
  autoBackup: command('autoBackup'),
  backup: command('backup'),
  restoreBackup: command('restoreBackup'),
  revealBackups: command('revealBackups'),
  diagnostics: command('diagnostics'),
  feedback: command('feedback'),
  updates: command('updates'),
  pick: command('pick'),
  entries: command('entries'),
  open: command('open'),
  save: command('save'),
  saveAs: command('saveAs'),
  image: command('image'),
  create: command('create'),
  rename: command('rename'),
  trash: command('trash'),
  deleted: command('deleted'),
  restore: command('restore'),
  reveal: command('reveal'),
  prefs: command('prefs'),
  search: command('search'),
  external: command('external'),
  pdf: command('pdf'),
  window: command('window'),
  listen(cb) {
    const listener = (_: Electron.IpcRendererEvent, event: Notice) => cb(event)
    ipcRenderer.on('notice', listener)
    return () => {
      ipcRenderer.off('notice', listener)
    }
  },
}
contextBridge.exposeInMainWorld('moye', api)
window.addEventListener(
  'dragover',
  (event) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }
  },
  true,
)
window.addEventListener(
  'drop',
  (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const files = event.dataTransfer.files
    if (event.isTrusted)
      ipcRenderer.send('externalDrop', files.length === 1 ? webUtils.getPathForFile(files[0]) : '')
  },
  true,
)
