import type { EditorView } from '@codemirror/view'
import { ChevronsLeftIcon, ChevronsRightIcon, CircleAlertIcon, CloudOffIcon, Columns2Icon, EllipsisIcon, EyeIcon, FilePlus2Icon, ListTreeIcon, PencilIcon, RefreshCwIcon, UploadIcon } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useGroupRef } from 'react-resizable-panels'
import { toast } from 'sonner'
import { Confirm, ConflictDialog, Help, KEYS, Palette, type Action } from '@/components/dialogs'
import { NoteActions, NoteList } from '@/components/note-list'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { api, onSignedOut, type Backlinks, type Note, type NoteSummary, type User } from '@/lib/api'
import { downloadBlob } from '@/lib/download'
import { render, slugify, type Rendered } from '@/lib/markdown'
import { useScrollSync } from '@/lib/scroll-sync'
import { Session } from '@/lib/session'
import { setTheme } from '@/lib/theme'
import { useDebounced, useMedia, useStored } from '@/lib/storage'
import { toggleTask } from '@/lib/tasks'

// Large parts that arrive a moment after the frame of the page.
const Editor = lazy(() => import('@/components/editor'))
const FormatBar = lazy(() => import('@/components/format-bar').then((m) => ({ default: m.FormatBar })))
const Preview = lazy(() => import('@/components/preview').then((m) => ({ default: m.Preview })))

type View = 'editor' | 'both' | 'preview'
const MAX_IMAGE = 10 * 1024 * 1024
const MAX_TEXT = 500_000
const explain = (error: unknown) => (error instanceof Error ? error.message : String(error))
const byDate = (a: NoteSummary, b: NoteSummary) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)
const summary = ({ content: _, ...rest }: Note): NoteSummary => rest

function readPath() {
  const id = location.pathname.match(/^\/n\/([\w-]+)$/)?.[1]
  return { id, heading: location.hash ? decodeURIComponent(location.hash.slice(1)) : undefined }
}

export function App() {
  const [sidebarOpen, setSidebarOpen] = useStored('sidebar', true)
  return (
    <TooltipProvider delayDuration={400}>
      <SidebarProvider open={sidebarOpen} onOpenChange={setSidebarOpen} className="h-dvh min-h-0">
        <Workspace />
      </SidebarProvider>
      <Toaster position="bottom-center" />
    </TooltipProvider>
  )
}

