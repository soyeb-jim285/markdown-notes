// A small parser for formulas in `plot` blocks. It turns text into nested closures over numbers.
// There is no eval, no property access and no loop, so a formula can only do arithmetic.

export class PlotError extends Error {}

const LIMITS = { length: 500, tokens: 200, depth: 40 }

const FUNCTIONS: Record<string, [arity: number, fn: (...n: number[]) => number]> = Object.assign(Object.create(null), {
  sin: [1, Math.sin], cos: [1, Math.cos], tan: [1, Math.tan],
  asin: [1, Math.asin], acos: [1, Math.acos], atan: [1, Math.atan], atan2: [2, Math.atan2],
  sec: [1, (x: number) => 1 / Math.cos(x)], csc: [1, (x: number) => 1 / Math.sin(x)], cot: [1, (x: number) => 1 / Math.tan(x)],
  sinh: [1, Math.sinh], cosh: [1, Math.cosh], tanh: [1, Math.tanh],
  sqrt: [1, Math.sqrt], cbrt: [1, Math.cbrt], exp: [1, Math.exp],
  ln: [1, Math.log], log: [1, Math.log10], log2: [1, Math.log2],
  abs: [1, Math.abs], sign: [1, Math.sign], floor: [1, Math.floor], ceil: [1, Math.ceil], round: [1, Math.round],
  min: [2, Math.min], max: [2, Math.max], pow: [2, Math.pow],
  mod: [2, (a: number, b: number) => a - b * Math.floor(a / b)],
})
export const FUNCTION_NAMES = Object.keys(FUNCTIONS)
const CONSTANTS = new Map([['pi', Math.PI], ['π', Math.PI], ['tau', 2 * Math.PI], ['e', Math.E]])
export const isReserved = (name: string) => name === 'x' || name === 't' || CONSTANTS.has(name) || name in FUNCTIONS

type Evaluate = (v: number, w?: number) => number

const tokenize = (text: string) => text.match(/\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[A-Za-zπ_][\w]*|\S/g) ?? []
/** Whether a formula contains one of these names. */
export const mentions = (text: string, ...names: string[]) => tokenize(text).some((t) => names.includes(t))

/** `variable` is the free variable ('x' or 't'), or both in an equation ('xy'); null allows constants only. */
export function compile(source: string, variable: 'x' | 't' | 'xy' | null, params: ReadonlyMap<string, number> = new Map()): Evaluate {
  if (source.length > LIMITS.length) throw new PlotError(`A formula can have up to ${LIMITS.length} characters.`)
  const text = source.replaceAll('−', '-').replaceAll('·', '*').replaceAll('×', '*').replaceAll('**', '^')
  const tokens = tokenize(text)
  if (tokens.length > LIMITS.tokens) throw new PlotError('This formula is too long.')
  let at = 0
  let depth = 0

  const isNumber = (t?: string) => t !== undefined && /^[.\d]/.test(t) && t !== '.'
  const isName = (t?: string) => t !== undefined && /^[A-Za-zπ_]/.test(t)
  const expect = (token: string) => {
    if (tokens[at] !== token) throw new PlotError(tokens[at] ? `Expected “${token}” before “${tokens[at]}” in “${source}”.` : `“${token}” is missing at the end of “${source}”.`)
    at++
  }

  function sum(): Evaluate {
    if (++depth > LIMITS.depth) throw new PlotError('This formula is nested too deeply.')
    let left = product()
    while (tokens[at] === '+' || tokens[at] === '-') {
      const [a, op, b] = [left, tokens[at++], product()]
      left = op === '+' ? (v, w) => a(v, w) + b(v, w) : (v, w) => a(v, w) - b(v, w)
    }
    depth--
    return left
  }
  function product(): Evaluate {
    let left = unary()
    for (;;) {
      const t = tokens[at]
      // "2x", "3sin(x)" and "(x+1)(x-1)" multiply without a sign.
      const implicit = t === '(' || isName(t)
      if (t !== '*' && t !== '/' && !implicit) return left
      if (!implicit) at++
      const [a, b] = [left, unary()]
      left = t === '/' ? (v, w) => a(v, w) / b(v, w) : (v, w) => a(v, w) * b(v, w)
    }
  }
  function unary(): Evaluate {
    if (tokens[at] !== '-' && tokens[at] !== '+') return power()
    if (++depth > LIMITS.depth) throw new PlotError('This formula is nested too deeply.')
    const negative = tokens[at++] === '-'
    const a = unary()
    depth--
    return negative ? (v, w) => -a(v, w) : a
  }
  function power(): Evaluate {
    const base = atom()
    if (tokens[at] !== '^') return base
    at++
    if (++depth > LIMITS.depth) throw new PlotError('This formula is nested too deeply.')
    const exponent = unary() // right side first: 2^3^2 is 2^9, and 2^-x works
    depth--
    return (v, w) => base(v, w) ** exponent(v, w)
  }
  function atom(): Evaluate {
    const t = tokens[at++]
    if (t === undefined) throw new PlotError(source.trim() ? `“${source}” ends too early.` : 'A formula is missing.')
    if (isNumber(t)) {
      const n = Number(t)
      return () => n
    }
    if (t === '(') {
      const inner = sum()
      expect(')')
      return inner
    }
    if (!isName(t)) throw new PlotError(t === '|' ? 'Write abs(x) for the absolute value.' : `“${t}” is not expected in “${source}”.`)
    if (variable === 'xy') {
      if (t === 'x') return (v) => v
      if (t === 'y') return (_, w = 0) => w
      if (t === 'xy') return (v, w = 0) => v * w
    } else if (t === variable) return (v) => v
    const constant = params.get(t) ?? CONSTANTS.get(t)
    if (constant !== undefined) return () => constant
    // “Set it with y = 1” would be wrong advice for these.
    if (t === 'x' || t === 'y' || t === 't') {
      throw new PlotError(
        variable === null || variable === 'xy'
          ? `“${t}” cannot be used here.`
          : `“${t}” cannot be used here, only “${variable}”. For an equation with x and y, write a line such as x^2 + y^2 = 9.`,
      )
    }
    if (!(t in FUNCTIONS)) throw new PlotError(`“${t}” is not known. Set it with a line such as “${t} = 1”, or use a function: ${FUNCTION_NAMES.slice(0, 6).join(', ')} …`)
    const [arity, fn] = FUNCTIONS[t]
    if (tokens[at] !== '(') throw new PlotError(`Write ${t}(…) with brackets.`)
    at++
    const args = [sum()]
    while (tokens[at] === ',') {
      at++
      args.push(sum())
    }
    expect(')')
    if (args.length !== arity) throw new PlotError(`${t} takes ${arity} value${arity === 1 ? '' : 's'}, not ${args.length}.`)
    const [a, b] = args
    return arity === 1 ? (v, w) => fn(a(v, w)) : (v, w) => fn(a(v, w), b(v, w))
  }

  const result = sum()
  if (at < tokens.length) throw new PlotError(`“${tokens[at]}” is not expected in “${source}”.`)
  return result
}
