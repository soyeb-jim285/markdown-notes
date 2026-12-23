import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseChart, parseCsvLine } from '../src/lib/chart.ts'
import { compile, PlotError } from '../src/lib/expr.ts'
import { CASES, withoutMarks } from '../src/lib/format.ts'
import { autoY, formatNumber, parsePlot, sampleEquation, sampleFunction, ticks } from '../src/lib/plot.ts'
import { toggleTask } from '../src/lib/tasks.ts'

const value = (text: string, x = 0) => compile(text, 'x', new Map([['a', 3]]))(x)

test('formulas follow the usual order of operations', () => {
  const cases: [string, number, number][] = [
    ['1 + 2 * 3', 0, 7], ['2^3^2', 0, 512], ['-x^2', 3, -9], ['2^-x', 1, 0.5], ['8 / 2 / 2', 0, 2], ['2x', 4, 8], ['3sin(0) + 2pi', 0, 2 * Math.PI],
    ['(x+1)(x-1)', 3, 8], ['a x', 2, 6], ['1.5e2', 0, 150], ['.5', 0, 0.5], ['--x', 2, 2], ['max(x, 2)', 1, 2], ['mod(-1, 3)', 0, 2], ['log(1000)', 0, 3], ['ln(e)', 0, 1], ['5 − 2', 0, 3], ['2**3', 0, 8],
  ]
  for (const [text, x, expected] of cases) assert.ok(Math.abs(value(text, x) - expected) < 1e-9, `${text} gave ${value(text, x)}`)
})

test('hostile or broken formulas are refused with a PlotError', () => {
  const hostile = [
    '', '1 +', '(1', '1)', 'sin', 'sin()', 'sin(1, 2)', 'foo(1)', 'x.y', 'constructor', '__proto__', 'toString(1)', 'constructor(1)', 'hasOwnProperty(1)', 'this', 'window.alert(1)',
    'alert(1)', 'x["a"]', 'x => x', '`x`', '"x"', 'x; x', 'x = 1', '1..2', '[1]', '{}', '!x', 'sin(x', '|x|', '(('.repeat(500), `${'('.repeat(60)}x${')'.repeat(60)}`, '-'.repeat(150) + 'x', `2${'^2'.repeat(80)}`, 'x+'.repeat(400) + 'x',
    'import("x")', 'process', 'globalThis', 'Function("return 1")()',
  ]
  for (const text of hostile) assert.throws(() => value(text), PlotError, text.slice(0, 40))
  assert.throws(() => compile('x', null), PlotError)
})

test('case changes and clearing of marks', () => {
  const [upper, lower, title, sentence] = CASES.map(([, change]) => change)
  assert.equal(upper('straße é'), 'STRASSE É')
  assert.equal(lower('ABC'), 'abc')
  assert.equal(title("the USER'S été"), "The User's Été")
  assert.equal(sentence('HELLO there. "AND you?" yes! ok'), 'Hello there. "And you?" yes! Ok')
  assert.equal(withoutMarks('**bold** *it* ***both*** ~~out~~ ==mark== `code` **a *b* c**'), 'bold it both out mark code a b c')
  assert.equal(withoutMarks('2 * 3 * 4 and a == b'), '2 * 3 * 4 and a == b')
})

test('a plot block is read completely', () => {
  const plot = parsePlot('title: Waves\nx: -pi..pi\ny: -2..2\n# note\ny = a sin(k x) "Wave"\nf(x) = x^2\n(cos(t), sin(t)) t: 0..2pi\npoints: (0, 0) (1, sqrt(4)) "Seen"\na = 2 [0..5]\nk = a/2', new Map([['a', 4]]))
  assert.equal(plot.title, 'Waves')
  assert.deepEqual(plot.x, [-Math.PI, Math.PI])
  assert.deepEqual(plot.series.map((s) => [s.kind, s.label]), [['function', 'Wave'], ['function', 'f(x) = x^2'], ['curve', '(cos(t), sin(t))'], ['points', 'Seen']])
  assert.deepEqual(plot.params, [{ name: 'a', value: 4, range: [0, 5] }, { name: 'k', value: 2, range: undefined }])
  const wave = plot.series[0]
  assert.ok(wave.kind === 'function' && Math.abs(wave.f(Math.PI / 4) - 4) < 1e-9)
})

