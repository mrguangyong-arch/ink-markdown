import { language } from './i18n'
import { waitForRendering } from './diagrams'
import { slug } from './render'
import { ws } from './workspace'
import typography from './typography.css?raw'
import mathCSS from 'katex/dist/katex.min.css?raw'
import mathLicense from 'katex/LICENSE?raw'
import textLicense from '@fontsource/open-sans/LICENSE?raw'

// Resolve the installed font files at build time. The exported document never needs file access.
const fontFiles = import.meta.glob<string>(
  [
    '../node_modules/katex/dist/fonts/*.woff2',
    '../node_modules/@fontsource/open-sans/files/open-sans-latin{,-ext}-{400,700}-{normal,italic}.woff2',
  ],
  { eager: true, query: '?inline', import: 'default' },
)
const textFaces = import.meta.glob<string>(
  '../node_modules/@fontsource/open-sans/latin{,-ext}-{400,700}{,-italic}.css',
  { eager: true, query: '?raw', import: 'default' },
)

function styles(article: HTMLElement) {
  const fonts = new Map(Object.entries(fontFiles).map(([file, url]) => [file.split('/').pop(), url]))
  const math = article.querySelector('.katex') ? '/* ' + mathLicense + ' */\n' + mathCSS : ''
  const css = Object.values(textFaces).join('\n') + math
  const embedded = css.replace(/src:\s*url\([^)]*\/([^/)]+\.woff2)\)[^;}]+/g, (_, name: string) => {
    const url = fonts.get(name)
    if (!url) throw new Error('Missing font: ' + name)
    return 'src:url("' + url + '") format("woff2")'
  })
  const theme = getComputedStyle(document.querySelector('.app')!)
  const vars = [
    'base',
    'body',
    'ink',
    'font-size',
    'paper',
    'reader',
    'mono',
    'accent',
    'muted',
    'edge',
    'line',
    'quote-border',
    'soft',
    'code',
    'code-border',
    'danger',
  ]
    .map((k) => '--' + k + ':' + theme.getPropertyValue('--' + k))
    .join(';')
  return (
    '/* ' +
    textLicense +
    ' */\n' +
    embedded +
    '\n*{box-sizing:border-box}body{margin:0;background:var(--base)}.app{' +
    vars +
    '}\n' +
    typography +
    '\n.task input{cursor:default}@media screen and (max-width:520px){.prose{padding:18px}}'
  )
}

async function embedImages(article: HTMLElement) {
  const images = new Map<string, string>()
  let missing = 0
  for (const image of article.querySelectorAll<HTMLImageElement>('img[src^="moye://image/"]')) {
    const file = decodeURIComponent(new URL(image.src).pathname.slice(1))
    let url = images.get(file)
    if (!url) {
      try {
        const data = await window.moye.imageBytes(file)
        const type = file.split('.').pop()!.toLowerCase().replace(/^jpg$/, 'jpeg')
        // Electron provides the native encoder ahead of the project's ES2023 type library.
        const bytes = data as Uint8Array & { toBase64(): string }
        url = 'data:image/' + type + ';base64,' + bytes.toBase64()
        images.set(file, url)
      } catch {
        missing++
        const placeholder = document.createElement('span')
        placeholder.className = 'image-placeholder'
        placeholder.textContent =
          image.alt + (language === 'en' ? ' (image unavailable)' : '（图片不可用）')
        image.replaceWith(placeholder)
        continue
      }
    }
    image.src = url
  }
  return missing
}

export async function exportHTML(): Promise<void> {
  const file = ws.current
  await new Promise((resolve) => requestAnimationFrame(resolve))
  await waitForRendering()
  const output = document.implementation.createHTMLDocument(ws.title)
  output.documentElement.lang = language
  output.head.innerHTML =
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'\">"
  output.title = ws.title
  output.body.className = 'app ' + ws.prefs.theme
  const article =
    (document.querySelector('article.prose')?.cloneNode(true) as HTMLElement) ||
    output.createElement('article')
  output.body.append(article)
  for (const el of article.querySelectorAll('.code-bar,code[hidden]')) el.remove()
  for (const box of article.querySelectorAll('input')) box.disabled = true
  for (const link of article.querySelectorAll('a')) {
    const href = link.getAttribute('href') || ''
    if (href.startsWith('#')) {
      try {
        link.setAttribute('href', '#sec-' + slug(decodeURIComponent(href.slice(1))))
      } catch {
        link.removeAttribute('href')
      }
    } else if (!/^https?:\/\//i.test(href)) link.removeAttribute('href')
    else link.rel = 'noreferrer noopener'
  }
  const style = output.createElement('style')
  style.textContent = styles(article)
  output.head.append(style)
  const missing = await embedImages(article)
  const html = '<!doctype html>\n' + output.documentElement.outerHTML
  if (await window.moye.html(file, html)) {
    if (missing)
      ws.say(language === 'en' ? 'HTML exported with missing images' : 'HTML 已导出，部分图片不可用')
    else ws.say(language === 'en' ? 'HTML exported' : 'HTML 已导出')
  }
}
