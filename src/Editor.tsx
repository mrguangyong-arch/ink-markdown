import { t, language, type Message } from './i18n'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { EditorState } from '@codemirror/state'
import {
  EditorView,
  ViewPlugin,
  Decoration,
  keymap,
  lineNumbers,
  drawSelection,
  placeholder,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { syntaxTree, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language'
import { markdown, markdownKeymap } from '@codemirror/lang-markdown'
import { GFM } from '@lezer/markdown'
import {
  history,
  historyField,
  historyKeymap,
  defaultKeymap,
  indentWithTab,
  undo,
  redo,
  isolateHistory,
} from '@codemirror/commands'
import { search } from '@codemirror/search'
import {
  Bold,
  Italic,
  Strikethrough,
  CodeXml,
  Heading2,
  List,
  ListOrdered,
  SquareCheck,
  Quote,
  Link,
  Image,
  Undo2,
  Redo2,
} from 'lucide-react'
import { relativePath } from './render'
import { ws } from './workspace'

class Photo extends WidgetType {
  constructor(
    readonly file: string,
    readonly alt: string,
  ) {
    super()
  }
  eq(other: Photo) {
    return this.file === other.file && this.alt === other.alt
  }
  toDOM(view: EditorView) {
    const img = document.createElement('img')
    img.className = 'inline-photo'
    img.src = 'moye://image/' + this.file.split('/').map(encodeURIComponent).join('/')
    img.alt = this.alt
    img.title = t('点击编辑图片链接')
    img.onload = () => view.requestMeasure()
    img.onmousedown = (e) => {
      e.preventDefault()
      view.dispatch({ selection: { anchor: view.posAtDOM(img) } })
      view.focus()
    }
    return img
  }
}
async function insertImage(view: EditorView, paste?: File) {
  const doc = ws.current
  try {
    if (paste && paste.size > 25 * 1024 * 1024) throw new Error(t('图片超过 25 MB。'))
    const file = await window.moye.image(
      doc,
      paste ? new Uint8Array(await paste.arrayBuffer()) : undefined,
    )
    if (!file || ws.busy || !view.dom.isConnected || ws.current !== doc) return
    const uri = file.replace(/[%\s?#()\[\]<>]/g, (s) =>
      s === '(' ? '%28' : s === ')' ? '%29' : encodeURIComponent(s),
    )
    const start = view.state.selection.main.from
    const prefix = view.state.doc.lineAt(start).from === start ? '' : '\n'
    view.dispatch({
      ...view.state.replaceSelection(prefix + '![' + t('图片') + '](' + uri + ')\n'),
      annotations: isolateHistory.of('full'),
      scrollIntoView: true,
    })
    view.focus()
  } catch (e) {
    ws.report(e)
  }
}

function decorate(view: EditorView) {
  const marks: ReturnType<Decoration['range']>[] = []
  const state = view.state,
    doc = state.doc
  const selection = state.selection.main
  const tree = syntaxTree(state)
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        const { name, from: a, to: b } = node
        if (b <= a) return
        const line = doc.lineAt(a),
          active = line.from <= selection.to && line.to >= selection.from
        const mark = (cls: string) => marks.push(Decoration.mark({ class: 'md-' + cls }).range(a, b))
        const block = (cls: string) =>
          marks.push(Decoration.line({ class: 'md-' + cls }).range(line.from))
        if (name === 'Image' && !active && line.from === a && line.to === b) {
          const match = line.text.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)
          const file = match && relativePath(ws.current, match[2])
          if (file) {
            marks.push(Decoration.replace({ widget: new Photo(file, match[1]) }).range(a, b))
            return false
          }
        }
        if (/^ATXHeading/.test(name)) {
          block('h' + name.at(-1))
          const prefix = line.text.match(/^#+\s*/)?.[0]
          if (prefix) {
            const decoration = active
              ? Decoration.mark({ class: 'md-prefix' + (prefix.trim().length > 3 ? ' long' : '') })
              : Decoration.replace({})
            marks.push(decoration.range(a, a + prefix.length))
          }
        } else if (name === 'StrongEmphasis') mark('strong')
        else if (name === 'Emphasis') mark('em')
        else if (name === 'Strikethrough') mark('del')
        else if (name === 'Link') mark('link')
        else if (name === 'QuoteMark') block('quote')
        else if (name === 'InlineCode') mark('code')
        else if (name === 'CodeText') mark('code')
        else if (name === 'ListMark') mark('link')
        if (/^(EmphasisMark|StrikethroughMark|HeaderMark|QuoteMark|CodeMark|LinkMark|URL)$/.test(name)) {
          if (active && name !== 'HeaderMark') mark('hint')
          else if (
            name !== 'HeaderMark' &&
            !line.text.includes('![') &&
            !(name === 'CodeMark' && b - a > 1) &&
            !(name === 'URL' && !line.text.includes(']('))
          ) {
            marks.push(Decoration.replace({}).range(a, b))
          }
        }
      },
    })
  }
  return Decoration.set(marks, true)
}
const live = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = decorate(view)
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.selectionSet ||
        u.viewportChanged ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      )
        this.decorations = decorate(u.view)
    }
  },
  { decorations: (p) => p.decorations },
)

