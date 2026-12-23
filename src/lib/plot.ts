import { compile, FUNCTION_NAMES, isReserved, mentions, PlotError } from './expr.ts'

export type Range = [number, number]
export type Point = [number, number]
type Fn = (v: number) => number
type Fn2 = (x: number, y: number) => number
export type Series =
  | { kind: 'function'; label: string; f: Fn }
  | { kind: 'curve'; label: string; fx: Fn; fy: Fn; t: Range }
  /** Drawn where f is 0. */
  | { kind: 'equation'; label: string; f: Fn2 }
  | { kind: 'points'; label: string; points: Point[] }
export type Param = { name: string; value: number; range?: Range }
export type Plot = { title?: string; xLabel?: string; yLabel?: string; x: Range; y?: Range; equal: boolean; params: Param[]; series: Series[] }

const MAX = { lines: 60, series: 8, params: 8, points: 500 }

/** Splits at commas that are not inside brackets. */
function splitArgs(text: string) {
  const parts = ['']
  let depth = 0
  for (const c of text) {
    if (c === '(') depth++
    if (c === ')') depth--
    if (c === ',' && depth === 0) parts.push('')
    else parts[parts.length - 1] += c
  }
  return parts
}

/** Tells `x^2 + y^2 = 9` and `y = sin(x + y)` from `y = …`, `f(x) = …`, and values such as `a = 2`. */
function isEquation(left: string, right: string) {
  if (left === 'y') return mentions(right, 'y', 'xy')
  const call = left.match(/^([a-z]\w*)\s*\(\s*x\s*\)$/i)
  if (call && !FUNCTION_NAMES.includes(call[1])) return false
  return mentions(left, 'x', 'y', 'xy') || mentions(right, 'x', 'y', 'xy')
}

