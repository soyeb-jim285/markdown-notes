import { useMemo, useState, type PointerEvent, type ReactNode } from 'react'
import { ChartError, parseChart, type Chart } from '@/lib/chart'
import { formatNumber, ticks, type Range } from '@/lib/plot'
import { FONT, useColors, type Colors } from './colors'
import { FigureFrame, type Size, type View } from './frame'
import { layoutHeader, Readout, shorten, textWidth } from './parts'

export default function ChartFigure({ source }: { source: string }) {
  const [good, setGood] = useState<Chart>()
  const parsed = useMemo(() => {
    try {
      return parseChart(source)
    } catch (error) {
      if (error instanceof ChartError) return error.message
      throw error
    }
  }, [source])
  if (typeof parsed !== 'string' && parsed !== good) setGood(parsed)
  const chart = typeof parsed === 'string' ? good : parsed
  return (
    <>
      <FigureFrame
        name="Chart"
        label={chart ? `${chart.type} chart${chart.title ? `, ${chart.title}` : ''}` : 'Chart'}
        source={source}
        error={typeof parsed === 'string' ? parsed : undefined}
        height={(w) => Math.round(Math.max(260, Math.min(400, w * 0.6)))}
        zoom={[0.5, 40]}
        bounded
        draw={chart && ((view: View, size: Size) => <Canvas chart={chart} view={view} size={size} />)}
      />
      {chart && <DataTable chart={chart} />}
    </>
  )
}

