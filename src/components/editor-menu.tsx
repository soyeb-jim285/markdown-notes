import { redo, redoDepth, selectAll, undo, undoDepth } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import type { EditorView } from '@codemirror/view'
import { BoldIcon, CaseSensitiveIcon, ClipboardPasteIcon, CodeIcon, CopyIcon, HighlighterIcon, ItalicIcon, LinkIcon, NotebookTextIcon, PilcrowIcon, PlusIcon, Redo2Icon, RemoveFormattingIcon, ScissorsIcon, SearchIcon, StrikethroughIcon, TextSelectIcon, Undo2Icon } from 'lucide-react'
import { useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { toast } from 'sonner'
import { MOD } from '@/components/dialogs'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuShortcut, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from '@/components/ui/context-menu'
import { CASES, clearFormat, insertLink, insertTemplate, replaceSelected, setPrefix, wrap, wrapWith } from '@/lib/format'
import { TEMPLATES } from '@/lib/templates'

type Run = (view: EditorView) => unknown

const LINES: [string, (index: number) => string][] = [
  ['Heading 1', () => '# '], ['Heading 2', () => '## '], ['Heading 3', () => '### '], ['Heading 4', () => '#### '],
  ['List', () => '- '], ['Numbered list', (i) => `${i + 1}. `], ['Task list', () => '- [ ] '], ['Quote', () => '> '], ['Plain text', () => ''],
]
// A long press on a phone selects text and opens the phone's own menu. That is the better one there.
const touch = matchMedia('(hover: none)').matches

/** The right-click menu of the editor. Shift and right-click opens the menu of the browser, with its spelling suggestions. */
export function EditorMenu({ view, onFiles, children }: { view: RefObject<EditorView | null>; onFiles: (files: File[], view: EditorView) => void; children: ReactNode }) {
  const [now, setNow] = useState({ selected: false, undo: false, redo: false })
  // Runs once the menu is gone and the editor has the focus again. Otherwise the menu takes the focus back.
  const chosen = useRef<Run>(null)

  const onContextMenu = (e: MouseEvent) => {
    const v = view.current
    const mouse = e.button === 2
    if (!v || (mouse && e.shiftKey) || !(e.target as Element).closest('.cm-content')) return e.stopPropagation()
    if (mouse) {
      const at = v.posAtCoords({ x: e.clientX, y: e.clientY })
      if (at !== null && !v.state.selection.ranges.some((r) => !r.empty && r.from <= at && at <= r.to)) v.dispatch({ selection: { anchor: at } })
    }
    setNow({ selected: v.state.selection.ranges.some((r) => !r.empty), undo: undoDepth(v.state) > 0, redo: redoDepth(v.state) > 0 })
  }

  const paste = async (v: EditorView) => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const image = item.types.find((type) => type.startsWith('image/'))
        if (item.types.includes('text/plain')) {
          const text = await (await item.getType('text/plain')).text()
          v.dispatch(v.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true })
        } else if (image) onFiles([new File([await item.getType(image)], `image.${image.slice(6)}`, { type: image })], v)
      }
    } catch {
      toast.error('The browser did not allow pasting from the menu.', { description: `Press ${MOD} V instead.` })
    }
  }

  const item = (label: string, icon: ReactNode, run: Run, keys?: string, disabled?: boolean) => (
    <ContextMenuItem key={label} disabled={disabled} onSelect={() => void (chosen.current = run)}>
      {icon}{label}{keys && <ContextMenuShortcut className="pl-6 tracking-normal">{keys}</ContextMenuShortcut>}
    </ContextMenuItem>
  )
  const sub = (label: string, icon: ReactNode, items: ReactNode, className?: string) => (
    <ContextMenuSub>
      <ContextMenuSubTrigger>{icon}{label}</ContextMenuSubTrigger>
      <ContextMenuSubContent className={className}>{items}</ContextMenuSubContent>
    </ContextMenuSub>
  )

  return (
    <ContextMenu>
      <div className="h-full min-h-0" onContextMenuCapture={onContextMenu}>
        <ContextMenuTrigger asChild disabled={touch} className="select-text">{children}</ContextMenuTrigger>
      </div>
      <ContextMenuContent
        className="w-60 data-closed:animate-none"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          const run = chosen.current
          chosen.current = null
          view.current?.focus()
          if (view.current) run?.(view.current)
        }}
      >
        {/* The old command is the only one that also works without https, and the editor adds its own rules to it. */}
        {item('Cut', <ScissorsIcon />, () => document.execCommand('cut'), `${MOD} X`, !now.selected)}
        {item('Copy', <CopyIcon />, () => document.execCommand('copy'), `${MOD} C`, !now.selected)}
        {item('Paste', <ClipboardPasteIcon />, paste, `${MOD} V`)}
        <ContextMenuSeparator />
        {now.selected ? (
          <>
            {item('Bold', <BoldIcon />, wrap('**'), `${MOD} B`)}
            {item('Italic', <ItalicIcon />, wrap('*'), `${MOD} I`)}
            {item('Strikethrough', <StrikethroughIcon />, wrap('~~'), `${MOD} Shift X`)}
            {item('Highlight', <HighlighterIcon />, wrap('=='))}
            {item('Code', <CodeIcon />, wrap('`'), `${MOD} E`)}
            {item('Clear formatting', <RemoveFormattingIcon />, clearFormat)}
            <ContextMenuSeparator />
            {item('Link', <LinkIcon />, insertLink)}
            {item('Link to a note', <NotebookTextIcon />, wrapWith('[[', ']]'))}
            {sub('Change case', <CaseSensitiveIcon />, CASES.map(([label, change]) => item(label, null, (v) => replaceSelected(v, change))))}
          </>
        ) : (
          sub('Insert', <PlusIcon />, [...new Set(TEMPLATES.map((t) => t.group))].map((group) => (
            <div key={group} role="group" aria-label={group}>
              <ContextMenuLabel>{group}</ContextMenuLabel>
              {TEMPLATES.filter((t) => t.group === group).map((t) => item(t.name, null, (v) => insertTemplate(v, t.text)))}
            </div>
          )), 'max-h-[70dvh] w-52 overflow-y-auto')
        )}
        {sub('Turn into', <PilcrowIcon />, LINES.map(([label, prefix]) => item(label, null, (v) => setPrefix(v, prefix))))}
        <ContextMenuSeparator />
        {item('Undo', <Undo2Icon />, undo, `${MOD} Z`, !now.undo)}
        {item('Redo', <Redo2Icon />, redo, `${MOD} ${MOD === 'Ctrl' ? 'Y' : 'Shift Z'}`, !now.redo)}
        {item('Select all', <TextSelectIcon />, selectAll, `${MOD} A`)}
        {item('Find and replace', <SearchIcon />, openSearchPanel, `${MOD} F`)}
      </ContextMenuContent>
    </ContextMenu>
  )
}
