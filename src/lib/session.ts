import { api, ApiFailure, type Conflict, type Note } from './api'

export type Status = 'saved' | 'unsaved' | 'saving' | 'failed' | 'conflict'
type State = { status: Status; title: string; content: string; saved: Note; message?: string; gone?: boolean; conflict?: Note; replaced: number }
type Draft = { version: number; title: string; content: string }

const SAVE_AFTER = 800
const RETRY_AFTER = [2000, 5000, 15_000, 30_000]
const draftKey = (id: string) => `draft:${id}`

/**
 * One open note: what is on the screen, what the server has, and the way between them.
 * Unsaved text is also kept in localStorage, so it survives a failed request, a reload and a crash.
 */
export class Session {
  state: State
  private onSaved: (note: Note) => void
  private listeners = new Set<() => void>()
  private timer?: ReturnType<typeof setTimeout>
  private failures = 0

  constructor(note: Note, onSaved: (note: Note) => void) {
    this.onSaved = onSaved
    this.state = { status: 'saved', title: note.title, content: note.content, saved: note, replaced: 0 }
    const draft = this.readDraft()
    if (draft && (draft.title !== note.title || draft.content !== note.content)) {
      const outdated = draft.version !== note.version
      this.state = { ...this.state, title: draft.title, content: draft.content, status: outdated ? 'conflict' : 'unsaved', conflict: outdated ? note : undefined }
      if (!outdated) this.schedule(0)
    } else this.dropDraft()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getState = () => this.state
  private set(change: Partial<State>) {
    this.state = { ...this.state, ...change }
    this.listeners.forEach((l) => l())
  }

  get dirty() {
    return this.state.title !== this.state.saved.title || this.state.content !== this.state.saved.content
  }

  edit(change: { title?: string; content?: string }) {
    const { status } = this.state
    this.set({ ...change, status: status === 'saved' ? 'unsaved' : status })
    // The first change starts the clock, so long typing is saved on the way.
    if (status !== 'conflict' && status !== 'saving') this.schedule(SAVE_AFTER)
  }

  private schedule(delay: number) {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.save()
    }, delay)
  }

  /** Saves now. Also the retry button. `leaving` lets the request outlive the page. */
  save = async (leaving = false) => {
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.state.status === 'saving' || this.state.status === 'conflict') return this.writeDraft()
    if (!this.dirty) return this.set({ status: 'saved', message: undefined })
    this.writeDraft()
    const { title, content, saved } = this.state
    this.set({ status: 'saving' })
    try {
      const note = await api.update(saved.id, { version: saved.version, title, content }, { keepalive: leaving && content.length < 20_000 })
      this.failures = 0
      this.accept(note)
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error
      if (error.status === 409) {
        const { current } = error.body as Conflict
        // The same text got there by another way, such as a request whose answer was lost.
        if (current.title === this.state.title && current.content === this.state.content) return this.accept(current)
        return this.set({ status: 'conflict', conflict: current })
      }
      this.writeDraft()
      this.set({ status: 'failed', message: error.message, gone: error.status === 404 })
      if (error.status === 0 || error.status >= 500) this.schedule(RETRY_AFTER[Math.min(this.failures++, RETRY_AFTER.length - 1)])
    }
  }

  private accept(note: Note) {
    this.set({ saved: note, status: 'saved', message: undefined, conflict: undefined })
    // The server trims titles. Take that over, unless the title was edited again meanwhile.
    if (this.state.title.trim() === note.title && this.state.title !== note.title && document.activeElement?.id !== 'note-title') this.set({ title: note.title })
    if (this.state.title.trim() !== note.title || this.state.content !== note.content) {
      this.set({ status: 'unsaved' })
      this.schedule(SAVE_AFTER)
    } else this.dropDraft()
    this.onSaved(note)
  }

  /** Takes over what another tab saved, if nothing here is unsaved. */
  refresh = async () => {
    if (this.dirty || this.state.status !== 'saved') return
    const note = await api.note(this.state.saved.id).catch(() => null)
    if (note && note.version > this.state.saved.version && !this.dirty) this.replace(note)
  }

  private replace(note: Note) {
    this.set({ saved: note, title: note.title, content: note.content, status: 'saved', conflict: undefined, message: undefined, replaced: this.state.replaced + 1 })
    this.dropDraft()
    this.onSaved(note)
  }

  resolve = async (choice: 'mine' | 'theirs' | 'both') => {
    const theirs = this.state.conflict
    if (!theirs) return
    if (choice === 'mine') {
      this.set({ saved: theirs, conflict: undefined, status: 'unsaved' })
      return this.save()
    }
    if (choice === 'both') this.onSaved(await api.create({ title: `${this.state.title} (my version)`.trim(), content: this.state.content }))
    this.replace(theirs)
  }

  private writeDraft() {
    const { title, content, saved } = this.state
    try {
      localStorage.setItem(draftKey(saved.id), JSON.stringify({ version: saved.version, title, content } satisfies Draft))
    } catch {
      // Storage is full or off. The text is still on the screen and will be sent again.
    }
  }
  private readDraft(): Draft | null {
    try {
      return JSON.parse(localStorage.getItem(draftKey(this.state.saved.id)) ?? 'null')
    } catch {
      return null
    }
  }
  private dropDraft() {
    localStorage.removeItem(draftKey(this.state.saved.id))
  }
}
