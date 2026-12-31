import { t, language, heading, wordCount, minutes as readingTime, type Message } from './i18n'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  BookOpen,
  History,
  FolderInput,
  FileCode2,
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  Ellipsis,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Keyboard,
  Maximize2,
  Minus,
  Monitor,
  Moon,
  PanelLeft,
  PenLine,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  Square,
  Code2,
  Star,
  Sun,
  Trash2,
  X,
  List,
  Save,
  ZoomIn,
  ZoomOut,
  Check,
  type LucideIcon,
} from 'lucide-react'
import { ws, type Pop, type Menu } from './workspace'
import { basename, label, parent, defaults, type Entry } from './shared'
import { runTool, tools } from './Editor'
import { stats } from './render'
const api = window.moye
export function Icon({
  icon: Glyph,
  label: title,
  action,
  active = false,
  disabled = false,
  cls = '',
  size = 17,
}: {
  icon: LucideIcon
  label: string
  action: (e: MouseEvent<HTMLButtonElement>) => void
  active?: boolean
  disabled?: boolean
  cls?: string
  size?: number
}) {
  return (
    <button
      className={'icon ' + cls + (active ? ' active' : '')}
      title={title}
      aria-label={title}
      onClick={action}
      disabled={disabled}
    >
      <Glyph size={size} />
    </button>
  )
}

const menus: Record<Menu, Message> = {
  file: '文件',
  edit: '编辑',
  paragraph: '段落',
  format: '格式',
  view: '视图',
  style: '主题',
  help: '帮助',
}
function pop(kind: Pop['kind'], e: MouseEvent, entry?: Entry) {
  const { left, bottom } = e.currentTarget.getBoundingClientRect()
  ws.popup(ws.pop?.kind === kind ? null : { kind, x: left, y: bottom + 1, entry })
}
function context(e: MouseEvent, entry: Entry) {
  e.preventDefault()
  e.stopPropagation()
  ws.popup({ kind: 'item', x: e.clientX, y: e.clientY, entry })
}
function TreeRow({ entry }: { entry: Entry }) {
  const { path, folder } = entry
  const open = folder && !ws.prefs.closed.includes(path)
  const selected = path === ws.current
  const [over, setOver] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <div
      ref={ref}
      className={
        'tree-row' +
        (over ? ' drop-target' : '') +
        (selected ? ' selected' : '') +
        (folder ? ' directory' : '')
      }
      draggable={!folder}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('application/x-inky-note', path)
      }}
      onDragOver={(e) => {
        if (!folder || !e.dataTransfer.types.includes('application/x-inky-note')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false)
        const file = e.dataTransfer.getData('application/x-inky-note')
        if (!folder || !file || !ws.files.some((x) => x.path === file)) return
        e.preventDefault()
        if (parent(file) !== path) ws.show({ kind: 'move', file, dir: path })
      }}
      onContextMenu={(e) => context(e, entry)}
    >
      <button
        title={path}
        onClick={() => (folder ? ws.folder(path) : ws.open(path))}
        style={{ paddingLeft: 9 + 18 * (path.split('/').length - 1) + (folder ? 0 : 19) }}
      >
        {folder ? (
          <>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            {open ? <FolderOpen size={15} /> : <Folder size={15} />}
          </>
        ) : (
          <FileText size={14} />
        )}
        <span>{folder ? basename(path) : label(path)}</span>
      </button>
      <Icon
        icon={Ellipsis}
        cls="row-actions"
        label={t('{file} 的操作', basename(path))}
        action={(e) => pop('item', e, entry)}
        size={16}
      />
    </div>
  )
}

