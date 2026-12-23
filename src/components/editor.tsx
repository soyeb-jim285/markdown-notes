import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { yamlFrontmatter } from '@codemirror/lang-yaml'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { EditorState } from '@codemirror/state'
import { drawSelection, dropCursor, EditorView, highlightActiveLine, keymap, placeholder } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { useEffect, useRef, type RefObject } from 'react'
import { EditorMenu } from '@/components/editor-menu'
import { insertTemplate, wrap } from '@/lib/format'
import { TEMPLATES } from '@/lib/templates'

const colours = HighlightStyle.define([
  { tag: t.heading1, fontWeight: '700', fontSize: '1.3em', color: 'var(--foreground)' },
  { tag: t.heading2, fontWeight: '700', fontSize: '1.15em', color: 'var(--foreground)' },
  { tag: t.heading, fontWeight: '700', color: 'var(--foreground)' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--primary)' },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName, t.meta, t.comment], color: 'var(--muted-foreground)' },
  { tag: [t.monospace, t.string], color: 'var(--code-string)' },
  { tag: [t.keyword, t.operatorKeyword, t.tagName, t.atom, t.bool], color: 'var(--code-keyword)' },
  { tag: [t.number, t.attributeName, t.propertyName], color: 'var(--code-number)' },
  { tag: [t.function(t.variableName), t.typeName, t.className], color: 'var(--code-name)' },
])

function complete(titles: RefObject<string[]>) {
  return (context: CompletionContext): CompletionResult | null => {
    const link = context.matchBefore(/\[\[[^[\]|#\n]*$/)
    if (link) {
      return {
        from: link.from + 2,
        options: [...new Set(titles.current)].filter(Boolean).map((title) => ({
          label: title,
          type: 'text',
          apply: (view, _completion, from, to) => {
            const closed = view.state.sliceDoc(to, to + 2) === ']]'
            view.dispatch({ changes: { from, to: closed ? to + 2 : to, insert: `${title}]]` }, selection: { anchor: from + title.length + 2 } })
          },
        })),
        validFor: /^[^[\]|#\n]*$/,
      }
    }
    const slash = context.matchBefore(/^\s*\/[\w ]*$/)
    if (!slash) return null
    const from = slash.from + slash.text.indexOf('/')
    return {
      from,
      // The slash is part of the label only so that typing keeps matching.
      options: TEMPLATES.map((template) => ({
        label: `/${template.name}`, displayLabel: template.name, detail: template.hint, section: template.group,
        apply: (view: EditorView, _: unknown, start: number, end: number) => insertTemplate(view, template.text, start, end),
      })),
      validFor: /^\/[\w ]*$/,
    }
  }
}

type Props = {
  /** "id:count". Changes when another text is loaded, and then a new undo history starts. */
  documentKey: string
  content: string
  titles: string[]
  onChange: (content: string) => void
  onFiles: (files: File[], view: EditorView) => void
  onView: (view: EditorView | null) => void
}

export default function Editor({ documentKey, content, titles, onChange, onFiles, onView }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  // The editor lives longer than a render, so it reads the current props through a ref.
  const props = useRef({ onChange, onFiles })
  const titleList = useRef(titles)
  useEffect(() => {
    props.current = { onChange, onFiles }
    titleList.current = titles
  })

  const makeState = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        history(),
        drawSelection(),
        dropCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        closeBrackets(),
        autocompletion({ override: [complete(titleList)], icons: false }),
        yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages }) }),
        indentUnit.of('  '),
        syntaxHighlighting(colours),
        EditorView.lineWrapping,
        EditorState.allowMultipleSelections.of(true),
        placeholder('Write in Markdown. Type / to insert a block, [[ to link a note.'),
        EditorView.contentAttributes.of({ 'aria-label': 'Note text in Markdown', spellcheck: 'true', autocapitalize: 'sentences' }),
        keymap.of([
          { key: 'Mod-b', run: wrap('**') },
          { key: 'Mod-i', run: wrap('*') },
          { key: 'Mod-e', run: wrap('`') },
          { key: 'Mod-Shift-x', run: wrap('~~') },
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...defaultKeymap,
          // Escape, then Tab, leaves the editor by keyboard.
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) props.current.onChange(update.state.doc.toString())
        }),
        EditorView.domEventHandlers({
          paste: (event, v) => take(event, event.clipboardData, v),
          drop: (event, v) => take(event, event.dataTransfer, v),
        }),
      ],
    })
  const take = (event: Event, data: DataTransfer | null, v: EditorView) => {
    const files = [...(data?.files ?? [])]
    if (!files.length) return false
    event.preventDefault()
    if (event instanceof DragEvent) {
      const at = v.posAtCoords({ x: event.clientX, y: event.clientY })
      if (at !== null) v.dispatch({ selection: { anchor: at } })
    }
    props.current.onFiles(files, v)
    return true
  }

  useEffect(() => {
    view.current = new EditorView({ parent: host.current!, state: makeState(content) })
    onView(view.current)
    return () => {
      view.current?.destroy()
      view.current = null
      onView(null)
    }
  }, [])

  const shown = useRef(documentKey)
  useEffect(() => {
    if (shown.current === documentKey) return
    const sameNote = shown.current.split(':')[0] === documentKey.split(':')[0]
    shown.current = documentKey
    const top = view.current!.scrollDOM.scrollTop
    view.current!.setState(makeState(content))
    view.current!.scrollDOM.scrollTop = sameNote ? top : 0
  }, [documentKey])

  return (
    <EditorMenu view={view} onFiles={onFiles}>
      <div ref={host} className="editor h-full min-h-0" />
    </EditorMenu>
  )
}
