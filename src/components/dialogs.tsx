import { useState } from 'react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Note, NoteSummary } from '@/lib/api'
import { isMac } from '@/lib/storage'

export const MOD = isMac ? '⌘' : 'Ctrl'
const ALT = isMac ? '⌥' : 'Alt'
export const KEYS = {
  palette: [MOD, 'K'], new: [ALT, 'N'], save: [MOD, 'S'], view: [MOD, '.'], sidebar: [MOD, '\\'], search: [MOD, 'Shift', 'F'], help: [MOD, '/'],
}

export type Action = { name: string; keys?: string[]; run: () => void }

export function Palette({ open, onOpenChange, notes, actions, onNote, onSearch }: { open: boolean; onOpenChange: (open: boolean) => void; notes: NoteSummary[]; actions: Action[]; onNote: (id: string) => void; onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('')
  const run = (action: () => void) => {
    onOpenChange(false)
    setQuery('')
    // The dialog gives the focus back when it closes. An action that moves the focus must come after that.
    setTimeout(action)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-1/4 translate-y-0 overflow-hidden p-0" showCloseButton={false}>
        <DialogHeader className="sr-only">
          <DialogTitle>Go to a note or run a command</DialogTitle>
          <DialogDescription>Type to filter, arrow keys to choose, Enter to run.</DialogDescription>
        </DialogHeader>
        <Command>
          <CommandInput placeholder="Go to a note or run a command" value={query} onValueChange={setQuery} />
          <CommandList className="max-h-96">
            <CommandEmpty>Nothing has this name.</CommandEmpty>
            <CommandGroup heading="Notes">
              {/* ponytail: the first 300 notes only, to keep typing fast. The rest is found by the text search below. */}
              {notes.slice(0, 300).map((n) => <CommandItem key={n.id} value={`${n.title || 'Untitled'} ${n.id}`} onSelect={() => run(() => onNote(n.id))}><span className="truncate">{n.title || 'Untitled'}</span></CommandItem>)}
            </CommandGroup>
            <CommandGroup heading="Commands">
              {actions.map((a) => <CommandItem key={a.name} value={a.name} onSelect={() => run(a.run)}>{a.name}{a.keys && <CommandShortcut className="tracking-normal">{a.keys.join(' ')}</CommandShortcut>}</CommandItem>)}
            </CommandGroup>
            {query.trim() && (
              <CommandGroup heading="Text" forceMount>
                <CommandItem forceMount value={`search ${query}`} onSelect={() => run(() => onSearch(query))}>Search all notes for “{query.trim()}”</CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

const SHORTCUTS: [string, [string, string[]][]][] = [
  ['Everywhere', [['Go to a note or run a command', KEYS.palette], ['New note', KEYS.new], ['Search all notes', KEYS.search], ['Save now', KEYS.save], ['Switch between editor, both and preview', KEYS.view], ['Show or hide the notes list', KEYS.sidebar], ['This help', KEYS.help]]],
  ['In the editor', [['Bold', [MOD, 'B']], ['Italic', [MOD, 'I']], ['Code', [MOD, 'E']], ['Strikethrough', [MOD, 'Shift', 'X']], ['Find and replace', [MOD, 'F']], ['Insert a block', ['/']], ['Menu of the browser', ['Shift', 'Right-click']], ['Link a note', ['[', '[']], ['Leave the editor', ['Esc', 'Tab']]]],
  ['On a diagram, plot, chart or image', [['Zoom in, zoom out', ['+', '-']], ['Zoom at the pointer', [MOD, 'Wheel']], ['Move', ['Arrows']], ['Reset', ['0']], ['Fill the window', ['F']], ['Back to the note', ['Esc']]]],
  ['On the divider', [['Move it', ['←', '→']], ['Collapse or restore the editor', ['Enter']]]],
]

export function Help({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>What you can write is shown in the note “Everything you can write”.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
          {SHORTCUTS.map(([group, items]) => (
            <section key={group}>
              <h3 className="mb-1 font-medium">{group}</h3>
              <dl className="text-sm">
                {items.map(([name, keys]) => (
                  <div key={name} className="flex items-center justify-between gap-4 border-b py-1.5 last:border-0">
                    <dt className="text-muted-foreground">{name}</dt>
                    <dd><KbdGroup>{keys.map((k, i) => <Kbd key={i}>{k}</Kbd>)}</KbdGroup></dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function ConflictDialog({ mine, theirs, onResolve }: { mine: { title: string; content: string }; theirs: Note; onResolve: (choice: 'mine' | 'theirs' | 'both') => void }) {
  const version = (title: string, content: string) => (
    <div className="h-64 overflow-auto rounded-md border bg-muted/40 p-3">
      <p className="mb-2 font-medium">{title || 'Untitled'}</p>
      <pre className="font-mono text-xs whitespace-pre-wrap">{content || 'Empty'}</pre>
    </div>
  )
  return (
    <Dialog open>
      <DialogContent className="sm:max-w-2xl" showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>This note was changed somewhere else</DialogTitle>
          <DialogDescription>Another tab or device saved it after you opened it here. Nothing is lost yet. Choose what to keep.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="mine">
          <TabsList><TabsTrigger value="mine">Your version</TabsTrigger><TabsTrigger value="theirs">Saved version</TabsTrigger></TabsList>
          <TabsContent value="mine">{version(mine.title, mine.content)}</TabsContent>
          <TabsContent value="theirs">{version(theirs.title, theirs.content)}</TabsContent>
        </Tabs>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => onResolve('theirs')}>Use the saved version</Button>
          <Button variant="outline" onClick={() => onResolve('mine')}>Overwrite with yours</Button>
          <Button onClick={() => onResolve('both')}>Keep both</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function Confirm({ title, text, action, onConfirm, onClose }: { title: string; text: string; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
