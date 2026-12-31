import { SafetyPanel, DiagnosticsPanel, MovePanel, bytes } from './SafetyPanel'
import { UpdatesPanel } from './UpdatesPanel'
import { t, language } from './i18n'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  RefreshCw,
  RotateCcw,
  History,
  ChevronRight,
  FileText,
  Folder,
  Keyboard,
  Search,
  Star,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { Icon, Preferences } from './Chrome'
import { message, ws } from './workspace'
import { defaults, basename, label, type Hit, type Trash } from './shared'
const api = window.moye
const names = {
  move: '移动文档',
  safety: '历史版本与备份',
  diagnostics: '诊断与反馈',
  updates: '软件更新',
  search: '搜索文档',
  stars: '我的收藏',
  recent: '最近打开',
  settings: '设置',
  keys: '键盘快捷键',
  trash: '回收站',
  new: '新建文档',
  folder: '新建文件夹',
  rename: '重命名',
  delete: '移入回收站',
  copy: '另存副本',
  conflict: '文件已在其他地方修改',
  failed: '文档尚未保存',
} as const
function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('input')?.select()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        ws.show(null)
      }}
      onClick={(e) => {
        if (e.target === dialog.current) ws.show(null)
      }}
    >
      <div className="modal">
        <div className="modal-head">
          <h3>{t(names[ws.modal!.kind])}</h3>
          <Icon icon={X} label={t('关闭对话框')} action={() => ws.show(null)} />
        </div>
        {children}
        {ws.toast && <small className="dialog-message">{ws.toast}</small>}
      </div>
    </dialog>
  )
}
function SearchDialog({ kind }: { kind: 'search' | 'stars' | 'recent' }) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(100)
  const [hits, setHits] = useState<Hit[]>([])
  const [index, setIndex] = useState(0)
  const [loading, setLoading] = useState(false)
  const results = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setIndex(0)
    if (!query.trim()) {
      void api.search('').catch(ws.report)
      setHits([])
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    const timer = setTimeout(() => {
      api
        .search(query, kind === 'search' ? limit + 1 : 10001)
        .then((v) => {
          if (alive) {
            setHits(v)
            setLoading(false)
          }
        })
        .catch((e) => {
          if (alive) {
            setLoading(false)
            ws.report(e)
          }
        })
    }, 160)
    return () => {
      alive = false
      clearTimeout(timer)
      void api.search('').catch(ws.report)
    }
  }, [query, limit, kind])
  const set = new Set(ws.files.map((e) => e.path))
  const paths =
    kind === 'stars'
      ? ws.prefs.stars
      : kind === 'recent'
        ? ws.prefs.recent
        : [...new Set([...ws.prefs.recent, ...set])]
  const list: Hit[] = query.trim()
    ? kind === 'search'
      ? hits.slice(0, limit)
      : hits.filter((e) => paths.includes(e.path))
    : paths.filter((p) => set.has(p)).map((path) => ({ path, line: 1, snippet: '' }))
  useEffect(() => {
    results.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])
  return (
    <Shell wide>
      <div className="search-input">
        <Search size={17} />
        <input
          aria-label={t('搜索关键词')}
          placeholder={t('输入文件名或正文内容…')}
          value={query}
          onChange={(e) => {
            setLimit(100)
            setQuery(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || loading || !list.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length)
            }
            if (e.key === 'Enter' && list[index]) ws.open(list[index].path, list[index].line)
          }}
        />
      </div>
      <div className="list-cap">
        {loading
          ? t('正在搜索…')
          : (query.trim() ? t('搜索结果') : kind === 'search' ? t('全部文档') : t(names[kind])) +
            ' · ' +
            list.length}
      </div>
      <div className="results" ref={results}>
        {!loading &&
          list.map((hit, i) => (
            <button
              key={hit.path}
              className={'result' + (i === index ? ' hover' : '')}
              onMouseMove={() => setIndex(i)}
              onClick={() => ws.open(hit.path, hit.line)}
            >
              <FileText size={18} />
              <span>
                <b>{label(hit.path)}</b>
                <small>{hit.path}</small>
                {!!hit.snippet && <small>{hit.snippet}</small>}
              </span>
              {ws.prefs.stars.includes(hit.path) && <Star size={14} className="gold" />}
            </button>
          ))}
        {!loading &&
          kind === 'search' &&
          hits.length > limit &&
          (limit < 10000 ? (
            <button className="result text-btn" onClick={() => setLimit(limit + 100)}>
              {t('显示更多结果')}
            </button>
          ) : (
            <p className="explain">{t('已达 10000 条，请缩小搜索范围。')}</p>
          ))}
        {!loading && !list.length && (
          <div className="quiet">
            {query
              ? t('未找到匹配的文档')
              : kind === 'stars'
                ? t('点击底栏的星标即可收藏')
                : t('暂时没有文档')}
          </div>
        )}
      </div>
    </Shell>
  )
}
function TrashDialog() {
  const [items, setItems] = useState<Trash[]>([])
  const [selection, setSelection] = useState<string[]>([])
  const [confirm, setConfirm] = useState(false)
  const chosen = items.filter((e) => selection.includes(e.id))
  const total = (list: Trash[]) => bytes(list.reduce((n, item) => n + (item.size || 0), 0))
  async function clear() {
    if (!confirm) return setConfirm(true)
    await ws.guard(async () => {
      try {
        await api.purge(selection)
        ws.say(t('已清理所选项目'))
      } finally {
        setConfirm(false)
        setSelection([])
        setItems(await api.deleted())
      }
    })
  }
  useEffect(() => {
    api.deleted().then(setItems).catch(ws.report)
  }, [])
  return (
    <Shell wide>
      <p className="explain">
        {confirm
          ? t('仅删除勾选项，无法撤销。附件和其他文件会保留。')
          : t('恢复后，文档会回到原来的位置。')}
      </p>
      {!!items.length && (
        <div className="trash-summary">
          {!confirm && (
            <label className="check-line">
              <input
                type="checkbox"
                checked={selection.length === items.length}
                onChange={(e) => setSelection(e.target.checked ? items.map((item) => item.id) : [])}
              />
              {t('全选')} · {items.length} · {total(items)}
            </label>
          )}
          <span>
            {t('已选')} {chosen.length} · {total(chosen)}
          </span>
        </div>
      )}
      <div className="results">
        {(confirm ? chosen : items).map((item) => (
          <div className="result" key={item.id}>
            {!confirm && (
              <input
                type="checkbox"
                checked={selection.includes(item.id)}
                aria-label={item.path}
                onChange={(e) =>
                  setSelection(
                    e.target.checked
                      ? [...selection, item.id]
                      : selection.filter((id) => id !== item.id),
                  )
                }
              />
            )}
            {item.folder ? <Folder size={18} /> : <FileText size={18} />}
            <span>
              <b>{item.path}</b>
              <small>
                {new Date(item.time).toLocaleString(language)} · {bytes(item.size || 0)}
              </small>
            </span>
            {!confirm && (
              <button className="text-btn" onClick={() => ws.restore(item.id)}>
                <Undo2 size={15} />
                {t('恢复')}
              </button>
            )}
          </div>
        ))}
        {!items.length && (
          <div className="quiet">
            <Trash2 size={26} />
            {t('回收站是空的')}
          </div>
        )}
      </div>
      {!!items.length && (
        <div className="modal-actions">
          {confirm && (
            <button disabled={ws.busy} onClick={() => setConfirm(false)}>
              {t('取消')}
            </button>
          )}
          <button
            className={confirm ? 'destructive' : 'danger'}
            disabled={ws.busy || !selection.length}
            onClick={clear}
          >
            {confirm ? t('确认永久删除') : t('永久删除')}
          </button>
        </div>
      )}
    </Shell>
  )
}
const shortcuts = [
  ['新建文档', 'Ctrl N'],
  ['打开文件', 'Ctrl O'],
  ['打开文件夹', 'Ctrl Shift O'],
  ['保存', 'Ctrl S'],
  ['切换阅读和编辑', 'Ctrl E'],
  ['切换源码', 'Ctrl /'],
  ['显示或隐藏侧栏', 'Ctrl Shift L'],
  ['文件目录 / 大纲', 'Ctrl Shift 1 / 2'],
  ['一至六级标题', 'Ctrl 1 – 6'],
  ['全文搜索', 'Ctrl K'],
  ['文内查找', 'Ctrl F'],
  ['切换专注模式', 'F11'],
  ['加粗 / 斜体', 'Ctrl B / Ctrl I'],
  ['放大 / 缩小字号', 'Ctrl + / Ctrl -'],
  ['导出 PDF', 'Ctrl P'],
] as const
export function Dialogs() {
  const m = ws.modal!
  const [value, setValue] = useState(
    m.kind === 'rename' ? basename(m.entry.path) : m.kind === 'copy' ? ws.title + ' - ' + t('副本') : '',
  )
  const [error, setError] = useState('')
  if (m.kind === 'search' || m.kind === 'stars' || m.kind === 'recent')
    return <SearchDialog kind={m.kind} />
  if (m.kind === 'safety')
    return (
      <Shell wide>
        <SafetyPanel initial={m.tab} />
      </Shell>
    )
  if (m.kind === 'diagnostics')
    return (
      <Shell wide>
        <DiagnosticsPanel />
      </Shell>
    )
  if (m.kind === 'move')
    return (
      <Shell>
        <MovePanel file={m.file} dir={m.dir} />
      </Shell>
    )
  if (m.kind === 'updates')
    return (
      <Shell wide>
        <UpdatesPanel />
      </Shell>
    )
  if (m.kind === 'trash') return <TrashDialog />
  if (m.kind === 'keys')
    return (
      <Shell>
        <div className="shortcuts">
          {shortcuts.map(([name, keys]) => (
            <div key={name}>
              {t(name)}
              <kbd>{keys}</kbd>
            </div>
          ))}
        </div>
      </Shell>
    )
  if (m.kind === 'settings')
    return (
      <Shell>
        <Preferences />
        <button className="setting-link" onClick={() => ws.protection('backups')}>
          <History size={17} />
          {t('历史版本与备份')}
          <ChevronRight size={16} />
        </button>
        <button
          className="setting-link"
          onClick={() => {
            const { size, theme, side, serif } = defaults
            localStorage.removeItem('sidebarWidth')
            window.dispatchEvent(new Event('inky-reset-width'))
            ws.update({ size, theme, side, serif })
            ws.say(t('已重置外观，笔记和收藏未更改。'))
          }}
        >
          <RotateCcw size={17} />
          {t('重置外观')}
        </button>
        <button className="setting-link" onClick={() => ws.show({ kind: 'updates' })}>
          <RefreshCw size={17} />
          {t('软件更新')}
          <ChevronRight size={16} />
        </button>
        <button className="setting-link" onClick={() => ws.show({ kind: 'keys' })}>
          <Keyboard size={17} />
          {t('键盘快捷键')}
          <ChevronRight size={16} />
        </button>
        <div className="settings-path">
          {t('当前文档库')}
          <br />
          {ws.root}
        </div>
        <div className="settings-buttons">
          <button onClick={() => ws.pick('folder')}>{t('打开文件夹…')}</button>
          <button onClick={() => ws.pick('home')}>{t('打开示例文档库')}</button>
        </div>
      </Shell>
    )
  if (m.kind === 'conflict')
    return (
      <Shell>
        <p className="explain">
          {t(
            '为保护你的更改，已暂停写入「{file}」。另存副本可以保留两份内容。重新载入会放弃本次未保存的修改。',
            ws.title,
          )}
        </p>
        <div className="modal-actions">
          <button onClick={() => ws.reload()}>{t('放弃修改并重新载入')}</button>
          <button onClick={() => ws.saveAs()}>{t('另选位置')}</button>
          <button className="primary" onClick={() => ws.copy()}>
            {t('另存副本')}
          </button>
        </div>
      </Shell>
    )
  if (m.kind === 'failed')
    return (
      <Shell>
        <p className="explain">
          {t('原文仍保留在编辑器中。请检查写入权限和存储空间，或将文档另存到其他位置。')}
        </p>
        <div role="alert">{ws.saveError}</div>
        <div className="modal-actions">
          <button
            onClick={() => {
              ws.show(null)
              void ws.flush()
            }}
          >
            {t('重试')}
          </button>
          <button className="primary" onClick={() => ws.saveAs()}>
            {t('另存为…')}
          </button>
        </div>
      </Shell>
    )
  const remove = m.kind === 'delete'
  return (
    <Shell>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          ws.submit(value).catch((err) => setError(message(err)))
        }}
      >
        {remove ? (
          <p className="explain">
            {t('确定要将「{file}」移入回收站吗？之后可以恢复。', basename(m.entry.path))}
          </p>
        ) : (
          <>
            <input
              className="name-field"
              aria-label={t('名称')}
              placeholder={m.kind === 'folder' ? t('输入文件夹名称') : t('输入文档名称')}
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setError('')
              }}
            />
            {'dir' in m && (
              <small className="location">
                {t('保存到')}　{m.dir || ws.root.split(/[\\/]/).at(-1)}
              </small>
            )}
          </>
        )}
        {error && <div role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" onClick={() => ws.show(null)}>
            {t('取消')}
          </button>
          <button
            type="submit"
            className={remove ? 'destructive' : 'primary'}
            disabled={ws.busy || (!remove && !value.trim())}
          >
            {remove
              ? t('移入回收站')
              : m.kind === 'rename'
                ? t('确认重命名')
                : m.kind === 'copy'
                  ? t('保存副本')
                  : t('创建')}
          </button>
        </div>
      </form>
    </Shell>
  )
}
