import type { ReactNode } from 'react'
import { FONT, type Colors } from './colors'

const context = document.createElement('canvas').getContext('2d')!
export function textWidth(text: string, size = 12, weight = 400) {
  context.font = `${weight} ${size}px ${FONT}`
  return context.measureText(text).width
}
export function shorten(text: string, width: number, size = 12) {
  if (textWidth(text, size) <= width) return text
  let end = text.length
  while (end > 1 && textWidth(`${text.slice(0, end)}…`, size) > width) end--
  return `${text.slice(0, end).trimEnd()}…`
}

/** Title and legend above a plot or chart. They are part of the SVG, so that a saved picture has them. */
export function layoutHeader(title: string | undefined, items: { label: string; color: string; dot?: boolean }[], width: number, colors: Colors): { height: number; node: ReactNode } {
  let [x, y] = [14, title ? 44 : 22]
  const legend = items.map((item) => {
    const label = shorten(item.label, width - 50)
    const w = textWidth(label) + 34
    if (x > 14 && x + w > width) [x, y] = [14, y + 18]
    const at = [x, y]
    x += w
    return { ...item, label, x: at[0], y: at[1] }
  })
  const height = (items.length ? y : title ? 26 : 0) + 12
  return {
    height,
    node: (
      <g fontFamily={FONT}>
        {title && <text x={14} y={24} fontSize={14} fontWeight={650} fill={colors.ink}>{shorten(title, width - 28, 14)}</text>}
        {legend.map((l, i) => (
          <g key={i}>
            {l.dot ? <circle cx={l.x + 6} cy={l.y - 4} r={4} fill={l.color} /> : <line x1={l.x} x2={l.x + 13} y1={l.y - 4} y2={l.y - 4} stroke={l.color} strokeWidth={3} strokeLinecap="round" />}
            <text x={l.x + 19} y={l.y} fontSize={12} fill={colors.ink}>{l.label}</text>
          </g>
        ))}
      </g>
    ),
  }
}

/** The box with values next to the pointer. HTML, so it is not part of a saved picture. */
export function Readout({ x, y, size, title, rows }: { x: number; y: number; size: { w: number; h: number }; title: string; rows: { color: string; label: string; value: string }[] }) {
  return (
    <div
      className="figure-readout pointer-events-none absolute z-10 max-w-60 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
      style={{ left: x < size.w / 2 ? x + 14 : undefined, right: x < size.w / 2 ? undefined : size.w - x + 14, top: Math.min(y, size.h - 40 - rows.length * 18) }}
    >
      <p className="font-medium tabular-nums">{title}</p>
      {rows.map((row, i) => (
        <p key={i} className="flex items-center gap-1.5">
          <span className="h-0.5 w-2.5 shrink-0 rounded-full" style={{ background: row.color }} />
          <span className="truncate text-muted-foreground">{row.label}</span>
          <span className="ml-auto pl-2 font-medium tabular-nums">{row.value}</span>
        </p>
      ))}
    </div>
  )
}