type Tool = {
  name: Message
  icon: typeof Bold
  cmd?: (view: EditorView) => boolean
  prefix?: string
  wrap?: string
  suffix?: string
}
export const tools: Tool[] = [
  { name: '撤销', icon: Undo2, cmd: undo },
  { name: '重做', icon: Redo2, cmd: redo },
  { name: '二级标题', icon: Heading2, prefix: '## ' },
  { name: '粗体', icon: Bold, wrap: '**' },
  { name: '斜体', icon: Italic, wrap: '*' },
  { name: '删除线', icon: Strikethrough, wrap: '~~' },
  { name: '行内代码', icon: CodeXml, wrap: String.fromCharCode(96) },
  { name: '引用', icon: Quote, prefix: '> ' },
  { name: '无序列表', icon: List, prefix: '- ' },
  { name: '有序列表', icon: ListOrdered, prefix: '1. ' },
  { name: '任务列表', icon: SquareCheck, prefix: '- [ ] ' },
  { name: '链接', icon: Link, wrap: '[', suffix: '](https://)' },
  {
    name: '插入本地图片',
    icon: Image,
    cmd: (view: EditorView) => {
      void insertImage(view)
      return true
    },
  },
]
function format(view: EditorView, tool: (typeof tools)[number]) {
  view.focus()
  if (tool.cmd) return tool.cmd(view)
  const { from, to } = view.state.selection.main,
    line = view.state.doc.lineAt(from)
  if (tool.prefix) {
    const prefix = tool.prefix
    const old = /^#{1,6} /.test(prefix)
      ? line.text.match(/^#{1,6} /)?.[0] || ''
      : line.text.startsWith(prefix)
        ? prefix
        : ''
    view.dispatch({
      changes: {
        from: line.from,
        to: line.from + old.length,
        insert: old === prefix ? '' : prefix,
      },
      scrollIntoView: true,
    })
  } else {
    const pre = tool.wrap!,
      post = tool.suffix || pre,
      doc = view.state.doc
    const unwrap =
      from >= pre.length &&
      doc.sliceString(from - pre.length, from) === pre &&
      doc.sliceString(to, to + post.length) === post
    const text = doc.sliceString(from, to),
      delta = unwrap ? -pre.length : pre.length
    view.dispatch({
      changes: {
        from: unwrap ? from - pre.length : from,
        to: unwrap ? to + post.length : to,
        insert: unwrap ? text : pre + text + post,
      },
      selection: { anchor: from + delta, head: to + delta },
      scrollIntoView: true,
    })
  }
  return true
}
export function toLine(view: EditorView, line: number, focus = true) {
  const pos = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, line))).from
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 45 }),
  })
  if (focus) view.focus()
}
let activeEditor: EditorView | null = null
export function runTool(action: number | string) {
  if (!ws.doc || ws.busy) return
  function execute() {
    if (!activeEditor) return
    const tool: Tool =
      typeof action === 'number' ? tools[action] : { name: '标题', icon: Heading2, prefix: action }
    format(activeEditor, tool)
  }
  if (ws.mode === 'read') {
    ws.setMode('edit')
    requestAnimationFrame(execute)
  } else execute()
}
type Props = {
  initial: string
  source: boolean
  line: number
  viewRef: RefObject<EditorView | null>
  previous: RefObject<EditorState | null>
  onChange: (value: string) => void
  onScroll: (line: number, progress: number) => void
}
export function Editor(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const current = useRef(props)
  const reconfiguring = useRef(false)
  current.current = props
  useLayoutEffect(() => {
    const last = props.previous.current
    const resume = last?.doc.toString() === props.initial
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: props.initial,
        extensions: [
          history(),
          drawSelection(),
          markdown({ extensions: [GFM] }),
          EditorView.lineWrapping,
          search({ top: true }),
          resume ? historyField.init(() => last.field(historyField)) : [],
          keymap.of([
            { key: 'Mod-b', run: (v) => format(v, tools[3]) },
            { key: 'Mod-i', run: (v) => format(v, tools[4]) },
            ...markdownKeymap,
            ...historyKeymap,
            ...defaultKeymap,
            indentWithTab,
          ]),
          placeholder(t('从这里开始写作…')),
          props.source ? [lineNumbers(), syntaxHighlighting(defaultHighlightStyle)] : live,
          EditorView.contentAttributes.of({ 'aria-label': t('Markdown 编辑器'), spellcheck: 'false' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) current.current.onChange(u.state.doc.toString())
          }),
          EditorView.domEventHandlers({
            paste: (event, v) => {
              const image = Array.from(event.clipboardData?.files || []).find(
                (f) => f.type === 'image/png',
              )
              if (!image) return false
              void insertImage(v, image)
              return true
            },
            scroll: (_, v) => {
              const e = v.scrollDOM
              current.current.onScroll(
                v.state.doc.lineAt(v.lineBlockAtHeight(e.scrollTop + 12).from).number,
                Math.round((e.scrollTop / Math.max(1, e.scrollHeight - e.clientHeight)) * 100),
              )
            },
          }),
        ],
      }),
    })
    activeEditor = view
    props.viewRef.current = view
    if (reconfiguring.current && resume && last) {
      view.dispatch({ selection: last.selection, scrollIntoView: true })
      view.focus()
    } else toLine(view, props.line)
    reconfiguring.current = true
    return () => {
      props.previous.current = view.state
      activeEditor = null
      props.viewRef.current = null
      view.destroy()
    }
  }, [props.source, language])
  return (
    <div className={'edit-wrap' + (props.source ? ' source' : '')}>
      <div className="editor" ref={host} />
    </div>
  )
}