/** Reads a `plot` block. `overrides` holds the slider values. See README for the format. */
export function parsePlot(source: string, overrides: ReadonlyMap<string, number> = new Map()): Plot {
  const plot: Plot = { x: [-10, 10], equal: false, params: [], series: [] }
  const params = new Map<string, number>()
  const later: (() => void)[] = []
  const constant = (text: string) => {
    const n = compile(text, null, params)(0)
    if (!Number.isFinite(n)) throw new PlotError(`“${text.trim()}” is not a number.`)
    return n
  }
  const range = (text: string): Range => {
    const parts = text.split('..')
    if (parts.length !== 2) throw new PlotError('Write a range as -10..10.')
    const [from, to] = parts.map(constant)
    if (!(from < to)) throw new PlotError(`The range ${text.trim()} must go from low to high.`)
    return [from, to]
  }

  const lines = source.split('\n')
  if (lines.length > MAX.lines) throw new PlotError(`A plot can have up to ${MAX.lines} lines.`)
  const guard = (number: number, work: () => void) => {
    try {
      work()
    } catch (error) {
      throw error instanceof PlotError ? new PlotError(`Line ${number}: ${error.message}`) : error
    }
  }
  lines.forEach((raw, i) =>
    guard(i + 1, () => {
      const line = raw.trim()
      if (!line || line.startsWith('#')) return
      const named = line.match(/^(.*\S)\s+"([^"]*)"$/)
      const text = named ? named[1] : line
      const sides = text.split('=')
      const equation = () => {
        later.push(() =>
          guard(i + 1, () => {
            const [a, b] = sides.map((side) => compile(side, 'xy', params))
            plot.series.push({ kind: 'equation', label: named?.[2] || text, f: (x, y) => a(x, y) - b(x, y) })
          }),
        )
      }
      let m: RegExpMatchArray | null
      if ((m = line.match(/^(title|xlabel|ylabel|x|y|aspect|points)\s*:\s*(.*)$/i))) {
        const [key, value] = [m[1].toLowerCase(), m[2]]
        if (key === 'title') plot.title = value
        else if (key === 'xlabel') plot.xLabel = value
        else if (key === 'ylabel') plot.yLabel = value
        else if (key === 'aspect') plot.equal = value === 'equal'
        else if (key === 'points') later.push(() => guard(i + 1, () => addPoints(text.replace(/^points\s*:/i, ''), named?.[2])))
        else later.push(() => guard(i + 1, () => void (plot[key as 'x' | 'y'] = range(value))))
      } else if (sides.length === 2 && isEquation(sides[0].trim(), sides[1])) {
        equation()
      } else if ((m = text.match(/^(y|[a-z]\w*\s*\(\s*x\s*\))\s*=\s*(.+)$/i))) {
        const formula = m[2]
        later.push(() => guard(i + 1, () => plot.series.push({ kind: 'function', label: named?.[2] || text, f: compile(formula, 'x', params) })))
      } else if ((m = text.match(/^\((.+)\)\s*,?\s*t\s*:\s*(.+)$/))) {
        const [, pair, t] = m
        later.push(() =>
          guard(i + 1, () => {
            const parts = splitArgs(pair)
            if (parts.length !== 2) throw new PlotError('A curve needs two formulas: (cos(t), sin(t)) t: 0..2pi')
            plot.series.push({ kind: 'curve', label: named?.[2] || `(${pair})`, fx: compile(parts[0], 't', params), fy: compile(parts[1], 't', params), t: range(t) })
          }),
        )
      } else if ((m = text.match(/^([a-z]\w*)\s*=\s*([^[\]]+?)\s*(?:\[(.+)\])?$/i))) {
        const [, name, value, limits] = m
        if (isReserved(name)) throw new PlotError(`“${name}” already has a meaning. Use another name.`)
        const own = constant(value)
        const param: Param = { name, value: overrides.get(name) ?? own, range: limits ? range(limits) : undefined }
        plot.params.push(param)
        params.set(name, param.value)
      } else {
        throw new PlotError(`“${line.slice(0, 60)}” is not understood. Write a function such as y = sin(x), an equation such as x^2 + y^2 = 9, a value such as a = 2, or a setting such as x: -5..5.`)
      }
    }),
  )
  function addPoints(text: string, label = 'Points') {
    const points = [...text.matchAll(/\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)].map((m) => {
      const parts = splitArgs(m[1])
      if (parts.length !== 2) throw new PlotError('Write points as (0, 1) (2, 3).')
      return parts.map(constant) as Point
    })
    if (!points.length) throw new PlotError('Write points as (0, 1) (2, 3).')
    if (points.length > MAX.points) throw new PlotError(`A plot can have up to ${MAX.points} points.`)
    plot.series.push({ kind: 'points', label, points })
  }

  // Formulas may use values that are set further down, so they are read last.
  if (plot.params.length > MAX.params) throw new PlotError(`A plot can have up to ${MAX.params} values.`)
  if (later.length > MAX.lines) throw new PlotError('This plot is too long.')
  later.forEach((work) => work())
  if (!plot.series.length) throw new PlotError('There is nothing to draw yet. Add a line such as y = sin(x).')
  if (plot.series.length > MAX.series) throw new PlotError(`A plot can have up to ${MAX.series} curves.`)
  return plot
}

/**
 * Samples f once per pixel and returns pieces to draw as separate lines. `pixel` is the height of
 * one pixel in y. Where two neighbours lie far apart, the step is halved again and again: a steep
 * curve closes the gap, a pole or a jump does not, and there the line is cut.
 */