function Workspace() {
  const [user, setUser] = useState<User | null>(null)
  const [notes, setNotes] = useState<NoteSummary[] | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const [palette, setPalette] = useState(false)
  const [help, setHelp] = useState(false)
  const [newNote, setNewNote] = useState<string | null>(null)
  const [view, setView] = useStored<View>('view', 'both')
  const [target, setTarget] = useState<{ heading: string } | null>(null)
  const sidebar = useSidebar()
  const searchRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef<HTMLInputElement>(null)
  const sessionRef = useRef(session)
  sessionRef.current = session

  const put = useCallback((note: Note) => setNotes((old) => [summary(note), ...(old ?? []).filter((n) => n.id !== note.id)].sort(byDate)), [])

  const show = useCallback(
    (note: Note | null, heading?: string, history: 'push' | 'replace' | 'none' = 'push') => {
      void sessionRef.current?.save()
      setSession(note && new Session(note, put))
      setTarget(heading ? { heading } : null)
      setProblem(null)
      const path = note ? `/n/${note.id}${heading ? `#${encodeURIComponent(heading)}` : ''}` : '/'
      if (history === 'push') window.history.pushState(null, '', path)
      if (history === 'replace') window.history.replaceState(null, '', path)
      if (note) localStorage.setItem('last-note', note.id)
    },
    [put],
  )
  const open = useCallback(
    async (id: string, heading?: string, history: 'push' | 'replace' | 'none' = 'push') => {
      sidebar.setOpenMobile(false)
      if (sessionRef.current?.state.saved.id === id) return heading ? setTarget({ heading }) : undefined
      try {
        show(await api.note(id), heading, history)
      } catch (error) {
        toast.error('The note could not be opened.', { description: explain(error) })
        throw error
      }
    },
    [show, sidebar.setOpenMobile],
  )
  const openQuietly = useCallback((id: string, heading?: string) => void open(id, heading).catch(() => {}), [open])

  const load = useCallback(async () => {
    try {
      const [me, all] = await Promise.all([api.me(), api.allNotes()])
      setUser(me)
      setNotes(all)
      setProblem(null)
      return all
    } catch (error) {
      setProblem(explain(error))
    }
  }, [])

  const start = useCallback(async () => {
    const all = await load()
    if (!all) return
    const { id, heading } = readPath()
    const last = localStorage.getItem('last-note')
    const first = id ?? all.find((n) => n.id === last)?.id ?? all[0]?.id
    if (first) await open(first, heading, 'replace').catch(() => all[0] && first !== all[0].id && openQuietly(all[0].id))
  }, [load, open, openQuietly])

  useEffect(() => {
    onSignedOut(() => setSignedOut(true))
    void start()
  }, [])

  useEffect(() => {
    const onPop = () => {
      const { id, heading } = readPath()
      if (id) void open(id, heading, 'none').catch(() => {})
    }
    // Coming back to this tab: take over what other tabs did.
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return
      void sessionRef.current?.refresh()
      api.allNotes().then(setNotes, () => {})
    }
    const onOnline = () => void sessionRef.current?.save()
    const onLeave = () => void sessionRef.current?.save(true)
    addEventListener('popstate', onPop)
    addEventListener('focus', onFocus)
    addEventListener('online', onOnline)
    addEventListener('pagehide', onLeave)
    return () => {
      removeEventListener('popstate', onPop)
      removeEventListener('focus', onFocus)
      removeEventListener('online', onOnline)
      removeEventListener('pagehide', onLeave)
    }
  }, [open])

  const focusTitle = () => {
    const field = document.getElementById('note-title') as HTMLInputElement | null
    field?.focus()
    field?.select()
  }
  const create = useCallback(
    async (title = '', content = '') => {
      try {
        const note = await api.create({ title, content })
        put(note)
        show(note)
        sidebar.setOpenMobile(false)
        if (!title) setTimeout(focusTitle, 50)
      } catch (error) {
        toast.error('The note could not be created.', { description: explain(error) })
      }
    },
    [put, show, sidebar.setOpenMobile],
  )
  const remove = useCallback(
    async (note: NoteSummary) => {
      try {
        if (sessionRef.current?.state.saved.id === note.id) await sessionRef.current.save()
        await api.remove(note.id)
      } catch (error) {
        return void toast.error('The note could not be deleted.', { description: explain(error) })
      }
      const rest = (notes ?? []).filter((n) => n.id !== note.id)
      setNotes((old) => (old ?? []).filter((n) => n.id !== note.id))
      if (sessionRef.current?.state.saved.id === note.id) {
        setSession((sessionRef.current = null))
        if (rest[0]) openQuietly(rest[0].id)
        else show(null)
      }
      toast(`“${note.title || 'Untitled'}” deleted`, {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: () =>
            api.restore(note.id).then(
              (restored) => {
                put(restored)
                openQuietly(restored.id)
              },
              (error) => toast.error('The note could not be restored.', { description: explain(error) }),
            ),
        },
      })
    },
    [notes, openQuietly, put, show],
  )
  const download = useCallback(async (id: string) => {
    try {
      const own = sessionRef.current?.state
      const { title, content } = own?.saved.id === id ? own : await api.note(id)
      downloadBlob(new Blob([content], { type: 'text/markdown' }), `${title || 'Untitled'}.md`)
    } catch (error) {
      toast.error('The note could not be downloaded.', { description: explain(error) })
    }
  }, [])
  const importNotes = useCallback(
    async (files: File[]) => {
      let last: Note | undefined
      let count = 0
      for (const file of files) {
        try {
          const content = await file.text()
          if (content.length > MAX_TEXT) throw new Error('It is longer than 500,000 characters.')
          if (content.includes('\0')) throw new Error('It is not a text file.')
          put((last = await api.create({ title: file.name.replace(/\.(md|markdown|txt)$/i, '').slice(0, 200), content })))
          count++
        } catch (error) {
          toast.error(`“${file.name}” was not imported.`, { description: explain(error) })
        }
      }
      if (last) {
        show(last)
        toast.success(count === 1 ? 'Note imported' : `${count} notes imported`)
      }
    },
    [put, show],
  )
  const listActions = useMemo(
    () => ({
      open: openQuietly,
      create: () => void create(),
      rename: (id: string) => void open(id).then(() => setTimeout(focusTitle, 50), () => {}),
      pin: (note: NoteSummary) => void api.pin(note.id, !note.pinned).then((saved) => setNotes((old) => (old ?? []).map((n) => (n.id === saved.id ? { ...n, pinned: saved.pinned } : n)).sort(byDate)), (error) => toast.error('The note could not be pinned.', { description: explain(error) })),
      remove: (note: NoteSummary) => void remove(note),
      download: (id: string) => void download(id),
      importFiles: () => filesRef.current?.click(),
      help: () => setHelp(true),
    }),
    [create, download, open, openQuietly, remove],
  )

  const focusSearch = (query?: string) => {
    if (sidebar.isMobile) sidebar.setOpenMobile(true)
    else sidebar.setOpen(true)
    setTimeout(() => {
      const field = searchRef.current
      if (!field) return
      field.focus()
      if (query === undefined) return field.select()
      // React listens to the native event, so the list filters as if this was typed.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, query)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }, 60)
  }
  const nextView = () => setView((v) => (v === 'both' ? 'editor' : v === 'editor' ? 'preview' : 'both'))
  const current = session && notes?.find((n) => n.id === session.state.saved.id)
  const commands: Action[] = [
    { name: 'New note', keys: KEYS.new, run: () => void create() },
    ...(current
      ? [
          { name: 'Rename this note', run: focusTitle },
          { name: current.pinned ? 'Unpin this note' : 'Pin this note to the top', run: () => listActions.pin(current) },
          { name: 'Download this note as .md', run: () => listActions.download(current.id) },
          { name: 'Delete this note', run: () => listActions.remove(current) },
        ]
      : []),
    { name: 'Import .md files', run: listActions.importFiles },
    { name: 'Show editor and preview', keys: KEYS.view, run: () => setView('both') },
    { name: 'Show only the editor', run: () => setView('editor') },
    { name: 'Show only the preview', run: () => setView('preview') },
    { name: 'Show or hide the notes list', keys: KEYS.sidebar, run: sidebar.toggleSidebar },
    { name: 'Search all notes', keys: KEYS.search, run: () => focusSearch() },
    { name: 'Light appearance', run: () => setTheme('light') },
    { name: 'Dark appearance', run: () => setTheme('dark') },
    { name: 'Appearance of the system', run: () => setTheme('system') },
    { name: 'Keyboard shortcuts', keys: KEYS.help, run: () => setHelp(true) },
    { name: 'API documentation', run: () => void window.open('/api/docs', '_blank', 'noopener') },
  ]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      const action =
        mod && !e.altKey && !e.shiftKey ? { k: () => setPalette((p) => !p), s: () => void sessionRef.current?.save(), '.': nextView, '/': () => setHelp((h) => !h) }[key]
        : mod && e.shiftKey && key === 'f' ? () => focusSearch()
        : e.altKey && !mod && !e.shiftKey && e.code === 'KeyN' ? () => void create()
        : undefined
      if (!action) return
      e.preventDefault()
      e.stopPropagation()
      action()
    }
    // Capture: the editor has other plans for some of these keys.
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  })

  return (
    <>
      <NoteList notes={notes} current={session?.state.saved.id} user={user} searchRef={searchRef} actions={listActions} />
      <SidebarInset className="h-dvh min-w-0 overflow-hidden">
        {session ? (
          <NoteScreen key={session.state.saved.id} session={session} note={current ?? summary(session.state.saved)} notes={notes ?? []} view={view} setView={setView} target={target} actions={listActions} onOpen={openQuietly} onNewNote={setNewNote} onImport={importNotes} onSaveCopy={(title, content) => void create(title || 'Recovered note', content)} />
        ) : (
          <div className="flex h-full flex-col">
            <header className="flex h-13 items-center px-2"><SidebarTrigger aria-label="Notes list" /></header>
            {problem ? (
              <Empty>
                <EmptyHeader><EmptyTitle>The notes cannot be loaded</EmptyTitle><EmptyDescription>{problem} Check that the app is running, then try again.</EmptyDescription></EmptyHeader>
                <EmptyContent><Button onClick={() => void start()}><RefreshCwIcon /> Try again</Button></EmptyContent>
              </Empty>
            ) : notes?.length === 0 ? (
              <Empty>
                <EmptyHeader><EmptyTitle>Start with a blank page</EmptyTitle><EmptyDescription>Write on the left, read on the right. Everything is saved while you type.</EmptyDescription></EmptyHeader>
                <EmptyContent className="flex-row justify-center"><Button onClick={() => void create()}><FilePlus2Icon /> New note</Button><Button variant="outline" onClick={listActions.importFiles}><UploadIcon /> Import .md files</Button></EmptyContent>
              </Empty>
            ) : null}
          </div>
        )}
      </SidebarInset>
      <input ref={filesRef} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" multiple hidden onChange={(e) => {
        void importNotes([...(e.target.files ?? [])])
        e.target.value = ''
      }} />
      <Palette open={palette} onOpenChange={setPalette} notes={notes ?? []} actions={commands} onNote={openQuietly} onSearch={focusSearch} />
      <Help open={help} onOpenChange={setHelp} />
      {newNote !== null && (
        <Confirm title={`Create “${newNote}”?`} text="This link points to a note that does not exist yet." action="Create note" onClose={() => setNewNote(null)} onConfirm={() => void create(newNote.slice(0, 200), `# ${newNote}\n\n`)} />
      )}
      {signedOut && <Confirm title="You are signed out" text="Text that is not saved yet stays in this browser. Load the page again to sign in." action="Load again" onClose={() => setSignedOut(false)} onConfirm={() => location.reload()} />}
    </>
  )
}