export function Sidebar({ children }: { children?: ReactNode }) {
  const { prefs, entries } = ws
  const outline = ws.panel === 'toc' && !!ws.doc
  const [width, setWidth] = useState(() => Number(localStorage.getItem('sidebarWidth')) || 240)
  useEffect(() => {
    const reset = () => setWidth(240)
    window.addEventListener('inky-reset-width', reset)
    return () => window.removeEventListener('inky-reset-width', reset)
  }, [])
  if (!prefs.side || ws.focus) return null
  return (
    <aside className="sidebar" style={{ width }}>
      <div className="side-tabs" role="tablist" aria-label={t('侧栏')}>
        <button
          role="tab"
          aria-selected={!outline}
          title={t('文件目录') + '  Ctrl+Shift+1'}
          onClick={() => ws.showPanel('files')}
        >
          {language === 'en' ? t('文件列表') : t('文件')}
        </button>
        <button
          role="tab"
          aria-selected={outline}
          disabled={!ws.doc}
          title={t('文档大纲') + '  Ctrl+Shift+2'}
          onClick={() => ws.showPanel('toc')}
        >
          {t('大纲')}
        </button>
      </div>
      <div className="files-panel" hidden={outline}>
        <button
          className="search-box"
          onClick={() => ws.show({ kind: 'search' })}
          title={t('搜索文档') + '  Ctrl+K'}
        >
          <Search size={14} />
          {t('搜索')}
          <kbd>Ctrl+K</kbd>
        </button>
        <div className="tree">
          {entries
            .filter((e) => !prefs.closed.some((dir) => e.path.startsWith(dir + '/')))
            .map((e) => (
              <TreeRow key={e.path} entry={e} />
            ))}
          {!entries.length && (
            <button className="tree-empty" onClick={() => ws.newFile('')}>
              {t('新建第一篇文档')}
            </button>
          )}
        </div>
      </div>
      {outline && children}
      <div className="side-foot">
        <Icon icon={FilePlus2} label={t('新建文档') + '  Ctrl+N'} action={() => ws.newFile()} />
        <Icon
          icon={FolderPlus}
          size={16}
          label={t('新建文件夹')}
          action={() => ws.show({ kind: 'folder', dir: '' })}
        />
        <button
          className="folder-name"
          title={ws.root + ' · ' + t('文档库菜单')}
          onClick={(e) => pop('library', e)}
        >
          <span>{ws.root.split(/[\\/]/).at(-1) || t('文档库')}</span>
          <ChevronDown size={12} />
        </button>
        <Icon icon={Ellipsis} label={t('文档库操作')} action={(e) => pop('library', e)} />
      </div>
      <div
        className="resize"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('调整侧栏宽度')}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            setWidth(Math.max(174, Math.min(480, innerWidth * 0.44, e.clientX)))
        }}
        onPointerUp={() => localStorage.setItem('sidebarWidth', String(width))}
        onDoubleClick={() => {
          setWidth(240)
          localStorage.removeItem('sidebarWidth')
        }}
      />
    </aside>
  )
}
export function Topbar() {
  const { current, focus } = ws
  return (
    <header className="topbar drag">
      <nav className="menubar" aria-label={t('主菜单')}>
        {(Object.keys(menus) as Menu[]).map((k) => (
          <button
            key={k}
            className={ws.pop?.kind === k ? 'open' : k === 'help' && ws.hasUpdate ? 'update-dot' : ''}
            aria-expanded={ws.pop?.kind === k}
            data-menu={k}
            onPointerEnter={(e) => {
              if (ws.pop && ws.pop.kind in menus && ws.pop.kind !== k) pop(k, e)
            }}
            onClick={(e) => pop(k, e)}
          >
            {t(menus[k])}
          </button>
        ))}
      </nav>
      <span className="caption" title={current}>
        {current ? basename(current) + (ws.dirty ? ' *' : '') + ' - Inky' : 'Inky'}
      </span>
      <div className="windows">
        {focus && (
          <Icon label={t('退出专注模式') + '  F11'} icon={Maximize2} action={() => ws.setFocus()} />
        )}
        <Icon label={t('最小化')} icon={Minus} size={15} action={() => api.window('minimize')} />
        <Icon
          label={ws.maximized ? t('还原') : t('最大化')}
          icon={ws.maximized ? Copy : Square}
          size={12}
          action={() => api.window('maximize')}
        />
        <Icon label={t('关闭')} cls="close" icon={X} size={16} action={() => api.window('close')} />
      </div>
    </header>
  )
}
export function Status({
  count = 0,
  progress = 0,
  top,
}: {
  count?: number
  progress?: number
  top?: () => void
}) {
  if (ws.focus) return null
  const { mode, prefs, current } = ws
  const star = prefs.stars.includes(current)
  return (
    <footer className="status">
      <Icon
        icon={PanelLeft}
        label={prefs.side ? t('收起侧栏') : t('显示侧栏')}
        size={15}
        action={() => ws.update({ side: !prefs.side })}
      />
      {current && (
        <>
          <Icon
            icon={Code2}
            label={t('源码模式') + '  Ctrl+/'}
            active={mode === 'source'}
            size={17}
            action={() => ws.setMode(mode === 'source' ? 'edit' : 'source')}
          />
          <button
            title={t('切换阅读和编辑') + '  Ctrl+E'}
            onClick={() => ws.setMode(mode === 'read' ? 'edit' : 'read')}
          >
            {mode === 'read' ? <PenLine size={13} /> : <BookOpen size={13} />}
            {mode === 'read' ? t('编辑') : t('阅读')}
          </button>
          <span className="spacer" />
          <button
            className={'save-state ' + (ws.status === '保存失败' ? 'danger' : '')}
            title={t('立即保存') + '  Ctrl+S'}
            onClick={() => ws.flush()}
          >
            {t(ws.status)}
          </button>
          <Icon
            icon={Star}
            label={star ? t('取消收藏') : t('收藏文档')}
            cls={star ? 'starred' : ''}
            size={14}
            action={() => ws.favorite()}
          />
          <button className="word-count" title={t('文档统计')} onClick={(e) => pop('stats', e)}>
            {wordCount(count)}
            <ChevronDown size={11} />
          </button>
          {progress > 0 && (
            <button className="percent" title={t('返回顶部')} onClick={top}>
              {progress}%
            </button>
          )}
        </>
      )}
    </footer>
  )
}
const themes = [
  { id: 'light', icon: Sun, name: '浅色' },
  { id: 'dark', icon: Moon, name: '深色' },
  { id: 'system', icon: Monitor, name: '系统' },
] as const
export function Preferences() {
  const p = ws.prefs
  return (
    <div className="preferences">
      <div className="setting-row">
        <span>{t('界面语言')}</span>
        <div className="segmented" role="group" aria-label="Language / 语言">
          {(['zh-CN', 'en'] as const).map((code) => (
            <button
              key={code}
              lang={code}
              data-language={code}
              aria-pressed={p.language === code}
              className={p.language === code ? 'on' : ''}
              onClick={() => ws.update({ language: code })}
            >
              {code === 'en' ? 'English' : '简体中文'}
            </button>
          ))}
        </div>
      </div>
      <div className="setting-row">
        <span>{t('外观')}</span>
        <div className="segmented">
          {themes.map((theme) => (
            <button
              key={theme.id}
              className={p.theme === theme.id ? 'on' : ''}
              onClick={() => ws.update({ theme: theme.id })}
            >
              <theme.icon />
              {t(theme.name)}
            </button>
          ))}
        </div>
      </div>
      <div className="setting-row">
        <span>{t('正文字体')}</span>
        <div className="segmented">
          <button className={!p.serif ? 'on' : ''} onClick={() => ws.update({ serif: false })}>
            {t('无衬线')}
          </button>
          <button className={p.serif ? 'on' : ''} onClick={() => ws.update({ serif: true })}>
            {t('衬线')}
          </button>
        </div>
      </div>
      <div className="setting-row">
        <span>{t('正文字号')}</span>
        <div className="stepper">
          <Icon label={t('减小字号')} icon={Minus} action={() => ws.changeSize(p.size - 1)} />
          <button title={t('重置字号')} onClick={() => ws.changeSize(defaults.size)}>
            {p.size} px
          </button>
          <Icon label={t('增大字号')} icon={Plus} action={() => ws.changeSize(p.size + 1)} />
        </div>
      </div>
    </div>
  )
}

