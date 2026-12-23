import mermaid from 'mermaid'
import { useEffect, useState } from 'react'
import { sanitizeSvg } from '@/lib/sanitize'
import { FONT, useColors, type Colors } from './colors'
import { FigureFrame, type Size, type View } from './frame'

type Picture = { svg: string; w: number; h: number; type: string }

const numbered = (name: string, from: number, colors: string[], to = colors.length) => Object.fromEntries(Array.from({ length: to }, (_, i) => [`${name}${i + from}`, colors[i % colors.length]]))
const config = (c: Colors, dark: boolean) => ({
  startOnLoad: false,
  securityLevel: 'strict' as const,
  theme: 'base' as const,
  fontFamily: FONT,
  output: { cssVariables: false, dataAst: false },
  // As wide as the text column. The default of 1200 px makes the labels tiny.
  gantt: { useWidth: 680 },
  themeVariables: {
    darkMode: dark, fontFamily: FONT, background: c.paper, primaryColor: c.node, primaryTextColor: c.ink, primaryBorderColor: c.nodeLine, lineColor: c.nodeLine, textColor: c.ink, titleColor: c.ink,
    secondaryColor: c.tints[0], secondaryTextColor: c.ink, tertiaryColor: c.paper, tertiaryTextColor: c.ink, clusterBkg: c.paper, clusterBorder: c.axis, edgeLabelBackground: c.paper,
    sequenceNumberColor: c.paper, noteBkgColor: c.note, noteTextColor: c.ink, noteBorderColor: c.axis, activationBkgColor: c.tints[0], gridColor: c.line, sectionBkgColor: c.node, altSectionBkgColor: c.paper, taskBkgColor: c.tints[0], taskBorderColor: c.series[0], taskTextColor: c.ink, doneTaskBkgColor: c.node, doneTaskBorderColor: c.axis, activeTaskBkgColor: c.tints[2], activeTaskBorderColor: c.series[2], critBkgColor: c.tints[7], critBorderColor: c.series[7],
    ...numbered('cScale', 0, c.tints, 12), ...numbered('cScaleLabel', 0, [c.ink], 12), ...numbered('cScaleInv', 0, [c.nodeLine], 12), ...numbered('pie', 1, c.series, 12), pieStrokeColor: c.paper, pieOuterStrokeColor: c.paper, pieSectionTextColor: dark ? '#0b110f' : c.ink,
    ...numbered('git', 0, c.series), ...numbered('gitBranchLabel', 0, ['#ffffff']), ...numbered('fillType', 0, c.tints),
    quadrant1Fill: c.tints[2], quadrant2Fill: c.node, quadrant3Fill: c.paper, quadrant4Fill: c.node,
    xyChart: { plotColorPalette: c.series.join(','), backgroundColor: c.paper },
  },
})

const cache = new Map<string, Promise<Picture>>()
let count = 0
function draw(source: string, colors: Colors, dark: boolean) {
  const key = `${dark}\n${source}`
  let picture = cache.get(key)
  if (!picture) {
    picture = document.fonts.load(`16px ${FONT}`).then(async () => {
      const { svg, width, height, diagramType } = await mermaid.render(`diagram-${count++}`, source, { config: config(colors, dark) })
      return { svg: sanitizeSvg(svg, width, height), w: width, h: height, type: diagramType.replace(/-?v2$|Diagram$/, '') }
    })
    cache.set(key, picture)
    if (cache.size > 100) cache.delete(cache.keys().next().value!)
  }
  return picture
}

/** The scale and place at which the whole picture is in the frame. */
function rest({ w, h }: Picture, size: Size, max: number) {
  const scale = Math.min(max, (size.w - 32) / w, (size.h - 32) / h)
  return { scale, x: (size.w - w * scale) / 2, y: (size.h - h * scale) / 2 }
}

export default function Mermaid({ source }: { source: string }) {
  const colors = useColors()
  const [state, setState] = useState<{ picture?: Picture; error?: string }>({})
  useEffect(() => {
    let current = true
    draw(source, colors, document.documentElement.classList.contains('dark')).then(
      (picture) => current && setState({ picture }),
      (error: Error) => current && setState((old) => ({ ...old, error: error.message })),
    )
    return () => void (current = false)
  }, [source, colors])

  const { picture, error } = state
  return (
    <FigureFrame
      name="Diagram"
      label={picture ? `Diagram, ${picture.type}` : 'Diagram'}
      source={source}
      error={error}
      height={(width) => (picture ? Math.max(140, Math.min(560, picture.h * Math.min(1, (width - 32) / picture.w) + 32)) : 160)}
      zoom={[0.3, 40]}
      bounded
      fit={picture && ((_, size) => {
        const home = rest(picture, size, 1)
        const all = rest(picture, size, 8)
        const s = all.scale / home.scale
        return { sx: s, sy: s, x: all.x - home.x * s, y: all.y - home.y * s }
      })}
      draw={picture && ((view: View, size: Size) => {
        const home = rest(picture, size, 1)
        // The view box moves, not a CSS transform: the browser draws the shapes again at every zoom, so they stay sharp.
        const scale = home.scale * view.sx
        const [x, y] = [home.x * view.sx + view.x, home.y * view.sy + view.y]
        return (
          <svg width={size.w} height={size.h} viewBox={`${-x / scale} ${-y / scale} ${size.w / scale} ${size.h / scale}`} data-whole={`${picture.w} ${picture.h}`} fontFamily={FONT} dangerouslySetInnerHTML={{ __html: picture.svg }} />
        )
      })}
    />
  )
}
