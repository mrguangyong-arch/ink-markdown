import { language } from './i18n'

let current = Promise.resolve()
export const waitForRendering = () => current

export function renderDiagrams(article: HTMLElement) {
  current = draw(article)
}

async function draw(article: HTMLElement) {
  const blocks = article.querySelectorAll<HTMLElement>('pre[data-mermaid]')
  if (!blocks.length) return
  const mermaid = await import('mermaid').then((m) => m.default).catch(() => null)
  if (!mermaid) return
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'stricter',
    imageLabels: false,
    maxTextSize: 50000,
    maxEdges: 500,
  })
  for (const block of blocks) {
    if (!block.isConnected) return
    const code = block.querySelector('code')!
    const source = code.textContent || ''
    try {
      const { svg } = await mermaid.render('diagram', source)
      // The SVG is an inert image. Never append diagram markup or event handlers to the page.
      const image = new Image()
      image.alt = source.trim()
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await image.decode()
      if (!block.isConnected) return
      const width = Number(svg.match(/viewBox="0 0 ([\d.]+)/)?.[1])
      if (width > 0) image.width = Math.ceil(width)
      block.append(image)
      code.hidden = true
      block.classList.add('diagram')
    } catch {
      const notice = document.createElement('span')
      notice.className = 'diagram-error'
      notice.textContent =
        language === 'en'
          ? 'Unable to render Mermaid. Showing source.'
          : 'Mermaid 图表未能渲染，已显示源码。'
      block.prepend(notice)
    }
  }
}
