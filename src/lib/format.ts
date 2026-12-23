import { EditorSelection, type SelectionRange } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

/** The range without spaces at its ends: "** word**" is not bold in Markdown. */
function trimmed(view: EditorView, range: SelectionRange) {
  const text = view.state.sliceDoc(range.from, range.to)
  if (!text.trim()) return range
  return EditorSelection.range(range.from + text.length - text.trimStart().length, range.to - (text.length - text.trimEnd().length))
}

/** Puts `open` and `close` around each selection, or removes them. */
export const wrapWith = (open: string, close: string) => (view: EditorView) => {
  const { state } = view
  const [n, m] = [open.length, close.length]
  view.dispatch(
    state.changeByRange((selected) => {
      const range = trimmed(view, selected)
      const text = state.sliceDoc(range.from, range.to)
      const outside = state.sliceDoc(range.from - n, range.from) === open && state.sliceDoc(range.to, range.to + m) === close
      // "*" inside "**" is bold, not italic.
      const partOfLonger = n === 1 && state.sliceDoc(range.from - 2, range.from) === open + open && state.sliceDoc(range.from - 3, range.from) !== open.repeat(3)
      if (outside && !partOfLonger) {
        return { changes: [{ from: range.from - n, to: range.from }, { from: range.to, to: range.to + m }], range: EditorSelection.range(range.from - n, range.to - n) }
      }
      // The marks are selected too.
      const longer = n === 1 && text.startsWith(open + open) && !text.startsWith(open.repeat(3))
      if (text.length > n + m && text.startsWith(open) && text.endsWith(close) && !longer) {
        return { changes: [{ from: range.from, to: range.from + n }, { from: range.to - m, to: range.to }], range: EditorSelection.range(range.from, range.to - n - m) }
      }
      return { changes: [{ from: range.from, insert: open }, { from: range.to, insert: close }], range: EditorSelection.range(range.from + n, range.to + n) }
    }),
    { userEvent: 'input', scrollIntoView: true },
  )
  view.focus()
  return true
}
export const wrap = (mark: string) => wrapWith(mark, mark)

/** Replaces each selected text and keeps it selected. */
export function replaceSelected(view: EditorView, change: (text: string) => string) {
  const { state } = view
  view.dispatch(
    state.changeByRange((range) => {
      const insert = change(state.sliceDoc(range.from, range.to))
      return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.range(range.from, range.from + insert.length) }
    }),
    { userEvent: 'input' },
  )
}

export const CASES: [string, (text: string) => string][] = [
  ['UPPER CASE', (text) => text.toUpperCase()],
  ['lower case', (text) => text.toLowerCase()],
  ['Title Case', (text) => text.toLowerCase().replace(/\p{L}[\p{L}\p{M}\p{N}'’]*/gu, (word) => word[0].toUpperCase() + word.slice(1))],
  ['Sentence case', (text) => text.toLowerCase().replace(/(^|[.!?]\s+|\n\s*\n)([^\p{L}\p{N}]*)(\p{L})/gu, (_, start, between, letter) => start + between + letter.toUpperCase())],
]

const MARKS = ['***', '**', '*', '~~', '==', '`']
/** Removes bold, italic, strikethrough, highlight and code marks. */
export function withoutMarks(text: string) {
  for (let before = ''; before !== text; ) {
    before = text
    text = text.replace(/(\*\*\*|\*\*|\*|~~|==|`)(?=\S)(.*?\S)\1/g, '$2')
  }
  return text
}
export function clearFormat(view: EditorView) {
  // Marks right outside the selection belong to it.
  let { from, to } = trimmed(view, view.state.selection.main)
  for (let mark: string | undefined = ''; mark !== undefined; ) {
    mark = MARKS.find((m) => from >= m.length && view.state.sliceDoc(from - m.length, from) === m && view.state.sliceDoc(to, to + m.length) === m)
    if (mark) [from, to] = [from - mark.length, to + mark.length]
  }
  view.dispatch({ selection: { anchor: from, head: to } })
  replaceSelected(view, withoutMarks)
}

const PREFIX = /^(\s*)(?:#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?)?/

/** Starts every selected line with `prefix`, in place of a heading, list or quote mark; the same again removes it. */
export function setPrefix(view: EditorView, prefix: (index: number) => string) {
  const { state } = view
  const { from, to } = state.selection.main
  const lines = []
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) lines.push(state.doc.line(n))
  const full = lines.filter((l) => l.text.trim() || lines.length === 1)
  const has = full.every((l, i) => l.text.trimStart().startsWith(prefix(i)) && l.text.match(PREFIX)![0].trimStart() === prefix(i))
  view.dispatch({
    changes: full.map((l, i) => {
      const m = l.text.match(PREFIX)!
      return { from: l.from + m[1].length, to: l.from + m[0].length, insert: has ? '' : prefix(i) }
    }),
    userEvent: 'input',
  })
  view.focus()
}

export function insertLink(view: EditorView) {
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, to)
  view.dispatch({ changes: { from, to, insert: `[${text}](https://)` }, selection: text ? EditorSelection.range(from + text.length + 3, from + text.length + 11) : { anchor: from + 1 }, userEvent: 'input' })
  view.focus()
}

/** Inserts a block on its own lines, with an empty line before and after. */
export function insertTemplate(view: EditorView, template: string, from = view.state.selection.main.from, to = view.state.selection.main.to) {
  const { doc } = view.state
  const before = doc.sliceString(Math.max(0, from - 2), from)
  const after = doc.sliceString(to, to + 2)
  const start = from === 0 || before.endsWith('\n\n') || before === '\n' ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const end = to === doc.length ? '\n' : after.startsWith('\n\n') || after === '\n' ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  const cursor = template.indexOf('$0')
  const text = template.replace('$0', '')
  view.dispatch({ changes: { from, to, insert: start + text + end }, selection: { anchor: from + start.length + Math.max(0, cursor) }, scrollIntoView: true, userEvent: 'input' })
  view.focus()
}
