import { DownloadIcon, EllipsisIcon, FileCode2Icon, FilePlus2Icon, KeyboardIcon, MonitorIcon, MoonIcon, PencilLineIcon, PinIcon, PinOffIcon, SearchIcon, SettingsIcon, SunIcon, Trash2Icon, UploadIcon, XIcon } from 'lucide-react'
import { useEffect, useState, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api, type NoteSummary, type SearchResults, type User } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useDebounced } from '@/lib/storage'
import { setTheme, useTheme, type Theme } from '@/lib/theme'

type Actions = {
  open: (id: string) => void
  create: () => void
  rename: (id: string) => void
  pin: (note: NoteSummary) => void
  remove: (note: NoteSummary) => void
  download: (id: string) => void
  importFiles: () => void
  help: () => void
}

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const when = (iso: string) => {
  const date = new Date(iso)
  return date.toDateString() === new Date().toDateString() ? time.format(date) : day.format(date)
}

export function NoteList({ notes, current, user, searchRef, actions }: { notes: NoteSummary[] | null; current?: string; user: User | null; searchRef: RefObject<HTMLInputElement | null>; actions: Actions }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResults['results'] | null>(null)
  const [failed, setFailed] = useState(false)
  const q = useDebounced(query.trim(), 150)
  useEffect(() => {
    if (!q) return setResults(null)
    const abort = new AbortController()
    api.search(q, abort.signal).then(
      (found) => {
        if (abort.signal.aborted) return
        setResults(found.results)
        setFailed(false)
      },
      () => !abort.signal.aborted && setFailed(true),
    )
    return () => abort.abort()
    // `notes` is here so that the result follows edits.
  }, [q, notes])

  const row = (note: NoteSummary | SearchResults['results'][number]) => (
    <SidebarMenuItem key={note.id}>
      <SidebarMenuButton isActive={note.id === current} onClick={() => actions.open(note.id)} className={cn('note-row h-auto flex-col items-stretch gap-0 py-2 pr-8 [@media(hover:hover)]:pr-2!', note.id !== current && 'hover:bg-sidebar-accent/45')} aria-current={note.id === current ? 'page' : undefined}>
        <span className="flex items-baseline gap-2">
          <span className={cn('truncate', note.id === current ? 'font-semibold' : 'font-medium')}>{note.title || 'Untitled'}</span>
          <time className="ml-auto shrink-0 text-xs text-muted-foreground" dateTime={note.updatedAt}>{when(note.updatedAt)}</time>
        </span>
        <span className="truncate text-xs text-muted-foreground">{'snippet' in note ? <Marked text={note.snippet} words={q} /> : note.excerpt || 'Empty note'}</span>
      </SidebarMenuButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction showOnHover aria-label={`Actions for ${note.title || 'Untitled'}`}><EllipsisIcon /></SidebarMenuAction>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="w-44" onCloseAutoFocus={(e) => e.preventDefault()}>
          <NoteActions note={{ excerpt: '', ...note }} actions={actions} />
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  )
  const pinned = notes?.filter((n) => n.pinned) ?? []
  const others = notes?.filter((n) => !n.pinned) ?? []

  return (
    <Sidebar>
      <SidebarHeader className="gap-3 px-3 pt-3">
        <div className="flex h-8 items-center justify-between">
          <p className="wordmark">Notes</p>
          <div className="flex">
            <Tooltip>
              <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Import .md files" onClick={actions.importFiles}><UploadIcon /></Button></TooltipTrigger>
              <TooltipContent>Import .md files</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild><Button size="icon-sm" className="ml-1" aria-label="New note" onClick={actions.create}><FilePlus2Icon /></Button></TooltipTrigger>
              <TooltipContent>New note</TooltipContent>
            </Tooltip>
          </div>
        </div>
        <InputGroup className="bg-background">
          <InputGroupAddon><SearchIcon /></InputGroupAddon>
          <InputGroupInput ref={searchRef} aria-label="Search notes" placeholder="Search titles and text" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
          {query && <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setQuery('')}><XIcon /></InputGroupButton></InputGroupAddon>}
        </InputGroup>
      </SidebarHeader>
      <SidebarContent>
        {query.trim() && results ? (
          <SidebarGroup>
            <SidebarGroupLabel aria-live="polite">{results.length === 1 ? '1 note found' : `${results.length} notes found`}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>{results.map(row)}</SidebarMenu>
              {!results.length && <p className="px-2 py-3 text-sm text-muted-foreground">No note has all of these words. Try fewer or shorter ones.</p>}
            </SidebarGroupContent>
          </SidebarGroup>
        ) : (
          <>
            {pinned.length > 0 && <SidebarGroup><SidebarGroupLabel>Pinned</SidebarGroupLabel><SidebarGroupContent><SidebarMenu>{pinned.map(row)}</SidebarMenu></SidebarGroupContent></SidebarGroup>}
            {others.length > 0 && <SidebarGroup><SidebarGroupLabel>Last changed</SidebarGroupLabel><SidebarGroupContent><SidebarMenu>{others.map(row)}</SidebarMenu></SidebarGroupContent></SidebarGroup>}
            {notes?.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No notes yet. Create one, or import .md files.</p>}
          </>
        )}
        {failed && query && <p className="px-4 py-3 text-sm text-destructive">The search did not work. The server may be down.</p>}
      </SidebarContent>
      <SidebarFooter className="border-t">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton className="h-10" aria-label="Settings">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground" aria-hidden>{user?.name[0] ?? '?'}</span>
              <span className="truncate" data-testid="user-name">{user?.name ?? 'Not connected'}</span>
              <SettingsIcon className="ml-auto text-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-60">
            <DropdownMenuLabel>Appearance</DropdownMenuLabel>
            <ThemeChoice />
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={actions.help}><KeyboardIcon /> Keyboard shortcuts</DropdownMenuItem>
            <DropdownMenuItem asChild><a href="/api/docs" target="_blank" rel="noreferrer"><FileCode2Icon /> API documentation</a></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

export function NoteActions({ note, actions }: { note: NoteSummary; actions: Actions }) {
  return (
    <>
      <DropdownMenuItem onSelect={() => actions.rename(note.id)}><PencilLineIcon /> Rename</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => actions.pin(note)}>{note.pinned ? <><PinOffIcon /> Unpin</> : <><PinIcon /> Pin to top</>}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => actions.download(note.id)}><DownloadIcon /> Download .md</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(note)}><Trash2Icon /> Delete</DropdownMenuItem>
    </>
  )
}

function ThemeChoice() {
  const { theme } = useTheme()
  return (
    <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
      <DropdownMenuRadioItem value="light"><SunIcon /> Light</DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="dark"><MoonIcon /> Dark</DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="system"><MonitorIcon /> Same as the system</DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  )
}

function Marked({ text, words }: { text: string; words: string }) {
  const pattern = words.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  if (!pattern) return text
  return text.split(new RegExp(`(${pattern})`, 'gi')).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}
