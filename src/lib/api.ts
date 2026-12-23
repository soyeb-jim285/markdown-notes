import type { ApiError, Attachment, Backlinks, Conflict, Note, NoteList, NoteSummary, SearchResults, User } from '../../server/schemas.ts'

export type { Attachment, Backlinks, Conflict, Note, NoteSummary, SearchResults, User }

export class ApiFailure extends Error {
  status: number
  body: unknown
  constructor(status: number, message: string, body?: unknown) {
    super(message)
    this.status = status // 0: the server was not reached
    this.body = body
  }
}

let signedOut = () => {}
/** The one place that hears about a 401. App shows a dialog; login can redirect from there. */
export const onSignedOut = (listener: () => void) => void (signedOut = listener)

async function request<T>(method: string, path: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, { method, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), ...init })
  } catch {
    throw new ApiFailure(0, 'The server cannot be reached.')
  }
  if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T
  if (response.status === 401) signedOut()
  const failure = (await response.json().catch(() => null)) as ApiError | null
  throw new ApiFailure(response.status, failure?.error.message ?? `The server answered with ${response.status}.`, failure)
}

export const api = {
  me: () => request<User>('GET', '/api/me'),
  async allNotes() {
    const notes: NoteSummary[] = []
    for (;;) {
      const page = await request<NoteList>('GET', `/api/notes?limit=200&offset=${notes.length}`)
      notes.push(...page.notes)
      if (!page.notes.length || notes.length >= page.total) return notes
    }
  },
  note: (id: string) => request<Note>('GET', `/api/notes/${id}`),
  create: (note: { title: string; content?: string }) => request<Note>('POST', '/api/notes', note),
  update: (id: string, change: { version: number; title: string; content: string }, init?: RequestInit) => request<Note>('PATCH', `/api/notes/${id}`, change, init),
  pin: (id: string, pinned: boolean) => request<Note>('PUT', `/api/notes/${id}/pin`, { pinned }),
  remove: (id: string) => request<void>('DELETE', `/api/notes/${id}`),
  restore: (id: string) => request<Note>('POST', `/api/notes/${id}/restore`),
  backlinks: (id: string) => request<Backlinks>('GET', `/api/notes/${id}/backlinks`),
  search: (q: string, signal: AbortSignal) => request<SearchResults>('GET', `/api/search?q=${encodeURIComponent(q)}`, undefined, { signal }),
  upload: (file: File) => request<Attachment>('POST', `/api/attachments?name=${encodeURIComponent(file.name || 'image')}`, undefined, { body: file, headers: { 'Content-Type': file.type } }),
}