type ScreenProps = {
  session: Session
  note: NoteSummary
  notes: NoteSummary[]
  view: View
  setView: (view: View) => void
  target: { heading: string } | null
  actions: Parameters<typeof NoteActions>[0]['actions']
  onOpen: (id: string, heading?: string) => void
  onNewNote: (title: string) => void
  onImport: (files: File[]) => void
  onSaveCopy: (title: string, content: string) => void
}
const NOTHING: Rendered = { blocks: [], headings: [] }

function NoteScreen({ session, note, notes, view, setView, target, actions, onOpen, onNewNote, onImport, onSaveCopy }: ScreenProps) {
  const { title, content, status, conflict, saved, replaced, message, gone } = useSyncExternalStore(session.subscribe, session.getState)
  const [editor, setEditor] = useState<EditorView | null>(null)
  const [outline, setOutline] = useState(false)
  const [synced, setSynced] = useStored('sync', true)
  const [backlinks, setBacklinks] = useState<Backlinks['backlinks']>([])
  const imageRef = useRef<HTMLInputElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)

  /* Titles for links. With equal titles the oldest note wins, the same for everybody. */
  const titleKey = notes.map((n) => `${n.id}${n.title}`).join('\n')
  const { titles, resolve } = useMemo(() => {
    const ids = new Map<string, string>()
    for (const n of [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      const key = n.title.toLowerCase()
      if (key && !ids.has(key)) ids.set(key, n.id)
    }
    return { titles: notes.map((n) => n.title), resolve: (t: string) => ids.get(t.toLowerCase()) }
  }, [titleKey])

  // The longer the note, the longer the pause before the preview follows.
  const shown = useDebounced(content, content.length > 40_000 ? 350 : 120)
  const rendered = useMemo(() => {
    try {
      return render(shown, resolve)
    } catch (error) {
      console.error(error)
      return NOTHING
    }
  }, [shown, resolve])

  useEffect(() => {
    let current = true
    const read = () => api.backlinks(saved.id).then((r) => current && setBacklinks(r.backlinks), () => {})
    void read()
    addEventListener('focus', read)
    return () => {
      current = false
      removeEventListener('focus', read)
    }
  }, [saved.id, saved.title])

  useEffect(() => {
    document.title = title ? `${title} | Notes` : 'Notes'
  }, [title])

  const { toLine } = useScrollSync({ editor, preview: previewRef, enabled: synced && view === 'both', content: rendered })

  const goTo = useCallback(
    (heading: string) => {
      const slug = slugify(heading)
      const found = rendered.headings.find((h) => h.slug === heading) ?? rendered.headings.find((h) => h.slug === slug)
      if (found) toLine(found.line)
      else toast(`There is no heading “${heading}” in this note.`)
    },
    [rendered, toLine],
  )
  const went = useRef<typeof target>(null)
  useEffect(() => {
    if (!target || went.current === target || !rendered.headings.length || !editor) return
    went.current = target
    // Wait for the blocks to be on the page.
    const timer = setTimeout(() => goTo(target.heading), 80)
    return () => clearTimeout(timer)
  }, [target, rendered, editor, goTo])

  const onTask = useCallback(
    (line: number) => {
      const edit = toggleTask(shown, line)
      // The preview is a moment behind. If the text moved meanwhile, the click could hit another line.
      if (!edit || !editor || editor.state.doc.toString() !== shown.replace(/\r\n?/g, '\n')) return false
      editor.dispatch({ changes: edit, userEvent: 'input' })
      return true
    },
    [editor, shown],
  )

  const onFiles = async (files: File[], v: EditorView) => {
    const texts = files.filter((f) => /\.(md|markdown|txt)$/i.test(f.name))
    if (texts.length) onImport(texts)
    for (const file of files.filter((f) => !texts.includes(f))) {
      if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type)) {
        toast.error(`“${file.name}” cannot be added.`, { description: 'Use a PNG, JPEG, GIF, WebP or AVIF image, or a .md file.' })
        continue
      }
      if (file.size > MAX_IMAGE) {
        toast.error(`“${file.name}” is too large.`, { description: 'An image can have up to 10 MB.' })
        continue
      }
      try {
        const upload = api.upload(file)
        toast.promise(upload, { loading: 'Uploading the image…', success: 'Image added', error: (e) => `The image was not added. ${explain(e)}` })
        const { url, name } = await upload
        if (!v.dom.isConnected) return
        const { from, to } = v.state.selection.main
        const text = `![${name.replace(/\.\w+$/, '').replace(/[[\]]/g, '')}](${url})`
        v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input' })
      } catch {
        // The toast has said it.
      }
    }
  }

  const words = useMemo(() => shown.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0, [shown])

  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="top-bar flex h-13 shrink-0 items-center gap-2 border-b px-2 sm:pr-3">
        <SidebarTrigger aria-label="Notes list" />
        <input
          id="note-title"
          className="title-field min-w-0 flex-1 truncate bg-transparent outline-none"
          aria-label="Title"
          placeholder="Untitled"
          maxLength={200}
          autoComplete="off"
          value={title}
          onChange={(e) => session.edit({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            editor?.focus()
          }}
        />
        <span className="hidden text-xs text-muted-foreground tabular-nums lg:block">{words === 1 ? '1 word' : `${words.toLocaleString()} words`}</span>
        <SaveState status={status} message={message} gone={gone} onRetry={() => void session.save()} onCopy={() => onSaveCopy(title, content)} />
        <ViewSwitch view={view} setView={setView} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Actions for this note"><EllipsisIcon /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44" onCloseAutoFocus={(e) => e.preventDefault()}><NoteActions note={note} actions={actions} /></DropdownMenuContent>
        </DropdownMenu>
      </header>

      <Panels
        view={view}
        setView={setView}
        editor={
          <section className="flex h-full flex-col bg-editor" aria-label="Editor">
            <div className="panel-bar flex h-10 shrink-0 items-center gap-1 border-b px-2">
              <Suspense fallback={<span className="flex-1" />}><FormatBar view={editor} onImage={() => imageRef.current?.click()} /></Suspense>
              <Collapse label="Hide the editor" onClick={() => setView('preview')}><ChevronsLeftIcon /></Collapse>
            </div>
            <div className="min-h-0 flex-1">
              <Suspense fallback={<Loading />}>
                <Editor documentKey={`${saved.id}:${replaced}`} content={content} titles={titles} onChange={(text) => session.edit({ content: text })} onFiles={(files, v) => void onFiles(files, v)} onView={setEditor} />
              </Suspense>
            </div>
          </section>
        }
        preview={
          <section className="flex h-full flex-col bg-background" aria-label="Preview panel">
            <div className="panel-bar flex h-10 shrink-0 items-center gap-1 border-b px-2">
              <Collapse label="Hide the preview" onClick={() => setView('editor')}><ChevronsRightIcon /></Collapse>
              <span className="mr-auto" />
              {view === 'both' && (
                <Tooltip>
                  <TooltipTrigger asChild><Toggle size="sm" pressed={synced} onPressedChange={setSynced} className="sync-toggle hidden text-xs sm:inline-flex">Scroll together</Toggle></TooltipTrigger>
                  <TooltipContent>{synced ? 'Editor and preview scroll together' : 'Editor and preview scroll alone'}</TooltipContent>
                </Tooltip>
              )}
              <Popover open={outline} onOpenChange={setOutline}>
                <PopoverTrigger asChild><Button variant="ghost" size="sm" disabled={!rendered.headings.length}><ListTreeIcon /> Outline</Button></PopoverTrigger>
                <PopoverContent align="end" className="max-h-[70dvh] w-72 overflow-y-auto p-1.5">
                  <nav aria-label="Outline">
                    {rendered.headings.map((h) => (
                      <button key={h.slug} type="button" className="block w-full truncate rounded-md px-2 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent" style={{ paddingLeft: `${h.level * 0.75 - 0.25}rem` }} onClick={() => {
                        setOutline(false)
                        toLine(h.line)
                      }}>{h.text}</button>
                    ))}
                  </nav>
                </PopoverContent>
              </Popover>
            </div>
            <div ref={previewRef} className="preview-scroll min-h-0 flex-1 overflow-y-auto" tabIndex={-1}>
              {shown.trim() || backlinks.length ? (
                <Suspense fallback={<Loading />}>
                  <Preview blocks={rendered.blocks} backlinks={backlinks} onOpen={onOpen} onNewNote={onNewNote} onTask={onTask} onHeading={goTo} />
                </Suspense>
              ) : (
                <Empty className="h-full"><EmptyHeader><EmptyTitle>Nothing to preview yet</EmptyTitle><EmptyDescription>What you write in the editor appears here. Use Insert for tables, math, diagrams and plots.</EmptyDescription></EmptyHeader></Empty>
              )}
            </div>
          </section>
        }
      />
      <input ref={imageRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" multiple hidden onChange={(e) => {
        if (editor) void onFiles([...(e.target.files ?? [])], editor)
        e.target.value = ''
      }} />
      {conflict && <ConflictDialog mine={{ title, content }} theirs={conflict} onResolve={(choice) => void session.resolve(choice).catch((e) => toast.error('That did not work. Try again.', { description: explain(e) }))} />}
    </div>
  )
}

