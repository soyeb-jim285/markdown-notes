import type { EditorView } from '@codemirror/view'
import { useCallback, useEffect, useRef, type RefObject } from 'react'

type Side = 'editor' | 'preview'

/** The source line at the top of the editor, with a fraction for the part of a wrapped line. */
function editorLine(view: EditorView) {
  const top = view.scrollDOM.scrollTop - view.documentPadding.top
  const block = view.lineBlockAtHeight(Math.max(0, top))
  return view.state.doc.lineAt(block.from).number - 1 + Math.min(1, Math.max(0, (top - block.top) / block.height))
}
function scrollEditor(view: EditorView, line: number) {
  const number = Math.min(view.state.doc.lines, Math.floor(line) + 1)
  const block = view.lineBlockAt(view.state.doc.line(number).from)
  view.scrollDOM.scrollTop = block.top + view.documentPadding.top + block.height * (line % 1)
}

type Mark = { line: number; top: number }
/** The blocks of the preview around a value, found by line or by height. */
function around(preview: HTMLElement, key: keyof Mark, value: number, lastLine: number): [Mark, Mark] {
  const origin = preview.getBoundingClientRect().top - preview.scrollTop
  let before: Mark = { line: 0, top: 0 }
  for (const element of preview.querySelectorAll<HTMLElement>('.block-line')) {
    const mark = { line: Number(element.dataset.line), top: element.getBoundingClientRect().top - origin }
    if (mark[key] > value) return [before, mark]
    before = mark
  }
  return [before, { line: Math.max(lastLine, before.line + 1), top: preview.scrollHeight }]
}
const GAP = 24 // air above a block that was scrolled to

const atEnd = (e: HTMLElement) => e.scrollTop > 0 && e.scrollTop + e.clientHeight >= e.scrollHeight - 2

/** Keeps the same source line at the top of both panels. The side under the pointer or with the focus leads. */
export function useScrollSync({ editor, preview, enabled, content }: { editor: EditorView | null; preview: RefObject<HTMLElement | null>; enabled: boolean; content: unknown }) {
  const leader = useRef<Side>('editor')

  const follow = useCallback(() => {
    const target = preview.current
    if (!editor || !target) return
    const lines = editor.state.doc.lines
    if (leader.current === 'editor') {
      if (atEnd(editor.scrollDOM)) return void (target.scrollTop = target.scrollHeight)
      const line = editorLine(editor)
      if (line <= 0) return void (target.scrollTop = 0)
      const [a, b] = around(target, 'line', line, lines)
      target.scrollTop = a.top + ((line - a.line) / (b.line - a.line || 1)) * (b.top - a.top) - GAP
    } else {
      if (atEnd(target)) return void (editor.scrollDOM.scrollTop = editor.scrollDOM.scrollHeight)
      if (target.scrollTop <= 0) return void (editor.scrollDOM.scrollTop = 0)
      const top = target.scrollTop + GAP
      const [a, b] = around(target, 'top', top, lines)
      scrollEditor(editor, a.line + ((top - a.top) / (b.top - a.top || 1)) * (b.line - a.line))
    }
  }, [editor, preview])

  useEffect(() => {
    const target = preview.current
    if (!editor || !target || !enabled) return
    const sides: [Side, HTMLElement][] = [['editor', editor.scrollDOM], ['preview', target]]
    const undo = sides.flatMap(([side, element]) => {
      const lead = () => void (leader.current = side)
      let frame = 0
      const onScroll = () => {
        if (leader.current !== side || frame) return
        frame = requestAnimationFrame(() => {
          frame = 0
          follow()
        })
      }
      const starts = ['wheel', 'pointerdown', 'pointermove', 'touchstart', 'keydown'] as const
      starts.forEach((name) => element.addEventListener(name, lead, { passive: true }))
      element.addEventListener('scroll', onScroll, { passive: true })
      return [() => {
        starts.forEach((name) => element.removeEventListener(name, lead))
        element.removeEventListener('scroll', onScroll)
        cancelAnimationFrame(frame)
      }]
    })
    follow()
    return () => undo.forEach((f) => f())
  }, [editor, enabled, follow, preview])

  // New blocks can have another height, so the preview is lined up again while the editor leads.
  useEffect(() => {
    if (enabled && leader.current === 'editor') follow()
  }, [content, enabled, follow])

  /** Goes to a line in both panels, also when they do not scroll together. */
  const toLine = useCallback(
    (line: number) => {
      const target = preview.current
      if (target) {
        const [a, b] = around(target, 'line', line, Infinity)
        target.scrollTop = (a.line === line ? a.top : b.top) - GAP
      }
      if (editor) {
        const at = editor.state.doc.line(Math.min(editor.state.doc.lines, line + 1)).from
        editor.dispatch({ selection: { anchor: at } })
        scrollEditor(editor, line)
        // Heights far away are estimates until they are drawn, so aim a second time.
        requestAnimationFrame(() => scrollEditor(editor, line))
      }
    },
    [editor, preview],
  )
  return { toLine }
}