export function sampleFunction(f: Fn, [from, to]: Range, steps: number, pixel: number): Point[][] {
  const pieces: Point[][] = []
  let piece: Point[] = []
  let budget = 20_000 // extra evaluations for each curve, so that noise such as sin(1e9 x) stays cheap
  const cut = () => {
    if (piece.length) pieces.push(piece)
    piece = []
  }
  let last: Point | undefined
  for (let i = 0; i <= steps; i++) {
    const x = from + ((to - from) * i) / steps
    const point: Point = [x, f(x)]
    if (last) {
      const [okA, okB] = [Number.isFinite(last[1]), Number.isFinite(point[1])]
      if (okA && okB && Math.abs(point[1] - last[1]) > pixel * 8) {
        let [a, b] = [last, point]
        // A steep curve closes the gap after a few steps.
        for (let n = 0; n < 40 && budget > 0 && Math.abs(b[1] - a[1]) > pixel * 4; n++, budget--) {
          const mx = (a[0] + b[0]) / 2
          const my = f(mx)
          if (!Number.isFinite(my)) break
          // A pole lies where the sign changes. The larger difference alone picks the wrong half
          // when one end is already close to the pole.
          const left = a[1] * b[1] < 0 ? a[1] * my <= 0 : Math.abs(my - a[1]) > Math.abs(b[1] - my)
          if (left) b = [mx, my]
          else a = [mx, my]
        }
        if (budget > 0 && Math.abs(b[1] - a[1]) > pixel * 4) {
          piece.push(a)
          cut()
          piece.push(b)
        }
      } else if (okA !== okB && budget > 0) {
        // Go up to the edge of the domain, so that sqrt(x) starts at 0 and ln(x) runs off the plot.
        let [good, bad] = okA ? [last, point[0]] : [point, last[0]]
        for (let n = 0; n < 40; n++, budget--) {
          const mx = (good[0] + bad) / 2
          const my = f(mx)
          if (Number.isFinite(my)) good = [mx, my]
          else bad = mx
        }
        piece.push(good)
        if (okA) cut()
      }
    }
    if (Number.isFinite(point[1])) piece.push(point)
    else cut()
    last = point
  }
  cut()
  return pieces
}

// ponytail: a fixed number of steps, so a curve shows corners at very high zoom. Sample by visible length if that matters.
export function sampleCurve(fx: Fn, fy: Fn, [from, to]: Range, steps = 2000): Point[][] {
  const pieces: Point[][] = [[]]
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps
    const point: Point = [fx(t), fy(t)]
    if (point.every(Number.isFinite)) pieces[pieces.length - 1].push(point)
    else if (pieces[pieces.length - 1].length) pieces.push([])
  }
  return pieces.filter((p) => p.length)
}

/**
 * Finds where f(x, y) is 0 and returns short lines. The area is split into cells. A cell whose corners
 * differ in sign holds a piece of the curve, and is split once more. Cells where the curve crosses
 * itself or f stops being defined are split further.
 */
// ponytail: only sign changes are found, so (x - y)^2 = 0 draws nothing, and neither do loops smaller than a cell. Follow |f| to its minimum if that matters.
export function sampleEquation(f: Fn2, [x0, x1]: Range, [y0, y1]: Range, columns: number, rows: number): Point[][] {
  const [dx, dy] = [(x1 - x0) / columns, (y1 - y0) / rows]
  const lines: Point[][] = []
  let budget = 300_000 // evaluations for exact crossings, so that noise such as sin(1e9 x y) = 0 stays cheap

  /** The point between two corners where f is 0. Nothing at a pole or a jump: there the values never get close. */
  const crossing = (a: Point, fa: number, b: Point, fb: number): Point | undefined => {
    const start = Math.abs(fb - fa)
    for (let n = 0; n < 24 && budget > 0; n++, budget--) {
      const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const value = f(...middle)
      if (!Number.isFinite(value)) return
      if (value > 0 === fa > 0) [a, fa] = [middle, value]
      else [b, fb] = [middle, value]
    }
    if (budget > 0 && Math.abs(fb - fa) > start * 0.01) return
    const part = fa === fb ? 0 : fa / (fa - fb)
    return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part]
  }

  const cell = (x: number, y: number, w: number, h: number, values: number[], depth: number) => {
    const defined = values.filter(Number.isFinite).length
    if (!defined) return
    const turns = values.filter((v, i) => v > 0 !== values[(i + 1) % 4] > 0).length
    if (defined === 4 && !turns) return
    if (depth < (defined < 4 || turns === 4 ? 3 : 1)) {
      const [mx, my] = [x + w / 2, y + h / 2]
      const [a, b, c, d] = values
      const [ab, bc, cd, da, m] = [f(mx, y), f(x + w, my), f(mx, y + h), f(x, my), f(mx, my)]
      cell(x, y, w / 2, h / 2, [a, ab, m, da], depth + 1)
      cell(mx, y, w / 2, h / 2, [ab, b, bc, m], depth + 1)
      cell(mx, my, w / 2, h / 2, [m, bc, c, cd], depth + 1)
      cell(x, my, w / 2, h / 2, [da, m, cd, d], depth + 1)
      return
    }
    if (defined < 4) return
    const corners: Point[] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
    const found = corners.map((corner, i) => {
      const next = (i + 1) % 4
      return values[i] > 0 !== values[next] > 0 ? crossing(corner, values[i], corners[next], values[next]) : undefined
    })
    // With four crossings the middle tells which corners belong together.
    const pairs = turns < 4 ? [found.filter((p) => p !== undefined)] : f(x + w / 2, y + h / 2) > 0 === values[0] > 0 ? [[found[0], found[1]], [found[2], found[3]]] : [[found[3], found[0]], [found[1], found[2]]]
    for (const [a, b] of pairs) if (a && b) lines.push([a, b])
  }

  // The cells start a little outside. Otherwise round numbers, where poles like to be, fall on corners.
  const at = (i: number, start: number, size: number) => start + (i - 0.37) * size
  const row = (j: number) => Array.from({ length: columns + 2 }, (_, i) => f(at(i, x0, dx), at(j, y0, dy)))
  let below = row(0)
  for (let j = 0; j <= rows; j++) {
    const above = row(j + 1)
    for (let i = 0; i <= columns; i++) cell(at(i, x0, dx), at(j, y0, dy), dx, dy, [below[i], below[i + 1], above[i + 1], above[i]], 0)
    below = above
  }
  return lines
}