const Loading = () => <p className="p-6 text-sm text-muted-foreground">Loading…</p>

function Collapse({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="hidden md:inline-flex" aria-label={label} onClick={onClick}>{children}</Button></TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function ViewSwitch({ view, setView }: { view: View; setView: (view: View) => void }) {
  const wide = useMedia('(min-width: 700px)')
  const shown = !wide && view === 'both' ? 'editor' : view
  return (
    <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={shown} onValueChange={(v) => v && setView(v as View)} aria-label="Panels">
      <ToggleGroupItem value="editor" aria-label="Editor only" title="Editor only"><PencilIcon /></ToggleGroupItem>
      {wide && <ToggleGroupItem value="both" aria-label="Editor and preview" title="Editor and preview"><Columns2Icon /></ToggleGroupItem>}
      <ToggleGroupItem value="preview" aria-label="Preview only" title="Preview only"><EyeIcon /></ToggleGroupItem>
    </ToggleGroup>
  )
}

function SaveState({ status, message, gone, onRetry, onCopy }: { status: Session['state']['status']; message?: string; gone?: boolean; onRetry: () => void; onCopy: () => void }) {
  if (status === 'failed') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="destructive" size="sm" onClick={gone ? onCopy : onRetry} data-testid="save-state">{gone ? <CircleAlertIcon /> : <CloudOffIcon />} {gone ? 'Deleted. Save as a new note' : 'Not saved. Retry'}</Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">{message} Your text is kept in this browser.</TooltipContent>
      </Tooltip>
    )
  }
  const text = { saved: 'Saved', unsaved: 'Unsaved', saving: 'Saving…', conflict: 'Changed elsewhere' }[status]
  return <span className="save-state w-14 shrink-0 text-right text-xs text-muted-foreground" data-testid="save-state" data-status={status} role="status">{text}</span>
}

