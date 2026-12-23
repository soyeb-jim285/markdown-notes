import DOMPurify from 'dompurify'

const isLocal = (url: string) => /^data:image\/(png|jpeg|gif|webp|avif);/i.test(url) || URL.parse(url, location.href)?.origin === location.origin

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  // Nothing in a note may load from another site: that would tell the site when the note is read.
  for (const name of ['src', 'srcset', 'poster', 'background', 'xlink:href']) {
    const url = node.getAttribute(name)
    if (url === null || (name !== 'srcset' && isLocal(url))) continue
    if (name === 'src' && node.tagName === 'IMG') node.setAttribute('data-external', url)
    node.removeAttribute(name)
  }
  const href = node.getAttribute('href')
  if (href === null) return
  if (node.tagName.toLowerCase() !== 'a') {
    if (!href.startsWith('#')) node.removeAttribute('href')
  } else if (URL.parse(href, location.href)?.origin !== location.origin) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

let cache = new Map<string, string>()
/** Cleans the HTML of a preview block. Styles go too: with them a note could draw over the app. */
export function sanitizeHtml(html: string): string {
  let clean = cache.get(html)
  if (clean === undefined) {
    clean = DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'option', 'dialog'],
      FORBID_ATTR: ['style', 'popover', 'popovertarget', 'autofocus', 'contenteditable', 'usemap', 'ismap'],
      ADD_ATTR: ['target'],
    })
    if (cache.size > 5000) cache = new Map()
    cache.set(html, clean)
  }
  return clean
}

/** Mermaid escapes its own output. This is the second lock, and it sets the size in pixels. */
export function sanitizeSvg(svg: string, width: number, height: number): string {
  const root = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['style', 'foreignObject'], ADD_ATTR: ['target'], RETURN_DOM_FRAGMENT: true })?.firstElementChild
  if (!root) return ''
  root.setAttribute('width', String(width))
  root.setAttribute('height', String(height))
  root.removeAttribute('style')
  return root.outerHTML
}
