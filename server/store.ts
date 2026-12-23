import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Attachment, Backlinks, Note, NoteList, SearchResults } from './schemas.ts'

const SCHEMA = `
  CREATE TABLE notes (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;
  CREATE INDEX notes_by_owner ON notes (owner_id, pinned DESC, updated_at DESC);
  CREATE TABLE attachments (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL,
    data BLOB NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;
  PRAGMA user_version = 1;
`

type Row = Record<string, any>
const note = (r: Row): Note => ({
  id: r.id,
  title: r.title,
  excerpt: excerpt(r.title, r.content),
  content: r.content,
  pinned: r.pinned === 1,
  version: r.version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})
const withoutContent = ({ content: _, ...rest }: Note) => rest
// Notes can be 500,000 characters long, and one slow pattern stops the server for everybody. So `^` is followed
// by [ \t]*, never \s*, which would try each empty line again, and link text cannot hold another [.
const plain = (text: string) =>
  text
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/^[ \t]*(```|~~~).*$/gm, '')
    .replace(/\[\[(?:[^[\]|\n]*\|)?([^[\]\n]*)\]\]/g, '$1')
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/[#>*_`~|[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The start of the text, without a first heading that only repeats the title. */
const excerpt = (title: string, content: string) => {
  const text = plain(content.slice(0, 600))
  return (text.toLowerCase().startsWith(title.toLowerCase()) ? text.slice(title.length).trimStart() : text).slice(0, 140)
}

/** All data access. Every method takes the owner first and touches only that owner's rows. */
export class Store {
  db: DatabaseSync

  constructor(path: string, firstOwner?: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000; PRAGMA trusted_schema = OFF')
    // SQLite's own lower() only knows ASCII.
    this.db.function('fold', { deterministic: true }, (s) => String(s).toLowerCase())
    if (this.db.prepare('PRAGMA user_version').get()!.user_version === 0) {
      this.db.exec(`BEGIN; ${SCHEMA} COMMIT;`)
      if (firstOwner) this.seed(firstOwner)
    }
    // Deleted notes stay for a week so that "Undo" works, then go for good.
    this.db.prepare('DELETE FROM notes WHERE deleted_at < ?').run(new Date(Date.now() - 7 * 86_400_000).toISOString())
  }

  seed(owner: string) {
    const read = (file: string) => readFileSync(new URL(`./seed/${file}.md`, import.meta.url), 'utf8')
    this.create(owner, 'Everything you can write', read('guide'))
    this.setPinned(owner, this.create(owner, 'Welcome', read('welcome')).id, true)
  }

  list(owner: string, limit: number, offset: number): NoteList {
    const rows = this.db
      .prepare(
        `SELECT id, title, substr(content, 1, 600) AS content, pinned, version, created_at, updated_at FROM notes
         WHERE owner_id = ? AND deleted_at IS NULL ORDER BY pinned DESC, updated_at DESC, id LIMIT ? OFFSET ?`,
      )
      .all(owner, limit, offset)
    const total = this.db.prepare('SELECT count(*) AS n FROM notes WHERE owner_id = ? AND deleted_at IS NULL').get(owner)!.n as number
    return { notes: rows.map((r) => withoutContent(note(r))), total }
  }

  // ponytail: scans all of the owner's notes. Fine for thousands; use an FTS5 table beyond that.
  search(owner: string, q: string, limit: number): SearchResults {
    const words = q.toLowerCase().split(/\s+/).slice(0, 10)
    const rows = this.db
      .prepare(
        `SELECT *, instr(fold(title), ?) > 0 AS in_title FROM notes
         WHERE owner_id = ? AND deleted_at IS NULL ${words.map(() => `AND instr(fold(title || char(10) || content), ?) > 0`).join(' ')}
         ORDER BY in_title DESC, updated_at DESC LIMIT ?`,
      )
      .all(words[0], owner, ...words, limit)
    return {
      results: rows.map((r) => {
        const text = plain(String(r.content))
        const { excerpt: _, ...rest } = withoutContent(note(r))
        const at = Math.max(0, text.toLowerCase().indexOf(words[0]))
        const from = Math.max(0, at - 40)
        return {
          ...rest,
          snippet: (from > 0 ? '…' : '') + text.slice(from, from + 160) + (from + 160 < text.length ? '…' : ''),
        }
      }),
    }
  }

  get(owner: string, id: string): Note | undefined {
    const row = this.db.prepare('SELECT * FROM notes WHERE id = ? AND owner_id = ? AND deleted_at IS NULL').get(id, owner)
    return row && note(row)
  }

  create(owner: string, title: string, content: string): Note {
    const now = new Date().toISOString()
    return note(
      this.db
        .prepare('INSERT INTO notes (id, owner_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
        .get(randomUUID(), owner, title, content, now, now)!,
    )
  }

  /** Returns undefined when the version is not the current one or the note is gone. */
  update(owner: string, id: string, version: number, change: { title?: string; content?: string }): Note | undefined {
    const row = this.db
      .prepare(
        `UPDATE notes SET title = coalesce(?, title), content = coalesce(?, content), version = version + 1, updated_at = ?
         WHERE id = ? AND owner_id = ? AND version = ? AND deleted_at IS NULL RETURNING *`,
      )
      .get(change.title ?? null, change.content ?? null, new Date().toISOString(), id, owner, version)
    return row && note(row)
  }

  setPinned(owner: string, id: string, pinned: boolean): Note | undefined {
    const row = this.db
      .prepare('UPDATE notes SET pinned = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL RETURNING *')
      .get(pinned ? 1 : 0, id, owner)
    return row && note(row)
  }

  delete(owner: string, id: string): boolean {
    return (
      this.db
        .prepare('UPDATE notes SET deleted_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL')
        .run(new Date().toISOString(), id, owner).changes === 1
    )
  }

  restore(owner: string, id: string): Note | undefined {
    const row = this.db
      .prepare('UPDATE notes SET deleted_at = NULL WHERE id = ? AND owner_id = ? AND deleted_at IS NOT NULL RETURNING *')
      .get(id, owner)
    return row && note(row)
  }

  backlinks(owner: string, target: Note): Backlinks {
    const title = target.title.trim().toLowerCase()
    if (!title) return { backlinks: [] }
    const rows = this.db
      .prepare(
        `SELECT id, title, content FROM notes WHERE owner_id = ? AND deleted_at IS NULL AND id <> ?
         AND instr(content, '[[') > 0 AND instr(fold(content), ?) > 0 ORDER BY updated_at DESC LIMIT 200`,
      )
      .all(owner, target.id, title)
    const backlinks: Backlinks['backlinks'] = []
    for (const r of rows) {
      const text = String(r.content).replace(/^(```|~~~)[\s\S]*?^\1/gm, '')
      const line = text.split('\n').find((l) =>
        [...l.replace(/`[^`]*`/g, '').matchAll(/\[\[([^[\]|#]+)/g)].some((m) => m[1].trim().toLowerCase() === title),
      )
      if (line) backlinks.push({ id: String(r.id), title: String(r.title), context: plain(line).slice(0, 200) })
    }
    return { backlinks }
  }

  addAttachment(owner: string, name: string, type: Attachment['type'], data: Uint8Array): Attachment {
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO attachments (id, owner_id, name, type, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, owner, name, type, data.length, data, new Date().toISOString())
    return { id, name, type, size: data.length, url: `/api/attachments/${id}` }
  }

  attachment(owner: string, id: string) {
    return this.db.prepare('SELECT type, data FROM attachments WHERE id = ? AND owner_id = ?').get(id, owner) as
      | { type: string; data: Uint8Array<ArrayBuffer> }
      | undefined
  }

  deleteAttachment(owner: string, id: string): boolean {
    return this.db.prepare('DELETE FROM attachments WHERE id = ? AND owner_id = ?').run(id, owner).changes === 1
  }
}