/** The y values of an equation. How far to look is not known, so the search widens until the curve ends inside. */
function equationY(f: Fn2, x: Range): number[] {
  let first: number[] = []
  for (const scale of [1, 10, 100]) {
    const half = ((x[1] - x[0]) / 2) * scale
    const values = sampleEquation(f, x, [-half, half], 80, 80).flat().map((p) => p[1])
    if (values.length && values.every((v) => Math.abs(v) < half * 0.97)) return values
    if (!first.length) first = values.filter((v) => Math.abs(v) <= half)
  }
  return first // it goes on for ever, such as x = 3
}

const pad = ([low, high]: Range): Range => {
  const space = (high - low) * 0.08 || Math.abs(high) * 0.5 || 1
  return [low - space, high + space]
}

/** A y range that shows the curves within x. Poles do not count: they would flatten everything else. */
export function autoY(series: Series[], x: Range): Range {
  const values = series.flatMap((s) => {
    if (s.kind === 'points') return s.points.filter((p) => p[0] >= x[0] && p[0] <= x[1]).map((p) => p[1])
    if (s.kind === 'curve') return sampleCurve(s.fx, s.fy, s.t, 400).flat().map((p) => p[1])
    if (s.kind === 'equation') return equationY(s.f, x)
    return Array.from({ length: 401 }, (_, i) => s.f(x[0] + ((x[1] - x[0]) * i) / 400)).filter(Number.isFinite)
  })
  if (!values.length) return [-10, 10]
  values.sort((a, b) => a - b)
  const at = (part: number) => values[Math.round((values.length - 1) * part)]
  const [low, high] = [at(0), at(1)]
  const core = at(0.9) - at(0.1)
  if (core > 0 && high - low > core * 12) {
    const middle = (at(0.9) + at(0.1)) / 2
    return pad([Math.max(low, middle - core), Math.min(high, middle + core)])
  }
  return pad([low, high])
}

/** Round numbers that divide the range into about `count` parts. */
export function ticks([low, high]: Range, count: number): number[] {
  const raw = (high - low) / Math.max(1, count)
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw)!
  if (!(step > 0) || !Number.isFinite(step)) return []
  const first = Math.ceil(low / step)
  return Array.from({ length: Math.min(50, Math.floor(high / step) - first + 1) }, (_, i) => (first + i) * step)
}

export function formatNumber(n: number, step = 0): string {
  if (n === 0 || Math.abs(n) < step / 1e6) return '0'
  const size = Math.abs(n)
  if (size >= 1e7 || size < 1e-4) return n.toExponential(2).replace(/\.?0+e/, 'e').replace('e+', 'e')
  // Enough digits to tell neighbours apart, also far into a zoom.
  const digits = step ? Math.min(12, Math.max(0, -Math.floor(Math.log10(step) + 1e-9))) : Math.max(0, 4 - Math.floor(Math.log10(size)))
  return n.toLocaleString('en-US', { maximumFractionDigits: Math.min(digits, 12) })
}