test('plot errors name the line', () => {
  assert.throws(() => parsePlot('y = x\ny = foo(x)'), /^Error: Line 2: “foo”/)
  assert.throws(() => parsePlot('f(x) = sin(x+y)'), /“y” cannot be used here, only “x”.*x\^2 \+ y\^2 = 9/)
  assert.throws(() => parsePlot('(t, y) t: 0..1'), /“y” cannot be used here, only “t”/)
  assert.throws(() => parsePlot('x: 0..y\ny = x'), /^Error: Line 1: “y” cannot be used here\.$/)
  assert.throws(() => parsePlot('hello world'), /Line 1/)
  assert.throws(() => parsePlot('x: 5..1\ny = x'), /low to high/)
  assert.throws(() => parsePlot('sin = 2'), /already has a meaning/)
  assert.throws(() => parsePlot(''), /nothing to draw/)
  assert.throws(() => parsePlot('y = x\n'.repeat(9)), /up to 8/)
})

test('poles and jumps cut the line, steep curves do not', () => {
  const pieces = (text: string, from: number, to: number) => sampleFunction(compile(text, 'x'), [from, to], 800, 0.01)
  assert.equal(pieces('tan(x)', -4, 4).length, 3)
  assert.equal(pieces('1/x', -1, 1).length, 2)
  assert.equal(pieces('1/x', -1, 1.1).length, 2)
  assert.equal(pieces('floor(x)', 0.5, 3.5).length, 4)
  assert.equal(pieces('x^9', -3, 3).length, 1)
  assert.equal(pieces('exp(5x)', -3, 3).length, 1)
  // Zooming puts the samples anywhere near the poles, and makes the curve steep in many pixels.
  for (let i = 0; i < 300; i++) {
    const window = [-2.12 - i / 1700, 1.976 + i / 1300] as [number, number]
    assert.equal(sampleFunction(compile('tan(x)', 'x'), window, 1374, 0.0063).length, 3, `window ${i}`)
  }
  const root = pieces('sqrt(x)', -1, 1)
  assert.equal(root.length, 1)
  assert.ok(Math.abs(root[0][0][0]) < 1e-9 && root[0][0][1] < 1e-4)
  assert.equal(pieces('sqrt(-1)', -1, 1).length, 0)
})

const equation = (text: string) => {
  const s = parsePlot(text).series[0]
  assert.ok(s.kind === 'equation', `${text} is ${s.kind}`)
  return s.f
}

test('equations are told apart from functions and values', () => {
  const kinds = (text: string) => parsePlot(text).series.map((s) => s.kind)
  for (const text of ['y = sin(x+y)', 'x^2 + y^2 = 9', '9 = x^2 + y^2', 'x = 3', 'x = y^2', '2x + 3y = 6', 'xy = 1', 'sin(x) = cos(y)', 'a = x y\na = 2']) assert.deepEqual(kinds(text), ['equation'], text)
  for (const text of ['y = x^2', 'y = 1', 'f(x) = 2x', 'y = a x\na = 2']) assert.deepEqual(kinds(text), ['function'], text)
  assert.equal(parsePlot('x^2 + y^2 = r^2 "ring"\nr = 2 [1..4]').series[0].label, 'ring')
})

test('an equation is drawn where both sides are equal', () => {
  const cases: [string, number][] = [['x^2 + y^2 = 9', 18], ['y = sin(x+y)', 20], ['x = 3', 20], ['x^2 = y^2', 50], ['y^3 = x', 20], ['y / x = 1', 26], ['sqrt(x) + sqrt(y) = 2', 6]]
  for (const [text, length] of cases) {
    const f = equation(text)
    const lines = sampleEquation(f, [-10, 10], [-10, 10], 80, 50)
    for (const [x, y] of lines.flat()) assert.ok(Math.abs(f(x, y)) < 1e-3, `${text} at ${x}, ${y}`)
    const total = lines.reduce((sum, [a, b]) => sum + Math.hypot(a[0] - b[0], a[1] - b[1]), 0)
    assert.ok(total > length, `${text} is ${total} long`)
  }
  const ring = sampleEquation(equation('x^2 + y^2 = 9'), [-10, 10], [-10, 10], 80, 50).reduce((sum, [a, b]) => sum + Math.hypot(a[0] - b[0], a[1] - b[1]), 0)
  assert.ok(Math.abs(ring - 6 * Math.PI) < 0.05, String(ring))
})

