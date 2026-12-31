import { t, language } from './i18n'
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent,
  type RefObject,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  FolderOpen,
  PenLine,
  Search,
  X,
} from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import type { EditorState } from '@codemirror/state'
import { SearchQuery, setSearchQuery } from '@codemirror/search'
import { Sidebar, Topbar, Popup, Icon, Status } from './Chrome'
import { Dialogs } from './Dialogs'
import { Editor, toLine, runTool } from './Editor'
import { renderMarkdown, relativePath, stats, slug, type Heading } from './render'
import { renderDiagrams, waitForRendering } from './diagrams'
import { ext, defaults } from './shared'
import { ws } from './workspace'
import './style.css'
import 'katex/dist/katex.min.css'
import './typography.css'
const api = window.moye

function shortcuts(e: KeyboardEvent) {
  if (e.isComposing) return
  const key = e.key.toLowerCase()
  if (key === 'escape') {
    if (ws.modal) return
    if (ws.pop) ws.popup(null)
    else if (ws.find) ws.setFind(false)
    else if (ws.focus) ws.setFocus()
    return
  }
  if (ws.modal || ws.busy) return
  if (key === 'f11') {
    e.preventDefault()
    ws.setFocus()
    return
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return
  const actions: Record<string, () => unknown> = {
    n: () => ws.newFile(),
    o: () => ws.pick(e.shiftKey ? 'folder' : 'file'),
    k: () => ws.show({ kind: 'search' }),
    f: () => {
      ws.setFind(true)
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.find input')?.select())
    },
    s: async () => {
      if (e.shiftKey) return ws.saveAs()
      if (await ws.flush()) ws.say(t('已保存'))
    },
    e: () => ws.setMode(ws.mode === 'read' ? 'edit' : 'read'),
    '/': () => ws.setMode(ws.mode === 'source' ? 'edit' : 'source'),
    p: () => ws.exportPDF(),
    '-': () => ws.changeSize(ws.prefs.size - 1),
    '=': () => ws.changeSize(ws.prefs.size + 1),
    '+': () => ws.changeSize(ws.prefs.size + 1),
    '0': () => ws.changeSize(defaults.size),
  }
  if (e.shiftKey && e.code === 'KeyL') {
    e.preventDefault()
    if (ws.focus) ws.setFocus()
    else ws.update({ side: !ws.prefs.side })
    return
  }
  if (e.shiftKey && (e.code === 'Digit1' || e.code === 'Digit2')) {
    e.preventDefault()
    ws.showPanel(e.code === 'Digit1' ? 'files' : 'toc')
    return
  }
  if (!e.shiftKey && /^[1-6]$/.test(key) && ws.doc) {
    e.preventDefault()
    runTool('#'.repeat(Number(key)) + ' ')
    return
  }
  if (actions[key]) {
    e.preventDefault()
    e.stopPropagation()
    actions[key]()
  }
}
function jump(line: number, behavior: ScrollBehavior = 'smooth') {
  const article = document.querySelector('article')
  if (!article) return
  const blocks = [...article.querySelectorAll<HTMLElement>('[data-line]')]
  const item = blocks.reverse().find((el) => Number(el.dataset.line) <= line)
  if (!item || line <= 1) article.parentElement!.scrollTo({ top: 0, behavior })
  else item.scrollIntoView({ behavior, block: 'start' })
}
function readClick(e: MouseEvent) {
  const el = e.target as HTMLElement
  if (el.matches('[data-copy]')) {
    const code = el.closest('pre')!.querySelector('code')!.textContent || ''
    navigator.clipboard
      .writeText(code)
      .then(() => ws.say(t('代码已复制')))
      .catch(ws.report)
  }
  if (el.matches('[data-task]') && ws.doc) {
    const i = Number(el.dataset.task),
      lines = ws.doc.text.split('\n')
    lines[i] = lines[i].replace(/\[[xX ]\]/, (el as HTMLInputElement).checked ? '[x]' : '[ ]')
    ws.change(lines.join('\n'))
  }
  const a = el.closest('a')
  if (!a) return
  e.preventDefault()
  const href = a.getAttribute('href') || ''
  if (/^https?:\/\//i.test(href)) {
    api.external(href).catch(ws.report)
    return
  }
  let anchor = ''
  try {
    anchor = slug(decodeURIComponent(href.split('#')[1] || ''))
  } catch {}
  if (href.startsWith('#')) {
    document.getElementById('sec-' + anchor)?.scrollIntoView({ behavior: 'smooth' })
    return
  }
  const local = relativePath(ws.current, href)
  if (local && ext.test(local)) ws.open(local, 1, anchor)
  else ws.say(t('支持打开文档库内的 Markdown 文件或网页链接'))
}
const Body = memo(function Body({ html }: { html: string }) {
  const article = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    renderDiagrams(article.current!)
  }, [html])
  return (
    <article
      ref={article}
      className="prose"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={readClick}
      onDoubleClick={(e) => {
        const el = e.target as HTMLElement
        if (el.closest('a,button,input')) return
        const target = el.closest<HTMLElement>('[data-line]')
        ws.setMode('edit', Number(target?.dataset.line || 1))
      }}
    />
  )
})
function Contents({
  headings,
  active,
  onSelect,
}: {
  headings: Heading[]
  active: number
  onSelect: (h: Heading) => void
}) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  const firstLevel = Math.min(...headings.map((h) => h.level), 6)
  return (
    <div className="toc" aria-label={t('文档大纲')}>
      {headings.map((h, i) => (
        <button
          key={h.id}
          ref={i === active ? current : null}
          title={h.text}
          onClick={() => onSelect(h)}
          className={i === active ? 'current' : ''}
          style={{ paddingLeft: 14 + 12 * Math.max(0, h.level - firstLevel) }}
        >
          {h.text}
        </button>
      ))}
      {!headings.length && <small>{t('添加标题后显示大纲')}</small>}
    </div>
  )
}
function Find({ editor, html }: { editor: RefObject<EditorView | null>; html: string }) {
  const [term, setTerm] = useState(''),
    [i, setI] = useState(0),
    [total, setTotal] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const ranges = useRef<Range[]>([])
  const offsets = useRef<number[]>([])
  const mode = ws.mode
  useEffect(() => {
    input.current?.focus()
  }, [mode])
  useLayoutEffect(() => {
    const q = term.toLowerCase(),
      v = editor.current
    ranges.current = []
    offsets.current = []
    if (v) {
      v.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: term, literal: true })) })
      const text = v.state.doc.toString().toLowerCase()
      if (q)
        for (let start = text.indexOf(q); start !== -1; start = text.indexOf(q, start + q.length))
          offsets.current.push(start)
    } else if (q && document.querySelector('article')) {
      const walker = document.createTreeWalker(document.querySelector('article')!, NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode())) {
        if (node.parentElement?.closest('button,.meta,.code-bar,.katex-mathml,[hidden]')) continue
        const text = node.textContent?.toLowerCase() || ''
        for (let start = text.indexOf(q); start !== -1; start = text.indexOf(q, start + q.length)) {
          const range = new Range()
          range.setStart(node, start)
          range.setEnd(node, start + q.length)
          ranges.current.push(range)
        }
      }
      CSS.highlights.set('matches', new Highlight(...ranges.current.slice(0, 10000)))
    }
    setTotal(v ? offsets.current.length : ranges.current.length)
    setI(0)
    return () => {
      CSS.highlights.clear()
      if (v && v === editor.current)
        v.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: '' })) })
    }
  }, [html, term, mode])
  useLayoutEffect(() => {
    if (!term) return
    const range = ranges.current[i],
      v = editor.current,
      pos = offsets.current[i]
    if (range) {
      CSS.highlights.set('chosen', new Highlight(range))
      const scroller = document.querySelector('.reading')!
      const distance = range.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      if (distance < 55 || distance > scroller.clientHeight - 60)
        scroller.scrollBy({ top: distance - scroller.clientHeight / 3 })
    }
    if (v && pos != null && !v.hasFocus)
      v.dispatch({ selection: { anchor: pos, head: pos + term.length }, scrollIntoView: true })
  }, [i, term, total, mode])
  const move = (d: number) => {
    if (total) setI((i + d + total) % total)
  }
  return (
    <div className="find">
      <Search size={16} />
      <input
        ref={input}
        value={term}
        aria-label={t('文内查找')}
        placeholder={t('在文档中查找')}
        onChange={(e) => setTerm(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) move(e.shiftKey ? -1 : 1)
        }}
      />
      <small>
        {total ? i + 1 : 0} / {total}
      </small>
      <Icon label={t('上一处')} icon={ChevronUp} action={() => move(-1)} />
      <Icon label={t('下一处')} icon={ChevronDown} action={() => move(1)} />
      <Icon label={t('关闭查找')} icon={X} action={() => ws.setFind(false)} />
    </div>
  )
}