/** Editor and preview with the divider. All three views are layouts of the same group, so nothing is mounted again. */
function Panels({ view, setView, editor, preview }: { view: View; setView: (view: View) => void; editor: ReactNode; preview: ReactNode }) {
  const wide = useMedia('(min-width: 700px)')
  const [split, setSplit] = useStored('split', 50)
  const group = useGroupRef()
  const shown = wide ? view : view === 'both' ? 'editor' : view
  const share = shown === 'both' ? split : shown === 'editor' ? 100 : 0
  useEffect(() => {
    group.current?.setLayout({ editor: share, preview: 100 - share })
    // `split` is left out: it follows the divider, it does not move it.
  }, [shown])
  return (
    <ResizablePanelGroup
      id="panels"
      groupRef={group}
      className="min-h-0 flex-1"
      defaultLayout={{ editor: share, preview: 100 - share }}
      onLayoutChanged={(layout, meta) => {
        if (!meta.isUserInteraction) return
        // Dragging the divider to an edge is the same as the button.
        if (layout.editor < 1) setView('preview')
        else if (layout.editor > 99) setView('editor')
        else {
          setSplit(Math.round(layout.editor * 10) / 10)
          setView('both')
        }
      }}
    >
      <ResizablePanel id="editor" collapsible minSize="22%"><div className="h-full" inert={shown === 'preview'}>{editor}</div></ResizablePanel>
      <ResizableHandle withHandle aria-label="Divider between editor and preview" className={wide ? 'divider' : 'hidden'} />
      <ResizablePanel id="preview" collapsible minSize="22%"><div className="h-full" inert={shown === 'editor'}>{preview}</div></ResizablePanel>
    </ResizablePanelGroup>
  )
}