test('an equation is not drawn at poles and jumps', () => {
  const near = (text: string, x: number) => sampleEquation(equation(text), [-10, 10], [-10, 10], 80, 50).flat().filter((p) => Math.abs(p[0] - x) < 0.05)
  assert.equal(near('y - 1/x = 0', 0).length, 0)
  assert.equal(near('y + 0 y = tan(x)', Math.PI / 2).length, 0)
  assert.equal(near('floor(x) + 0.5 = y - y', 0).length, 0)
})

test('the y range of an equation fits the curve', () => {
  const range = (text: string) => autoY(parsePlot(text).series, [-10, 10])
  const fits = ([low, high]: number[], a: number, b: number) => assert.ok(low <= a && low > a - (b - a) * 0.2 && high >= b && high < b + (b - a) * 0.2, `${low}..${high}`)
  fits(range('x^2 + y^2 = 9'), -3, 3)
  fits(range('y = sin(x+y)'), -1, 1)
  fits(range('y - 50 = x'), 40, 60)
  fits(range('x = 3'), -10, 10)
})

test('a noisy equation does bounded work', () => {
  let calls = 0
  sampleEquation((x, y) => (calls++, Math.sin(1e9 * x * y)), [-10, 10], [-10, 10], 200, 120)
  assert.ok(calls < 300_000 + 201 * 122 * 90, String(calls))
})

test('sampling a noisy curve does bounded work', () => {
  let calls = 0
  sampleFunction((x) => (calls++, Math.sin(1e9 * x)), [-10, 10], 1000, 1e-6)
  assert.ok(calls <= 1001 + 20_000, String(calls))
})

test('the y range ignores poles', () => {
  const [low, high] = autoY(parsePlot('y = tan(x)').series, [-10, 10])
  assert.ok(high < 20 && low > -20)
  const [a, b] = autoY(parsePlot('y = sin(x)').series, [-10, 10])
  assert.ok(a < -1 && b > 1 && b < 1.5)
})

test('ticks are round and stay readable when zoomed in', () => {
  assert.deepEqual(ticks([0, 10], 5), [0, 2, 4, 6, 8, 10])
  assert.equal(formatNumber(1.00002, 0.00001), '1.00002')
  assert.equal(formatNumber(1234.5), '1,234.5')
  assert.equal(formatNumber(1e-17, 0.1), '0')
})

test('charts are read from settings and CSV', () => {
  assert.deepEqual(parseCsvLine('a, "b, ""c""", , 4'), ['a', 'b, "c"', '', '4'])
  const chart = parseChart('type: bar\ntitle: T\nMonth, Sales, Costs\nJan, 1, 2\nFeb, , -3.5')
  assert.deepEqual([chart.type, chart.labels, chart.series], ['bar', ['Jan', 'Feb'], [{ name: 'Sales', values: [1, null] }, { name: 'Costs', values: [2, -3.5] }]])
  assert.throws(() => parseChart('type: donut\na,b\n1,2'), /not a chart type/)
  assert.throws(() => parseChart('a,b\nx,abc'), /Line 2: “abc”/)
  assert.throws(() => parseChart('type: line'), /header row/)
  assert.throws(() => parseChart('type: pie\na,b\nx,-1'), /above zero/)
})

test('ticking a task changes exactly one character of the right line', () => {
  const source = '# Do\n- [ ] one\n  - [x] two\n> 1. [ ] three\n- [link](x)\n- - [X] four'
  const tick = (line: number) => {
    const edit = toggleTask(source, line)
    return edit && source.slice(0, edit.from) + edit.insert + source.slice(edit.to)
  }
  assert.equal(tick(1), source.replace('[ ] one', '[x] one'))
  assert.equal(tick(2), source.replace('[x] two', '[ ] two'))
  assert.equal(tick(3), source.replace('[ ] three', '[x] three'))
  assert.equal(tick(5), source.replace('[X] four', '[ ] four'))
  for (const line of [0, 4, 6, 99]) assert.equal(tick(line), null)
})
