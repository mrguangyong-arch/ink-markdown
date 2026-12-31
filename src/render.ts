import { t as tr } from './i18n'
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/common'
import { parent } from './shared'
import { math } from './math'

export type Heading = { id: string; text: string; level: number; line: number }
export function relativePath(doc: string, href: string) {
  let file: string
  try {
    file = decodeURIComponent(href.split(/[?#]/)[0]).replaceAll('\\', '/')
  } catch {
    return null
  }
  if (!file || file.includes(':') || file.startsWith('/')) return null
  const parts = parent(doc).split('/').filter(Boolean)
  for (const item of file.split('/')) {
    if (!item || item === '.') continue
    if (item === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(item)
  }
  return parts.join('/')
}
const md = new MarkdownIt({ html: false, linkify: true, breaks: false, typographer: false })
md.use(math)
const esc = md.utils.escapeHtml
md.renderer.rules.image = (tokens, i, _opts, env) => {
  const t = tokens[i]
  const file = relativePath(String(env?.path), String(t.attrGet('src') || ''))
  const alt = esc(t.content || tr('图片'))
  if (!file)
    return '<span class="image-placeholder">〔' + alt + ' · ' + tr('外部图片已阻止') + '〕</span>'
  const src = 'moye://image/' + file.split('/').map(encodeURIComponent).join('/')
  return '<img src="' + esc(src) + '" alt="' + alt + '" draggable="false">'
}
md.renderer.rules.fence = (tokens, i) => {
  const token = tokens[i]
  const lang = token.info.trim().split(/\s+/)[0].toLowerCase()
  const code =
    lang && hljs.getLanguage(lang)
      ? hljs.highlight(token.content, { language: lang, ignoreIllegals: true }).value
      : esc(token.content)
  return (
    (lang === 'mermaid' ? '<pre data-mermaid' : '<pre') +
    ' data-line="' +
    ((token.map?.[0] || 0) + 1) +
    '"><span class="code-bar"><span>' +
    esc(lang || 'text') +
    '</span><button type="button" data-copy>' +
    tr('复制代码') +
    '</button></span><code class="hljs">' +
    code +
    '</code></pre>'
  )
}
export const slug = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
export function renderMarkdown(text: string, path: string, outlineOnly = false) {
  const env = { path }
  const tokens = md.parse(text, env)
  const headings: Heading[] = []
  const ids = new Set<string>()
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.map && token.nesting === 1) token.attrSet('data-line', String(token.map[0] + 1))
    if (token.type === 'heading_open') {
      const title =
        tokens[i + 1].children
          ?.filter((c) => ['text', 'code_inline', 'math_inline', 'image'].includes(c.type))
          .map((c) => c.content)
          .join('') || tokens[i + 1].content
      const base = slug(title) || 'heading'
      let id = base,
        index = 1
      while (ids.has(id)) id = base + '-' + index++
      ids.add(id)
      token.attrSet('id', 'sec-' + id)
      headings.push({
        id,
        text: title,
        level: Number(token.tag.slice(1)),
        line: (token.map?.[0] || 0) + 1,
      })
    }
    if (
      token.type === 'inline' &&
      tokens[i - 2]?.type === 'list_item_open' &&
      token.children?.[0]?.type === 'text'
    ) {
      const first = token.children[0],
        match = first.content.match(/^\[([ xX])\]\s+/)
      if (!match) continue
      const checked = match[1] !== ' '
      tokens[i - 2].attrSet('class', checked ? 'task done' : 'task')
      const box = new MarkdownIt.Token('html_inline', '', 0)
      box.content =
        '<input type="checkbox" aria-label="' +
        tr('标记任务') +
        '" data-task="' +
        (token.map?.[0] || 0) +
        '" ' +
        (checked ? 'checked' : '') +
        '>'
      first.content = first.content.slice(match[0].length)
      token.children.unshift(box)
    }
  }
  if (outlineOnly) return { html: '', headings }
  const html = md.renderer.render(tokens, md.options, env)
  return { html, headings }
}
export function stats(text: string) {
  const plain = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  const count =
    plain.match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{Script=Latin}\d_]+|[\p{L}]/gu,
    )?.length || 0
  return { count, minutes: Math.ceil(count / 330) }
}
