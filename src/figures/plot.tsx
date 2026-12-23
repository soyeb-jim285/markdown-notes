import { useId, useMemo, useState } from 'react'
import { Slider } from '@/components/ui/slider'
import { PlotError } from '@/lib/expr'
import { autoY, formatNumber, parsePlot, sampleCurve, sampleEquation, sampleFunction, ticks, type Plot, type Point, type Range } from '@/lib/plot'
import { FONT, useColors } from './colors'
import { FigureFrame, HOME, type Size, type View } from './frame'
import { layoutHeader, Readout, textWidth } from './parts'

/** Where the plot area lies in the frame, and what it shows at rest. */
type Rest = { x: Range; y: Range; left: number; top: number; w: number; h: number }

const visible = (rest: Rest, view: View): { x: Range; y: Range } => {
  const at = (range: Range, start: number, length: number, offset: number, scale: number, px: number) => range[0] + (((px - offset) / scale - start) / length) * (range[1] - range[0])
  const x = (px: number) => at(rest.x, rest.left, rest.w, view.x, view.sx, px)
  // y grows upwards in the plot and downwards on the screen.
  const y = (py: number) => rest.y[1] + rest.y[0] - at(rest.y, rest.top, rest.h, view.y, view.sy, py)
  return { x: [x(rest.left), x(rest.left + rest.w)], y: [y(rest.top + rest.h), y(rest.top)] }
}

export default function PlotFigure({ source }: { source: string }) {
  const colors = useColors()
  const [sliders, setSliders] = useState<ReadonlyMap<string, number>>(new Map())
  const [good, setGood] = useState<{ source: string; resting: Plot; y: Range }>()
  const parsed = useMemo(() => {
    try {
      const resting = parsePlot(source)
      return { source, resting, y: resting.y ?? autoY(resting.series, resting.x) }
    } catch (error) {
      if (error instanceof PlotError) return error.message
      throw error
    }
  }, [source])
  // Keep the last plot that worked while the source has a mistake.
  if (typeof parsed !== 'string' && parsed !== good) setGood(parsed)
  const shown = typeof parsed === 'string' ? good : parsed
  const plot = useMemo(() => {
    if (!shown) return
    try {
      return parsePlot(shown.source, sliders)
    } catch {
      return shown.resting // a slider value that breaks another setting, such as x: 0..a with a = 0
    }
  }, [shown, sliders])

  const layout = (size: Size): Rest & { header: ReturnType<typeof layoutHeader> } => {
    const header = layoutHeader(plot!.title, plot!.series.map((s, i) => ({ label: s.label, color: colors.series[i], dot: s.kind === 'points' })), size.w, colors)
    const [left, top] = [plot!.yLabel ? 66 : 50, header.height]
    const [w, h] = [Math.max(40, size.w - left - 16), Math.max(40, size.h - top - (plot!.xLabel ? 46 : 28))]
    let [x, y] = [shown!.resting.x, shown!.y]
    if (plot!.equal) {
      const unit = Math.max((x[1] - x[0]) / w, (y[1] - y[0]) / h)
      const grow = ([a, b]: Range, length: number): Range => [(a + b - unit * length) / 2, (a + b + unit * length) / 2]
      ;[x, y] = [grow(x, w), grow(y, h)]
    }
    return { x, y, left, top, w, h, header }
  }
  const adjustable = plot?.params.filter((p) => p.range) ?? []

  return (
    <FigureFrame
      name="Plot"
      label={plot ? `Plot${plot.title ? `, ${plot.title}` : ''}: ${plot.series.map((s) => s.label).join('; ')}` : 'Plot'}
      source={source}
      error={typeof parsed === 'string' ? parsed : undefined}
      height={(w) => Math.round(Math.max(260, Math.min(440, w * 0.62)))}
      zoom={[0.001, 1e6]}
      fit={plot && ((view, size) => {
        const rest = layout(size)
        const { x } = visible(rest, view)
        const y = autoY(plot.series, x)
        const sy = (rest.y[1] - rest.y[0]) / (y[1] - y[0])
        // Solve visible(...).y = y for the offset.
        const base = rest.top + ((rest.y[1] - y[1]) / (rest.y[1] - rest.y[0])) * rest.h
        return plot.equal ? HOME : { ...view, sy, y: rest.top - base * sy }
      })}
      draw={plot && ((view: View, size: Size) => <Canvas plot={plot} rest={layout(size)} view={view} size={size} />)}
      controls={
        adjustable.length > 0 && (
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {adjustable.map((p) => (
              <label key={p.name} className="flex min-w-44 flex-1 items-center gap-2 text-sm">
                <span className="w-20 shrink-0 font-mono text-xs tabular-nums">{p.name} = {formatNumber(p.value)}</span>
                <Slider
                  aria-label={p.name}
                  min={p.range![0]}
                  max={p.range![1]}
                  step={(p.range![1] - p.range![0]) / 200}
                  value={[p.value]}
                  onValueChange={([value]) => setSliders((old) => new Map(old).set(p.name, value))}
                />
              </label>
            ))}
          </div>
        )
      }
    />
  )
}