/** The same numbers for people who cannot see the picture. */
function DataTable({ chart }: { chart: Chart }) {
  return (
    <div className="sr-only">
      <table>
        <caption>Data of {chart.title || 'the chart'}</caption>
        <thead><tr><td />{chart.series.map((s, i) => <th key={i} scope="col">{s.name}</th>)}</tr></thead>
        <tbody>{chart.labels.map((label, row) => <tr key={row}><th scope="row">{label}</th>{chart.series.map((s, i) => <td key={i}>{s.values[row] ?? 'none'}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

type Hover = { title: string; rows: { color: string; label: string; value: string }[]; mark?: ReactNode }
type Drawing = { node: ReactNode; hover: (x: number, y: number) => Hover | undefined }

function Canvas({ chart, view, size }: { chart: Chart; view: View; size: Size }) {
  const colors = useColors()
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  const drawing = useMemo(() => (chart.type === 'pie' ? pie : axes)(chart, size, colors), [chart, size, colors])
  const hover = pointer ? drawing.hover((pointer.x - view.x) / view.sx, (pointer.y - view.y) / view.sy) : undefined
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setPointer({ x: e.clientX - box.left, y: e.clientY - box.top })
  }
  return (
    <>
      <svg width={size.w} height={size.h} viewBox={`${-view.x / view.sx} ${-view.y / view.sy} ${size.w / view.sx} ${size.h / view.sy}`} data-whole={`${size.w} ${size.h}`} fontFamily={FONT} fontSize={11.5} onPointerMove={onMove} onPointerLeave={() => setPointer(null)}>
        <rect width={size.w} height={size.h} fill={colors.paper} />
        {drawing.node}
        <g data-hover>{hover?.mark}</g>
      </svg>
      {hover && <Readout x={pointer!.x} y={pointer!.y + 12} size={size} title={hover.title} rows={hover.rows} />}
    </>
  )
}

/** A column with round upper corners (or lower ones, below zero). */
function column(x: number, y: number, w: number, h: number, up: boolean, round = true) {
  const r = round ? Math.min(4, w / 2, h) : 0
  return up
    ? `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
    : `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`
}

function axes(chart: Chart, size: Size, colors: Colors): Drawing {
  const { type, labels, series } = chart
  const scatter = type === 'scatter'
  const stacked = chart.stacked && (type === 'bar' || type === 'area')
  const header = layoutHeader(chart.title, series.length > 1 ? series.map((s, i) => ({ label: s.name, color: colors.series[i], dot: scatter })) : [], size.w, colors)

  // Each value as the span it covers. Stacked values start where the one below ends.
  const above = labels.map(() => 0)
  const below = labels.map(() => 0)
  const spans = series.map((s) =>
    s.values.map((v, i): Range | null => {
      if (v === null) return null
      if (!stacked) return [0, v]
      const sums = v >= 0 ? above : below
      const from = sums[i]
      sums[i] += v
      return [from, sums[i]]
    }),
  )
  const ends = spans.flat().flatMap((s) => (s ? (stacked ? s : [s[1]]) : []))
  const needsZero = type === 'bar' || type === 'area'
  let low = Math.min(...ends, ...(needsZero ? [0] : []))
  let high = Math.max(...ends, ...(needsZero ? [0] : []))
  if (!Number.isFinite(low)) [low, high] = [0, 1]
  if (low === high) [low, high] = [Math.min(0, low), Math.max(0, high) || 1]
  const plotH = size.h - header.height - (chart.xLabel ? 48 : 30)
  const yTicks = ticks([low, high], plotH / 44)
  const yStep = yTicks.length > 1 ? yTicks[1] - yTicks[0] : 1
  // The axis starts and ends at a round number.
  low = Math.floor(low / yStep + 1e-9) * yStep
  high = Math.ceil(high / yStep - 1e-9) * yStep
  const marks = ticks([low, high + yStep / 1e6], plotH / 44)

  const left = Math.max(...marks.map((t) => textWidth(formatNumber(t, yStep), 11.5)), 10) + 20 + (chart.yLabel ? 18 : 0)
  const [top, w, h] = [header.height, Math.max(40, size.w - left - 18), Math.max(40, plotH)]
  const py = (v: number) => top + ((high - v) / (high - low)) * h

  const numbers = scatter ? labels.map(Number) : []
  const xSpread = scatter ? Math.max(...numbers) - Math.min(...numbers) || 1 : 0
  const xRange: Range = [Math.min(...numbers) - xSpread * 0.05, Math.max(...numbers) + xSpread * 0.05]
  const band = w / labels.length
  const px = (i: number) => (scatter ? left + ((numbers[i] - xRange[0]) / (xRange[1] - xRange[0])) * w : left + band * (i + 0.5))

  const xTicks = scatter ? ticks(xRange, w / 80) : []
  const widest = Math.min(90, Math.max(...labels.map((l) => textWidth(l, 11.5)), 1))
  const every = Math.ceil((widest + 12) / band)

  // Bars: at most 24 px wide, 2 px apart.
  const groups = stacked ? 1 : series.length
  const barW = Math.max(1, Math.min(24 + 16 / groups, (band * 0.76 - (groups - 1) * 2) / groups))
  const barX = (i: number, s: number) => px(i) - (groups * barW + (groups - 1) * 2) / 2 + (stacked ? 0 : s) * (barW + 2)
  const valueLabels = type === 'bar' && !stacked && labels.length * series.length <= 16

  const runs = (s: number) => {
    const all: number[][] = [[]]
    spans[s].forEach((v, i) => (v ? all[all.length - 1].push(i) : all.push([])))
    return all.filter((r) => r.length)
  }
  const line = (s: number, end: 0 | 1, indexes: number[]) => indexes.map((i) => `${px(i).toFixed(2)},${py(spans[s][i]![end]).toFixed(2)}`).join('L')

  const node = (
    <>
      {header.node}
      <g stroke={colors.line}>
        {marks.map((t) => <line key={t} x1={left} x2={left + w} y1={py(t)} y2={py(t)} />)}
        {xTicks.map((t) => {
          const at = left + ((t - xRange[0]) / (xRange[1] - xRange[0])) * w
          return <line key={t} x1={at} x2={at} y1={top} y2={top + h} />
        })}
      </g>
      <g fill={colors.muted}>
        {marks.map((t) => <text key={t} x={left - 8} y={py(t) + 4} textAnchor="end">{formatNumber(t, yStep)}</text>)}
        {xTicks.map((t) => <text key={t} x={left + ((t - xRange[0]) / (xRange[1] - xRange[0])) * w} y={top + h + 18} textAnchor="middle">{formatNumber(t, xTicks[1] - xTicks[0])}</text>)}
        {!scatter && labels.map((l, i) => i % every === 0 && <text key={i} x={px(i)} y={top + h + 18} textAnchor="middle">{shorten(l, 90, 11.5)}</text>)}
        {chart.xLabel && <text x={left + w / 2} y={size.h - 9} textAnchor="middle" fontSize={12} fill={colors.ink}>{chart.xLabel}</text>}
        {(chart.yLabel) && <text transform={`translate(15 ${top + h / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fill={colors.ink}>{chart.yLabel}</text>}
      </g>
      {type === 'bar' && spans.map((values, s) => values.map((v, i) => {
        if (!v || v[0] === v[1]) return null
        const [y0, y1] = [py(Math.max(...v)), py(Math.min(...v))]
        const outer = !stacked || v[1] === (v[1] >= 0 ? above : below)[i]
        return <path key={`${s}-${i}`} className="bar" d={column(barX(i, s), y0 + (stacked && !outer ? 2 : 0), barW, Math.max(1, y1 - y0 - (stacked && !outer ? 2 : 0)), v[1] >= 0, outer)} fill={colors.series[s]} />
      }))}
      {valueLabels && spans.map((values, s) => values.map((v, i) => {
        if (!v) return null
        const label = formatNumber(v[1])
        return textWidth(label, 11) <= barW + (groups > 1 ? 4 : 30) && <text key={`${s}-${i}`} x={barX(i, s) + barW / 2} y={v[1] >= 0 ? py(v[1]) - 5 : py(v[1]) + 13} textAnchor="middle" fontSize={11} fill={colors.ink}>{label}</text>
      }))}
      {type === 'area' && series.map((_, s) => runs(s).map((r, n) => <path key={`${s}-${n}`} d={`M${line(s, 1, r)}L${line(s, 0, [...r].reverse())}Z`} fill={colors.series[s]} fillOpacity={stacked ? 0.35 : 0.14} />))}
      {(type === 'line' || type === 'area') && series.map((_, s) => runs(s).map((r, n) => <path key={`${s}-${n}`} className="curve" d={`M${line(s, 1, r)}`} fill="none" stroke={colors.series[s]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />))}
      {(scatter || (type === 'line' && band > 24) || labels.length === 1) && type !== 'bar' && spans.map((values, s) => values.map((v, i) => v && <circle key={`${s}-${i}`} className="dot" cx={px(i)} cy={py(v[1])} r={4} fill={colors.series[s]} stroke={colors.paper} strokeWidth={1.5} />))}
      {low < 0 && high > 0 && <line x1={left} x2={left + w} y1={py(0)} y2={py(0)} stroke={colors.axis} />}
    </>
  )

  const hover = (x: number, y: number): Hover | undefined => {
    if (x < left || x > left + w || y < top - 8 || y > top + h + 8) return
    if (scatter) {
      let best: { s: number; i: number } | undefined
      let distance = 24
      spans.forEach((values, s) => values.forEach((v, i) => {
        const d = v ? Math.hypot(px(i) - x, py(v[1]) - y) : Infinity
        if (d < distance) [best, distance] = [{ s, i }, d]
      }))
      if (!best) return
      const { s, i } = best
      return {
        title: `${chart.xLabel ?? 'x'}: ${formatNumber(numbers[i])}`,
        rows: [{ color: colors.series[s], label: series[s].name, value: formatNumber(series[s].values[i]!) }],
        mark: <circle cx={px(i)} cy={py(spans[s][i]![1])} r={7} fill="none" stroke={colors.series[s]} strokeWidth={2} />,
      }
    }
    const i = Math.min(labels.length - 1, Math.floor((x - left) / band))
    return {
      title: labels[i],
      rows: series.map((s, n) => ({ color: colors.series[n], label: s.name, value: s.values[i] === null ? 'none' : formatNumber(s.values[i]!) })),
      mark: type === 'bar'
        ? <rect x={left + band * i} y={top} width={band} height={h} fill={colors.ink} fillOpacity={0.05} />
        : <>
            <line x1={px(i)} x2={px(i)} y1={top} y2={top + h} stroke={colors.axis} />
            {spans.map((v, s) => v[i] && <circle key={s} cx={px(i)} cy={py(v[i]![1])} r={5} fill={colors.series[s]} stroke={colors.paper} strokeWidth={2} />)}
          </>,
    }
  }
  return { node, hover }
}

function pie(chart: Chart, size: Size, colors: Colors): Drawing {
  const all = chart.labels.map((label, i) => ({ label, value: chart.series[0].values[i] ?? 0 })).filter((s) => s.value > 0)
  // Eight colours can be told apart. Smaller slices share the last one.
  const slices = all.length <= 8 ? all : [...all.slice(0, 7), { label: `Other (${all.length - 7})`, value: all.slice(7).reduce((sum, s) => sum + s.value, 0) }]
  const total = slices.reduce((sum, s) => sum + s.value, 0)
  const header = layoutHeader(chart.title, [], size.w, colors)
  const rowH = 22
  const beside = size.w > 420
  const legendH = beside ? 0 : slices.length * rowH + 8
  const r = Math.max(30, Math.min((size.h - header.height - legendH - 24) / 2, beside ? size.w * 0.24 : size.w * 0.4))
  const [cx, cy] = [beside ? size.w * 0.3 : size.w / 2, header.height + (size.h - header.height - legendH) / 2]
  let angle = -Math.PI / 2
  const arcs = slices.map((s) => {
    const from = angle
    angle += (s.value / total) * 2 * Math.PI
    return { ...s, from, to: angle, part: s.value / total }
  })
  const at = (a: number, radius: number) => `${cx + Math.cos(a) * radius},${cy + Math.sin(a) * radius}`
  const percent = (part: number) => `${(part * 100).toFixed(part < 0.1 ? 1 : 0)}%`
  const legendX = beside ? size.w * 0.6 : 24
  const legendY = beside ? cy - (slices.length * rowH) / 2 + 15 : size.h - legendH + 14
  const legendW = size.w - legendX - 16
  return {
    node: (
      <>
        {header.node}
        {arcs.map((a, i) => (
          <path key={i} className="slice" fill={colors.series[i]} stroke={colors.paper} strokeWidth={arcs.length > 1 ? 2 : 0}
            d={arcs.length === 1 ? `M${cx - r},${cy}a${r},${r} 0 1 0 ${2 * r},0a${r},${r} 0 1 0 ${-2 * r},0` : `M${cx},${cy}L${at(a.from, r)}A${r},${r} 0 ${a.to - a.from > Math.PI ? 1 : 0} 1 ${at(a.to, r)}Z`} />
        ))}
        {arcs.map((a, i) => {
          const y = legendY + i * rowH
          const value = `${formatNumber(a.value)}  (${percent(a.part)})`
          const valueW = textWidth(value)
          return (
            <g key={i} fontSize={12}>
              <rect x={legendX} y={y - 10} width={11} height={11} rx={3} fill={colors.series[i]} />
              <text x={legendX + 18} y={y} fill={colors.ink}>{shorten(a.label, legendW - valueW - 34)}</text>
              <text x={legendX + legendW} y={y} textAnchor="end" fill={colors.muted}>{value}</text>
            </g>
          )
        })}
      </>
    ),
    hover: (x, y) => {
      if (Math.hypot(x - cx, y - cy) > r) return
      let a = Math.atan2(y - cy, x - cx)
      if (a < -Math.PI / 2) a += 2 * Math.PI
      const i = arcs.findIndex((s) => a >= s.from && a <= s.to)
      return i < 0 ? undefined : { title: arcs[i].label, rows: [{ color: colors.series[i], label: percent(arcs[i].part), value: formatNumber(arcs[i].value) }] }
    },
  }
}