function Item({
  icon: Glyph,
  title,
  keys,
  action,
  danger,
  disabled = false,
  checked = false,
}: {
  icon?: LucideIcon
  title: string
  keys?: string
  action: () => unknown
  danger?: boolean
  disabled?: boolean
  checked?: boolean
}) {
  return (
    <button
      disabled={disabled}
      className={'menu-item' + (danger ? ' danger' : '')}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        ws.popup(null)
        action()
      }}
    >
      {checked ? <Check size={15} /> : Glyph ? <Glyph size={15} /> : <span className="menu-gap" />}
      {title}
      {keys && <kbd>{keys}</kbd>}
    </button>
  )
}
function Details() {
  if (!ws.doc) return null
  const { text, modified } = ws.doc,
    { count, minutes } = stats(text)
  const lines = [
    [t('字数'), count],
    [t('字符数'), text.length],
    [t('行数'), text.split('\n').length],
    [t('阅读时间'), readingTime(minutes)],
    [t('编码'), 'UTF-8'],
    [t('修改时间'), new Date(modified).toLocaleString(language)],
  ]
  return (
    <div className="details">
      {lines.map(([title, value]) => (
        <div key={title}>
          <span>{title}</span>
          {value}
        </div>
      ))}
    </div>
  )
}
export function Popup() {
  const node = useRef<HTMLDivElement>(null),
    p = ws.pop!
  useLayoutEffect(() => {
    const el = node.current!,
      r = el.getBoundingClientRect()
    el.style.left = Math.max(2, Math.min(p.x, innerWidth - r.width - 5)) + 'px'
    el.style.top = Math.max(2, Math.min(p.y, innerHeight - r.height - 5)) + 'px'
    const close = (e: Event) => {
      if (!el.contains(e.target as Node) && !(e.target as Element)?.closest?.('[data-menu]'))
        ws.popup(null)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('resize', close)
    }
  }, [p, language])
  const { prefs, current, mode } = ws,
    entry = p.entry || { path: current, folder: false }
  const favorite = prefs.stars.includes(entry.path)
  const add = (dir: string) => (
    <>
      <Item
        icon={FilePlus2}
        title={t('新建文档')}
        keys={p.kind === 'file' ? 'Ctrl+N' : undefined}
        action={() => ws.newFile(dir)}
      />
      <Item icon={FolderPlus} title={t('新建文件夹')} action={() => ws.show({ kind: 'folder', dir })} />
    </>
  )
  const files = (
    <>
      <Item icon={FileText} title={t('打开文件…')} keys="Ctrl+O" action={() => ws.pick('file')} />
      <Item
        icon={FolderOpen}
        title={t('打开文件夹…')}
        keys="Ctrl+Shift+O"
        action={() => ws.pick('folder')}
      />
      <Item icon={Clock3} title={t('最近打开')} action={() => ws.show({ kind: 'recent' })} />
      <Item icon={Star} title={t('我的收藏')} action={() => ws.show({ kind: 'stars' })} />
    </>
  )
  const trash = <Item icon={Trash2} title={t('回收站')} action={() => ws.show({ kind: 'trash' })} />
  const tool = (i: number, keys?: string) => (
    <Item
      key={i}
      disabled={!current || (i < 2 && mode === 'read')}
      icon={tools[i].icon}
      title={t(tools[i].name)}
      keys={keys}
      action={() => runTool(i)}
    />
  )
  return (
    <div className="popover" ref={node}>
      {p.kind === 'style' && <Preferences />}
      {p.kind === 'stats' && <Details />}
      {p.kind === 'file' && (
        <>
          <Item icon={FilePlus2} title={t('新建文档')} keys="Ctrl+N" action={() => ws.newFile()} />
          {files}
          <hr />
          <Item
            icon={Save}
            title={t('保存')}
            disabled={!current}
            keys="Ctrl+S"
            action={async () => {
              if (await ws.flush()) ws.say(t('已保存'))
            }}
          />
          <Item
            icon={Copy}
            title={t('另存为…')}
            disabled={!current}
            keys="Ctrl+Shift+S"
            action={() => ws.saveAs()}
          />
          <Item
            icon={Printer}
            title={t('导出 PDF…')}
            disabled={!current}
            keys="Ctrl+P"
            action={() => ws.exportPDF()}
          />
          <Item
            icon={FileCode2}
            title={t('导出 HTML…')}
            disabled={!current}
            action={() => ws.exportPDF(true)}
          />
          <Item icon={History} title={t('历史版本与备份')} action={() => ws.protection()} />
          <hr />
          {trash}
          <Item icon={Settings} title={t('偏好设置…')} action={() => ws.show({ kind: 'settings' })} />
          <Item icon={X} title={t('退出')} keys="Alt+F4" action={() => api.window('close')} />
        </>
      )}
      {p.kind === 'edit' && (
        <>
          {tool(0, 'Ctrl+Z')}
          {tool(1, 'Ctrl+Y')}
          <hr />
          <Item
            icon={PenLine}
            disabled={!current}
            title={mode === 'read' ? t('编辑文档') : t('阅读文档')}
            keys="Ctrl+E"
            action={() => ws.setMode(mode === 'read' ? 'edit' : 'read')}
          />
          <Item
            icon={Search}
            title={t('查找…')}
            disabled={!current}
            keys="Ctrl+F"
            action={() => ws.setFind(true)}
          />
          <Item
            icon={FolderSearch}
            title={t('搜索文档…')}
            keys="Ctrl+K"
            action={() => ws.show({ kind: 'search' })}
          />
        </>
      )}
      {p.kind === 'paragraph' && (
        <>
          {[1, 2, 3, 4, 5, 6].map((v, i) => (
            <Item
              key={v}
              disabled={!current}
              title={heading(v)}
              keys={'Ctrl+' + (i + 1)}
              action={() => runTool('#'.repeat(i + 1) + ' ')}
            />
          ))}
          <hr />
          {[7, 8, 9, 10].map((i) => tool(i))}
        </>
      )}
      {p.kind === 'format' && (
        <>
          {tool(3, 'Ctrl+B')}
          {tool(4, 'Ctrl+I')}
          {tool(5)}
          {tool(6)}
          <hr />
          {tool(11)}
          {tool(12)}
        </>
      )}
      {p.kind === 'view' && (
        <>
          <Item
            icon={PanelLeft}
            checked={prefs.side && !ws.focus}
            title={t('显示侧栏')}
            keys="Ctrl+Shift+L"
            action={() => {
              if (ws.focus) ws.setFocus()
              else ws.update({ side: !prefs.side })
            }}
          />
          <Item
            icon={Folder}
            title={t('文件目录')}
            keys="Ctrl+Shift+1"
            action={() => ws.showPanel('files')}
          />
          <Item
            icon={List}
            title={t('大纲')}
            keys="Ctrl+Shift+2"
            disabled={!current}
            action={() => ws.showPanel('toc')}
          />
          <hr />
          <Item
            icon={Code2}
            checked={mode === 'source'}
            title={t('源码模式')}
            keys="Ctrl+/"
            disabled={!current}
            action={() => ws.setMode(mode === 'source' ? 'edit' : 'source')}
          />
          <Item
            icon={Maximize2}
            checked={ws.focus}
            title={t('专注模式')}
            keys="F11"
            action={() => ws.setFocus()}
          />
          <hr />
          <Item
            icon={ChevronLeft}
            title={t('后退')}
            disabled={!ws.canBack}
            action={() => ws.navigate(true)}
          />
          <Item
            icon={ChevronRight}
            title={t('前进')}
            disabled={!ws.canNext}
            action={() => ws.navigate(false)}
          />
          <hr />
          <Item
            icon={ZoomIn}
            title={t('放大')}
            keys="Ctrl++"
            action={() => ws.changeSize(prefs.size + 1)}
          />
          <Item
            icon={ZoomOut}
            title={t('缩小')}
            keys="Ctrl+-"
            action={() => ws.changeSize(prefs.size - 1)}
          />
          <Item title={t('实际大小')} keys="Ctrl+0" action={() => ws.changeSize(defaults.size)} />
        </>
      )}
      {p.kind === 'help' && (
        <>
          <Item icon={RefreshCw} title={t('检查更新…')} action={() => ws.show({ kind: 'updates' })} />
          <Item
            icon={Activity}
            title={t('诊断与反馈')}
            action={() => ws.show({ kind: 'diagnostics' })}
          />
          <Item icon={Keyboard} title={t('键盘快捷键')} action={() => ws.show({ kind: 'keys' })} />
          <Item icon={BookOpen} title={t('打开示例文档库')} action={() => ws.pick('home')} />
          <Item icon={Settings} title={t('偏好设置…')} action={() => ws.show({ kind: 'settings' })} />
        </>
      )}
      {p.kind === 'library' && (
        <>
          <div className="menu-desc" title={ws.root}>
            {ws.root}
          </div>
          {add('')}
          <hr />
          {files}
          <hr />
          <Item icon={BookOpen} title={t('打开示例文档库')} action={() => ws.pick('home')} />
          <Item
            icon={FolderSearch}
            title={t('在资源管理器中打开')}
            action={() => api.reveal('').catch(ws.report)}
          />
          <Item icon={RefreshCw} title={t('刷新文档库')} action={() => ws.refresh()} />
          {trash}
        </>
      )}
      {p.kind === 'item' && (
        <>
          {entry.folder ? (
            <>
              {add(entry.path)}
              <hr />
            </>
          ) : (
            <Item
              icon={Star}
              title={favorite ? t('取消收藏') : t('收藏文档')}
              action={() => ws.favorite(entry.path)}
            />
          )}
          {!entry.folder && entry.path === current && (
            <Item icon={Copy} title={t('另存副本')} action={() => ws.copy()} />
          )}
          {!entry.folder && (
            <Item
              icon={FolderInput}
              disabled={!ws.entries.some((e) => e.folder)}
              title={t('移动到…')}
              action={() => ws.show({ kind: 'move', file: entry.path })}
            />
          )}
          <Item icon={Pencil} title={t('重命名')} action={() => ws.rename(entry)} />
          <Item
            icon={FolderSearch}
            title={t('在资源管理器中显示')}
            action={() => api.reveal(entry.path).catch(ws.report)}
          />
          <hr />
          <Item
            danger
            icon={Trash2}
            title={t('移入回收站')}
            action={() => ws.show({ kind: 'delete', entry })}
          />
        </>
      )}
    </div>
  )
}