function Canvas({ plot, rest, view, size }: { plot: Plot; rest: Rest & { header: ReturnType<typeof layoutHeader> }; view: View; size: Size }) {
  const colors = useColors()
  const clip = useId()
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  const { left, top, w, h } = rest
  const { x, y } = visible(rest, view)
  const px = (v: number) => left + ((v - x[0]) / (x[1] - x[0])) * w
  // Values far outside are held near the frame: SVG draws huge coordinates badly.
  const py = (v: number) => Math.max(top - 5 * h, Math.min(top + 6 * h, top + ((y[1] - v) / (y[1] - y[0])) * h))

  // Computed again for the visible range at every zoom, so a curve never gets coarse.
  const shapes = useMemo(
    () => plot.series.map((s) => (s.kind === 'function' ? sampleFunction(s.f, x, Math.min(2000, Math.round(w)), (y[1] - y[0]) / h) : s.kind === 'curve' ? sampleCurve(s.fx, s.fy, s.t) : s.kind === 'equation' ? sampleEquation(s.f, x, y, Math.ceil(w / 8), Math.ceil(h / 8)) : [])),
    [plot, x[0], x[1], y[0], y[1], w, h],
  )
  const path = (pieces: Point[][]) => pieces.map((piece) => `M${piece.map(([a, b]) => `${px(a).toFixed(2)},${py(b).toFixed(2)}`).join('L')}`).join('')

  const xTicks = ticks(x, w / 58)
  const yTicks = ticks(y, h / 38)
  const step = (t: number[]) => (t.length > 1 ? t[1] - t[0] : 0)
  const zero = { x: x[0] < 0 && x[1] > 0, y: y[0] < 0 && y[1] > 0 }

  let readout
  if (pointer && pointer.x >= left && pointer.x <= left + w && pointer.y >= top && pointer.y <= top + h) {
    const at = x[0] + ((pointer.x - left) / w) * (x[1] - x[0])
    const unit = (x[1] - x[0]) / w
    const marks: { color: string; label: string; value: string; cx: number; cy: number }[] = []
    plot.series.forEach((s, i) => {
      const color = colors.series[i]
      if (s.kind === 'function') {
        const value = s.f(at)
        marks.push({ color, label: s.label, value: Number.isFinite(value) ? formatNumber(value) : 'not defined', cx: pointer.x, cy: Number.isFinite(value) ? py(value) : NaN })
      } else {
        const candidates = s.kind === 'points' ? s.points : shapes[i].flat()
        let best: Point | undefined
        let distance = 18
        for (const p of candidates) {
          const d = Math.hypot(px(p[0]) - pointer.x, py(p[1]) - pointer.y)
          if (d < distance) [best, distance] = [p, d]
        }
        if (best) marks.push({ color, label: s.label, value: `(${formatNumber(best[0])}, ${formatNumber(best[1])})`, cx: px(best[0]), cy: py(best[1]) })
      }
    })
    readout = { title: `x = ${formatNumber(at, unit)}`, marks }
  }

  return (
    <>
      <svg width={size.w} height={size.h} fontFamily={FONT} fontSize={11.5} data-x-range={x.join(' ')} onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        setPointer({ x: e.clientX - box.left, y: e.clientY - box.top })
      }} onPointerLeave={() => setPointer(null)}>
        <rect width={size.w} height={size.h} fill={colors.paper} />
        {rest.header.node}
        <clipPath id={clip}><rect x={left} y={top} width={w} height={h} /></clipPath>
        <g stroke={colors.line}>
          {xTicks.map((t) => <line key={t} x1={px(t)} x2={px(t)} y1={top} y2={top + h} />)}
          {yTicks.map((t) => <line key={t} x1={left} x2={left + w} y1={py(t)} y2={py(t)} />)}
        </g>
        <g stroke={colors.axis} strokeWidth={1.25}>
          {zero.x && <line x1={px(0)} x2={px(0)} y1={top} y2={top + h} />}
          {zero.y && <line x1={left} x2={left + w} y1={py(0)} y2={py(0)} />}
        </g>
        <g fill={colors.muted}>
          {xTicks.map((t) => {
            const label = formatNumber(t, step(xTicks))
            const half = textWidth(label, 11.5) / 2
            return px(t) - half > left - 14 && px(t) + half < size.w - 4 && <text key={t} x={px(t)} y={top + h + 17} textAnchor="middle">{label}</text>
          })}
          {yTicks.map((t) => <text key={t} x={left - 7} y={py(t) + 4} textAnchor="end">{formatNumber(t, step(yTicks))}</text>)}
          {plot.xLabel && <text x={left + w / 2} y={size.h - 9} textAnchor="middle" fontSize={12} fill={colors.ink}>{plot.xLabel}</text>}
          {plot.yLabel && <text transform={`translate(15 ${top + h / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fill={colors.ink}>{plot.yLabel}</text>}
        </g>
        <g clipPath={`url(#${clip})`} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round">
          {plot.series.map((s, i) =>
            s.kind === 'points'
              ? s.points.map((p, n) => <circle key={`${i}-${n}`} cx={px(p[0])} cy={py(p[1])} r={4.5} fill={colors.series[i]} stroke={colors.paper} />)
              : <path key={i} className="curve" d={path(shapes[i])} stroke={colors.series[i]} />,
          )}
          {readout && (
            <g data-hover>
              <line x1={pointer!.x} x2={pointer!.x} y1={top} y2={top + h} stroke={colors.axis} strokeWidth={1} />
              {readout.marks.map((m, i) => Number.isFinite(m.cy) && <circle key={i} cx={m.cx} cy={m.cy} r={5} fill={m.color} stroke={colors.paper} />)}
            </g>
          )}
        </g>
      </svg>
      {readout && <Readout x={pointer!.x} y={pointer!.y + 12} size={size} title={readout.title} rows={readout.marks} />}
    </>
  )
}
