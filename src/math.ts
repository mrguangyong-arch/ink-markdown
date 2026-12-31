import type { MarkdownIt } from 'markdown-it'
import { renderToString } from 'katex'

// Parse before emphasis, links and escapes so TeX sees the original backslashes and underscores.
export function math(md: MarkdownIt) {
  md.inline.ruler.before('escape', 'math_inline', (state, silent) => {
    const { src, pos, posMax } = state
    if (src[pos] !== '$' || src[pos - 1] === '$' || /[\s$]/.test(src[pos + 1])) return false
    for (let end = pos + 1; end < posMax; end++) {
      if (src[end] === '\n') return false
      if (src[end] === '\\') {
        end++
        continue
      }
      if (src[end] !== '$') continue
      // A closing dollar cannot follow a space or precede a digit (e.g. "$5 and $10").
      if (/\s/.test(src[end - 1]) || /[\d$]/.test(src[end + 1])) return false
      if (!silent) state.push('math_inline', '', 0).content = src.slice(pos + 1, end)
      state.pos = end + 1
      return true
    }
    return false
  })
  md.block.ruler.before(
    'fence',
    'math_block',
    (state, start, end, silent) => {
      const line = (n: number) =>
        state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]).trimEnd()
      if (!state.src.startsWith('$$', state.bMarks[start] + state.tShift[start])) return false
      const first = line(start)
      let last = start
      if (first === '$$' || !first.endsWith('$$')) {
        while (++last < end) {
          if (state.sCount[last] < state.blkIndent || state.isEmpty(last)) return false
          const next = line(last)
          if (next !== '$$' && /^(?:\$\$|#{1,6}\s|\x60{3,}|~{3,})/.test(next)) return false
          if (next.endsWith('$$')) break
        }
        if (last === end) return false
      }
      if (silent) return true
      const token = state.push('math_block', '', 0)
      token.content = state
        .getLines(start, last + 1, state.blkIndent, false)
        .trim()
        .slice(2, -2)
      state.line = last + 1
      token.map = [start, state.line]
      return true
    },
    { alt: ['paragraph'] },
  )
  function render(formula: string, displayMode: boolean) {
    try {
      if (formula.length > 16384) throw new Error()
      return renderToString(formula, {
        displayMode,
        trust: false,
        maxExpand: 500,
        maxSize: 25,
        throwOnError: true,
        strict: 'ignore',
      })
    } catch {
      const marker = displayMode ? '$$' : '$'
      return '<code>' + marker + md.utils.escapeHtml(formula) + marker + '</code>'
    }
  }
  md.renderer.rules.math_inline = (tokens, i) => render(tokens[i].content, false)
  md.renderer.rules.math_block = (tokens, i) => {
    const token = tokens[i]
    return (
      '<div class="math-block" data-line="' +
      ((token.map?.[0] || 0) + 1) +
      '">' +
      render(token.content, true) +
      '</div>\n'
    )
  }
}
