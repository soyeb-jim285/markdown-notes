import { memo, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Figure } from '@/figures'
import { isFigure, type FigureKind } from '@/lib/markdown'
import { sanitizeHtml } from '@/lib/sanitize'

let math: typeof import('@/lib/math') | undefined
let code: typeof import('@/lib/highlight') | undefined

type Nested = { element: Element; kind: FigureKind; source: string }

/** Fills in what plain HTML cannot carry. `again` runs when a library has arrived. */
function enhance(root: HTMLElement, again: () => void): Nested[] {
  const formulas = root.querySelectorAll<HTMLElement>('[data-math]')
  if (formulas.length && !math) void import('@/lib/math').then((m) => ((math = m), again()), () => {})
  for (const element of math ? formulas : []) {
    const tex = element.textContent ?? ''
    const result = math!.mathHtml(tex, element.dataset.math === 'block')
    if ('html' in result) element.innerHTML = result.html
    else {
      element.classList.add('math-error')
      element.title = result.error
      const reason = document.createElement('small')
      reason.textContent = result.error
      element.append(reason)
    }
  }

  const blocks = root.querySelectorAll<HTMLElement>('pre[data-language]')
  if (blocks.length && !code) void import('@/lib/highlight').then((m) => ((code = m), again()), () => {})
  for (const pre of blocks) {
    const inner = pre.querySelector('code')
    const html = code?.highlight(inner?.textContent ?? '', pre.dataset.language!)
    if (inner && html) inner.innerHTML = html
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'copy-code', textContent: 'Copy' })
    button.dataset.copy = ''
    button.setAttribute('aria-label', 'Copy this code')
    const frame = Object.assign(document.createElement('div'), { className: 'code-block' })
    frame.dataset.language = pre.dataset.language
    pre.tabIndex = 0
    pre.replaceWith(frame)
    frame.append(pre, button)
  }

  for (const image of root.querySelectorAll<HTMLImageElement>('img')) {
    const { external } = image.dataset
    if (!external) {
      image.loading = 'lazy'
      // An image inside a link keeps the link.
      if (!image.closest('a')) {
        image.tabIndex = 0
        image.role = 'button'
        image.dataset.zoom = ''
        image.title ||= 'Click to fill the window'
      }
      continue
    }
    const link = Object.assign(document.createElement('a'), { className: 'external-image', target: '_blank', rel: 'noopener noreferrer', textContent: `${image.alt || 'Image'} (on ${URL.parse(external)?.host ?? 'another site'})` })
    if (/^https?:/i.test(external)) link.href = external
    link.title = 'Images from other sites are not loaded. Click to open it there.'
    image.replaceWith(link)
  }

  return [...root.querySelectorAll('[data-figure]')].flatMap((element) => {
    const kind = element.getAttribute('data-figure')!
    const source = element.textContent ?? ''
    element.textContent = ''
    return isFigure(kind) ? [{ element, kind, source }] : []
  })
}

export const HtmlBlock = memo(function HtmlBlock({ html }: { html: string }) {
  const root = useRef<HTMLDivElement>(null)
  const [nested, setNested] = useState<Nested[]>([])
  const [arrived, again] = useReducer((n: number) => n + 1, 0)
  useLayoutEffect(() => {
    let current = true
    root.current!.innerHTML = sanitizeHtml(html)
    setNested(enhance(root.current!, () => current && again()))
    return () => void (current = false)
  }, [html, arrived])
  return (
    <>
      <div ref={root} />
      {nested.map((n, i) => createPortal(<Figure kind={n.kind} source={n.source} />, n.element, String(i)))}
    </>
  )
})
