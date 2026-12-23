import katex from 'katex'
import 'katex/contrib/mhchem'
import 'katex/dist/katex.min.css'

const cache = new Map<string, string>()
export function mathHtml(tex: string, display: boolean): { html: string } | { error: string } {
  const key = `${display}${tex}`
  let html = cache.get(key)
  if (html === undefined) {
    try {
      html = katex.renderToString(tex.slice(0, 10_000), { displayMode: display, trust: false, strict: 'ignore', maxSize: 40, maxExpand: 1000 })
    } catch (error) {
      return { error: error instanceof Error ? error.message.replace(/^KaTeX parse error: /, '') : String(error) }
    }
    if (cache.size > 2000) cache.clear()
    cache.set(key, html)
  }
  return { html }
}
