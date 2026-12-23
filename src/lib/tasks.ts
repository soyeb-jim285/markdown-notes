const TASK = /^((?:\s|>)*(?:(?:[-*+]|\d+[.)])\s+)+)\[([ xX])\](?=\s|$)/

/** The one-character edit that ticks or clears the task on a line (counted from 0), or null if there is none. */
export function toggleTask(source: string, line: number): { from: number; to: number; insert: string } | null {
  let start = 0
  for (let i = 0; i < line; i++) {
    const next = source.indexOf('\n', start)
    if (next < 0) return null
    start = next + 1
  }
  const end = source.indexOf('\n', start)
  const m = source.slice(start, end < 0 ? undefined : end).match(TASK)
  if (!m) return null
  const from = start + m[1].length + 1
  return { from, to: from + 1, insert: m[2] === ' ' ? 'x' : ' ' }
}
