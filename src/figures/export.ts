import fontUrl from '@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2?url'
import { downloadBlob } from '@/lib/download'

const base64 = async (url: string) => {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

/** A file that looks the same without this app: it carries its font, size and background. */
async function standalone(svg: SVGSVGElement, paper: string) {
  const copy = svg.cloneNode(true) as SVGSVGElement
  // A zoomed diagram is saved whole. A plot is saved as shown.
  const [width, height] = (svg.dataset.whole ?? `${svg.clientWidth} ${svg.clientHeight}`).split(' ').map(Number)
  if (svg.dataset.whole) copy.setAttribute('viewBox', `0 0 ${width} ${height}`)
  copy.querySelectorAll('[data-hover]').forEach((e) => e.remove())
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  copy.removeAttribute('class')
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = `@font-face{font-family:'Schibsted Grotesk Variable';font-weight:400 900;src:url(data:font/woff2;base64,${await base64(fontUrl)})}`
  const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  for (const [name, value] of Object.entries({ width: '100%', height: '100%', fill: paper })) background.setAttribute(name, value)
  copy.prepend(style, background)
  return { text: new XMLSerializer().serializeToString(copy), width, height }
}

export async function saveSvg(svg: SVGSVGElement, paper: string, name: string) {
  downloadBlob(new Blob([(await standalone(svg, paper)).text], { type: 'image/svg+xml' }), `${name}.svg`)
}

export async function savePng(svg: SVGSVGElement, paper: string, name: string) {
  const { text, width, height } = await standalone(svg, paper)
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`
  await image.decode()
  const scale = Math.min(3, 8000 / Math.max(width, height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * scale), height: Math.round(height * scale) })
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  if (!blob) throw new Error('The browser could not draw the image.')
  downloadBlob(blob, `${name}.png`)
}
