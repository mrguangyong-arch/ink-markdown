import { posix } from 'node:path'
import { GFM, parser } from '@lezer/markdown'
import MarkdownIt from 'markdown-it'
import { parent } from '../src/shared'

const markdown = parser.configure(GFM)
const { unescapeAll } = new MarkdownIt().utils
export const pathKey = (name: string) => (process.platform === 'win32' ? name.toLowerCase() : name)

type Link = { start: number; end: number; file: string; absolute: string }
export function localLinks(text: string, doc: string) {
  const links: Link[] = []
  if (!text.includes('[')) return links
  markdown.parse(text).iterate({
    enter(node) {
      if (node.name !== 'URL') return
      const kind = node.node.parent?.name
      if (kind !== 'Link' && kind !== 'Image' && kind !== 'LinkReference') return
      const angle = text[node.from] === '<'
      const start = node.from + Number(angle)
      const url = text.slice(start, node.to - Number(angle))
      const raw = url.split(/[?#]/, 1)[0]
      let file: string
      try {
        file = decodeURIComponent(unescapeAll(raw)).replaceAll('\\', '/')
      } catch {
        return
      }
      if (!file || file.startsWith('/') || file.includes(':')) return
      const absolute = posix.join(parent(doc), file)
      if (absolute === '..' || absolute.startsWith('../')) return
      links.push({ start, end: start + raw.length, file, absolute })
    },
  })
  return links
}

// Keep code blocks, link labels, titles, line endings and untouched URLs byte-for-byte.
export function relink(
  text: string,
  links: Link[],
  doc: string,
  source: string,
  target: string,
  folder: boolean,
  images?: Map<string, string>,
) {
  const old = pathKey(source)
  function remap(file: string) {
    const name = pathKey(file)
    return name === old || (folder && name.startsWith(old + '/'))
      ? target + file.slice(source.length)
      : file
  }
  const after = parent(remap(doc))
  const chunks: string[] = []
  let last = 0
  for (const { start, end, file, absolute } of links) {
    const destination = images?.get(pathKey(absolute)) ?? remap(absolute)
    if (pathKey(posix.join(after, file)) === pathKey(destination)) continue
    const relative = posix.relative('/' + after, '/' + destination) || '.'
    const encoded = relative.replace(/[%\s?#()\[\]<>&]/g, (c) =>
      c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c),
    )
    chunks.push(text.slice(last, start), encoded)
    last = end
  }
  return last ? chunks.join('') + text.slice(last) : text
}