function DocumentView() {
  const { doc, mode, find, scrollVersion } = ws
  const { text, path } = doc!
  const editor = useRef<EditorView | null>(null),
    reading = useRef<HTMLDivElement>(null)
  const previous = useRef<EditorState | null>(null)
  const [active, setActive] = useState(0),
    [progress, setProgress] = useState(0)
  const { count } = useMemo(() => stats(text), [text])
  const { html, headings } = useMemo(
    () => renderMarkdown(text, path, mode !== 'read'),
    [text, path, mode, language],
  )
  const overlay = !!ws.modal || find
  useEffect(() => {
    if (!overlay && mode !== 'read') editor.current?.focus()
  }, [overlay, mode, ws.editorKey])
  const onScroll = (line: number, percent: number) => {
    ws.currentLine = line
    setProgress(percent)
    setActive(
      Math.max(
        0,
        headings.findLastIndex((h) => h.line <= line),
      ),
    )
  }
  const synchronize = () => {
    const root = reading.current
    if (!root) return
    const top = root.getBoundingClientRect().top
    const blocks = root.querySelectorAll<HTMLElement>('[data-line]')
    let low = 0,
      high = blocks.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (blocks[mid].getBoundingClientRect().top > top + 76) high = mid
      else low = mid + 1
    }
    const line = Number(blocks[low - 1]?.dataset.line || 1)
    const max = root.scrollHeight - root.clientHeight
    onScroll(line, Math.round((root.scrollTop / Math.max(1, max)) * 100))
    if (max > 0 && max - root.scrollTop < 2) setActive(Math.max(0, headings.length - 1))
  }
  useLayoutEffect(() => {
    const line = ws.currentLine,
      anchor = ws.anchor
    if (mode === 'read') {
      const go = () => {
        if (anchor) document.getElementById('sec-' + anchor)?.scrollIntoView()
        else jump(line, 'instant')
        synchronize()
      }
      go()
      let alive = true
      if (line > 1 || anchor)
        Promise.all([
          waitForRendering(),
          ...[...document.images].map((i) => i.decode().catch(() => {})),
        ]).then(() => {
          if (alive) go()
        })
      const observer = new ResizeObserver(synchronize)
      observer.observe(reading.current!)
      return () => {
        alive = false
        observer.disconnect()
      }
    } else if (editor.current)
      onScroll(line, Math.round(((line - 1) / editor.current.state.doc.lines) * 100))
  }, [mode, scrollVersion])
  return (
    <div className="stage">
      <Sidebar>
        <Contents
          headings={headings}
          active={active}
          onSelect={(h) => (editor.current ? toLine(editor.current, h.line) : jump(h.line))}
        />
      </Sidebar>
      <section className="paper">
        {mode === 'read' ? (
          <div ref={reading} className="reading" onScroll={synchronize}>
            {text ? (
              <Body html={html} />
            ) : (
              <button className="blank" onClick={() => ws.setMode('edit')}>
                <PenLine />
                {t('这篇文档还是空的，点击开始编辑')}
              </button>
            )}
          </div>
        ) : (
          <Editor
            key={ws.editorKey}
            initial={text}
            source={mode === 'source'}
            line={ws.currentLine}
            viewRef={editor}
            previous={previous}
            onChange={ws.change}
            onScroll={onScroll}
          />
        )}
        {find && <Find editor={editor} html={mode === 'read' ? html : text} />}
        <Status
          count={count}
          progress={progress}
          top={() => (editor.current ? toLine(editor.current, 1) : jump(1))}
        />
      </section>
    </div>
  )
}
function App() {
  useSyncExternalStore(ws.subscribe, ws.snapshot)
  const { prefs, doc } = ws
  useEffect(() => {
    const off = api.listen(ws.handle)
    window.addEventListener('keydown', shortcuts, true)
    void ws.init()
    return () => {
      off()
      window.removeEventListener('keydown', shortcuts, true)
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = prefs.language
    document.title = ws.title ? ws.title + ' - Inky' : 'Inky'
  }, [ws.title, prefs.language])
  return (
    <div
      className={'app ' + prefs.theme + (prefs.serif ? ' serif' : '') + (ws.focus ? ' focus' : '')}
      style={{ '--font-size': prefs.size + 'px' } as CSSProperties}
    >
      <main className="workspace" inert={ws.busy}>
        <Topbar />
        {doc ? (
          <DocumentView key={ws.root + '/' + doc.path} />
        ) : (
          ws.initialized && (
            <div className="stage">
              <Sidebar />
              <section className="paper">
                <div className="empty">
                  <BookOpen size={42} />
                  <h2>{t('开始阅读与写作')}</h2>
                  <button className="primary" onClick={() => ws.newFile('')}>
                    <FilePlus2 size={17} />
                    {t('新建文档')}
                  </button>
                  <button onClick={() => ws.pick('folder')}>
                    <FolderOpen size={17} />
                    {t('打开文件夹')}
                  </button>
                  <button onClick={() => ws.pick('file')}>{t('打开本地文件')}</button>
                </div>
                <Status />
              </section>
            </div>
          )
        )}
      </main>
      {ws.pop && <Popup />}
      {ws.modal && <Dialogs key={ws.modal.kind} />}
      {ws.toast && !ws.modal && (
        <div role="status" className="toast">
          {ws.toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
