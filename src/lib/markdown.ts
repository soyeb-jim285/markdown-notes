import MarkdownIt from 'markdown-it'
import deflist from 'markdown-it-deflist'
import { full as emoji } from 'markdown-it-emoji'
import footnote from 'markdown-it-footnote'
import mark from 'markdown-it-mark'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'

export const FIGURES = ['mermaid', 'plot', 'chart'] as const
export type FigureKind = (typeof FIGURES)[number]
export const isFigure = (kind: string): kind is FigureKind => (FIGURES as readonly string[]).includes(kind)

/** One top-level piece of the preview. `line` is where it starts in the source, counted from 0. */
export type Block = { line: number } & ({ kind: 'html'; html: string } | { kind: FigureKind; source: string })
export type Heading = { level: number; text: string; slug: string; line: number }
export type Rendered = { blocks: Block[]; headings: Heading[] }

type Env = { resolve: (title: string) => string | undefined; blockLine: number }

const md = new MarkdownIt({ html: true, linkify: true })
const escape = md.utils.escapeHtml
type Token = ReturnType<typeof md.parse>[number]

md.use(footnote).use(deflist).use(sub).use(sup).use(mark).use(emoji, { shortcuts: {} })
// GitHub links "www." without a scheme. Other bare names stay text: "README.md" is not a website.
md.linkify.add('www.', {
  validate: (text: string, pos: number) => text.slice(pos).match(/^[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#][^\s<]*[^\s<.,:;!?"')\]])?/)?.[0].length ?? 0,
  normalize: (match: { url: string }) => {
    match.url = `http://${match.url}`
  },
})

/* ---- [[Note#Heading|text]] ---- */
md.inline.ruler.before('link', 'wikilink', (state, silent) => {
  const m = /^\[\[([^[\]|#\n]*)(?:#([^[\]|\n]+))?(?:\|([^[\]\n]+))?\]\]/.exec(state.src.slice(state.pos, state.pos + 500))
  if (!m || (!m[1].trim() && !m[2])) return false
  if (!silent) {
    const token = state.push('wikilink', 'a', 0)
    token.meta = { note: m[1].trim(), heading: m[2]?.trim(), text: m[3]?.trim() }
  }
  state.pos += m[0].length
  return true
})
md.renderer.rules.wikilink = (tokens, i, _options, env) => {
  const { note, heading, text } = tokens[i].meta as { note: string; heading?: string; text?: string }
  const id = note ? (env as Env).resolve(note) : undefined
  const label = escape(text ?? (note ? (heading ? `${note} › ${heading}` : note) : heading!))
  const hash = heading ? `#${slugify(heading)}` : ''
  if (note && !id) return `<a class="wikilink dead" href="#" data-new-note="${escape(note)}" title="This note does not exist yet. Click to create it.">${label}</a>`
  return `<a class="wikilink" href="${id ? `/n/${id}${hash}` : hash}">${label}</a>`
}

/* ---- $math$ and $$math$$ ---- */
md.inline.ruler.after('escape', 'math', (state, silent) => {
  if (state.src[state.pos] !== '$') return false
  const m = /^\$\$([^$]+)\$\$|^\$(?!\s)((?:\\.|[^$\\\n])*?[^\s\\]|[^\s\\$])\$(?!\d)/.exec(state.src.slice(state.pos))
  if (!m) return false
  if (!silent) {
    const token = state.push('math', 'span', 0)
    token.content = m[1] ?? m[2]
    token.meta = { display: m[1] !== undefined }
  }
  state.pos += m[0].length
  return true
})
md.block.ruler.before('fence', 'math_block', (state, start, end, silent) => {
  const line = (n: number) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]).trim()
  if (!line(start).startsWith('$$')) return false
  const first = line(start).slice(2)
  let next = start
  let content: string
  if (first.endsWith('$$') && first.length > 2) content = first.slice(0, -2)
  else {
    for (next = start + 1; next < end && !line(next).endsWith('$$'); next++);
    if (next >= end) return false
    content = [first, ...Array.from({ length: next - start - 1 }, (_, i) => line(start + 1 + i)), line(next).slice(0, -2)].join('\n')
  }
  if (silent) return true
  const token = state.push('math', 'div', 0)
  token.block = true
  token.content = content.trim()
  token.meta = { display: true }
  token.map = [start, next + 1]
  state.line = next + 1
  return true
}, { alt: ['paragraph', 'blockquote', 'list'] })
const math = (tex: string, display: boolean) => `<span data-math="${display ? 'block' : 'inline'}">${escape(tex)}</span>`
md.renderer.rules.math = (tokens, i) => math(tokens[i].content, tokens[i].meta!.display as boolean) + (tokens[i].block ? '\n' : '')

/* ---- > [!NOTE] ---- */
const CALLOUTS: Record<string, string> = Object.assign(Object.create(null), {
  note: 'note', info: 'note', todo: 'note', abstract: 'note', summary: 'note',
  tip: 'tip', hint: 'tip', success: 'tip', check: 'tip', done: 'tip',
  important: 'important', question: 'important', example: 'important', faq: 'important', quote: 'note',
  warning: 'warning', attention: 'warning', caution: 'caution', danger: 'caution', error: 'caution', bug: 'caution', failure: 'caution',
})
md.core.ruler.before('inline', 'callouts', (state) => {
  const { tokens } = state
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== 'blockquote_open' || tokens[i + 2]?.type !== 'inline') continue
    const inline = tokens[i + 2]
    const m = /^\[!([A-Za-z]+)\][+-]?[ \t]*(.*)(?:\n|$)/.exec(inline.content)
    const look = m && CALLOUTS[m[1].toLowerCase()]
    if (!m || !look) continue
    tokens[i].attrJoin('class', `callout callout-${look}`)
    const open = new state.Token('callout_title_open', 'p', 1)
    open.attrSet('class', 'callout-title')
    const title = new state.Token('inline', '', 0)
    title.content = m[2] || m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()
    title.children = []
    const close = new state.Token('callout_title_close', 'p', -1)
    for (const token of [open, close]) token.block = true
    inline.content = inline.content.slice(m[0].length)
    tokens.splice(i + 1, inline.content ? 0 : 3, open, title, close)
  }
})

/* ---- - [ ] tasks ---- */
md.core.ruler.after('inline', 'tasks', (state) => {
  const { tokens } = state
  for (let i = 2; i < tokens.length; i++) {
    const [item, inline] = [tokens[i - 2], tokens[i]]
    const first = inline.children?.[0]
    if (item.type !== 'list_item_open' || inline.type !== 'inline' || first?.type !== 'text') continue
    const m = /^\[([ xX])\](?:\s|$)/.exec(first.content)
    if (!m) continue
    first.content = first.content.slice(m[0].length)
    const box = new state.Token('task', 'input', 0)
    box.meta = { line: inline.map![0], checked: m[1] !== ' ', label: inline.content.slice(4, 104) }
    inline.children!.unshift(box)
    item.attrJoin('class', 'task')
  }
})
md.renderer.rules.task = (tokens, i, _options, env) => {
  const { line, checked, label } = tokens[i].meta as { line: number; checked: boolean; label: string }
  // The line is relative to the block, so that text added above does not change this HTML.
  return `<input type="checkbox" data-task="${line - (env as Env).blockLine}" aria-label="${escape(label)}"${checked ? ' checked' : ''}> `
}

/* ---- headings with an address ---- */
export const slugify = (text: string) => text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/g, '-') || 'section'
md.core.ruler.push('headings', (state) => {
  const used = new Set<string>()
  const headings: Heading[] = []
  state.tokens.forEach((token, i) => {
    if (token.type !== 'heading_open') return
    const text = plainText(state.tokens[i + 1].children ?? [])
    const base = slugify(text)
    let slug = base
    for (let n = 1; used.has(slug); n++) slug = `${base}-${n}`
    used.add(slug)
    // Not an id: names such as "images" would be dropped by the sanitizer.
    token.attrSet('data-slug', slug)
    token.meta = { slug }
    headings.push({ level: Number(token.tag[1]), text, slug, line: token.map![0] })
  })
  state.env.headings = headings
})
const plainText = (tokens: Token[]): string =>
  tokens.map((t) => (t.type === 'wikilink' ? (t.meta!.text ?? t.meta!.note) : t.children ? plainText(t.children) : t.type === 'softbreak' ? ' ' : t.type.startsWith('html') || t.type === 'footnote_ref' ? '' : t.content)).join('')
md.renderer.rules.heading_close = (tokens, i) => {
  let open = i
  while (tokens[open].type !== 'heading_open') open--
  return ` <a class="heading-link" href="#${escape(tokens[open].meta!.slug as string)}" aria-label="Link to this section">#</a></${tokens[i].tag}>\n`
}

/* ---- code and tables ---- */
md.renderer.rules.fence = (tokens, i) => {
  const { content, info } = tokens[i]
  const language = info.trim().split(/\s+/)[0].toLowerCase()
  if (isFigure(language)) return `<div data-figure="${language}">${escape(content)}</div>\n`
  if (language === 'math') return math(content.trim(), true)
  return `<pre data-language="${escape(language)}"><code>${escape(content)}</code></pre>\n`
}
md.renderer.rules.code_block = (tokens, i) => `<pre data-language=""><code>${escape(tokens[i].content)}</code></pre>\n`
md.renderer.rules.table_open = () => '<div class="table-wrap" tabindex="0" role="group" aria-label="Table"><table>\n'
md.renderer.rules.table_close = () => '</table></div>\n'
// Inline styles are removed later, so alignment becomes an attribute.
for (const rule of ['th_open', 'td_open']) {
  md.renderer.rules[rule] = (tokens, i) => {
    const align = String(tokens[i].attrGet('style') ?? '').replace('text-align:', '')
    return `<${tokens[i].tag}${align ? ` align="${align}"` : ''}>`
  }
}

/* ---- front matter ---- */
function frontMatter(source: string): { html: string; lines: number } | null {
  const m = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(source)
  if (!m || !/^[\w-]+\s*:/m.test(m[1])) return null
  // ponytail: shows "key: value" lines as they are. Nested YAML stays plain text; add a YAML parser if values are ever used.
  const rows = m[1].split('\n').reduce<[string, string][]>((all, line) => {
    const pair = /^([\w-][\w -]*?)\s*:\s*(.*)$/.exec(line)
    if (pair) all.push([pair[1], pair[2].replace(/^(["'])(.*)\1$/, '$2').replace(/^\[(.*)\]$/, '$1')])
    else if (all.length) all[all.length - 1][1] += (all[all.length - 1][1] ? ', ' : '') + line.trim().replace(/^- /, '')
    return all
  }, [])
  return { html: `<dl class="properties">${rows.map(([k, v]) => `<dt>${escape(k)}</dt><dd>${escape(v)}</dd>`).join('')}</dl>`, lines: m[0].split('\n').length - 1 }
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
/** How many HTML elements a raw piece leaves open (or closes, if negative). */
function openElements(html: string) {
  let open = 0
  for (const [, slash, name, self] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-z][\w-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*?(\/?)>/gi)) {
    if (!VOID.has(name.toLowerCase()) && !self) open += slash ? -1 : 1
  }
  return open
}

/** Turns a note into independent blocks, so that only blocks whose text changed are drawn again. */
export function render(source: string, resolve: Env['resolve']): Rendered {
  const text = source.replace(/\r\n?/g, '\n')
  const front = frontMatter(text)
  const skipped = front?.lines ?? 0
  const env = { resolve, blockLine: 0, headings: [] as Heading[] }
  const tokens = md.parse(skipped ? text.split('\n').slice(skipped).join('\n') : text, env)
  const blocks: Block[] = front ? [{ kind: 'html', html: front.html, line: 0 }] : []

  for (let start = 0; start < tokens.length; ) {
    let end = start
    let depth = 0
    let open = 0 // <details> and the like may stay open over several Markdown blocks
    do {
      const token = tokens[end++]
      depth += token.nesting
      if (token.type === 'html_block') open = Math.max(0, open + openElements(token.content))
    } while (end < tokens.length && (depth > 0 || open > 0))
    const first = tokens[start]
    const line = first.map?.[0] ?? env.blockLine
    env.blockLine = line
    const language = first.type === 'fence' ? first.info.trim().split(/\s+/)[0].toLowerCase() : ''
    if (isFigure(language)) blocks.push({ kind: language, source: first.content, line: line + skipped })
    else blocks.push({ kind: 'html', html: md.renderer.render(tokens.slice(start, end), md.options, env), line: line + skipped })
    start = end
  }
  return { blocks, headings: env.headings.map((h) => ({ ...h, line: h.line + skipped })) }
}

/**
 * Gives each new block the key of the old block it came from: first equal blocks, then, in order,
 * the leftovers of the same kind. An edited diagram keeps its key, and with it its zoom and last
 * good picture.
 */
export function matchKeys(before: { key: number; block: Block }[], after: Block[]): { key: number; block: Block }[] {
  const text = (b: Block) => b.kind + (b.kind === 'html' ? b.html : b.source)
  const pools = new Map<string, number[]>()
  const put = (id: string, key: number) => pools.set(id, [...(pools.get(id) ?? []), key])
  for (const { key, block } of before) put(text(block), key)
  const keys = after.map((block) => pools.get(text(block))?.shift())
  const taken = new Set(keys)
  pools.clear()
  for (const { key, block } of before) if (!taken.has(key)) put(block.kind, key)
  return after.map((block, i) => ({ key: keys[i] ?? pools.get(block.kind)?.shift() ?? nextKey++, block }))
}
let nextKey = 1
