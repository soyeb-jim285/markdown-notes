import { z } from '@hono/zod-openapi'

// The single source of truth for the API: routes validate with these schemas, the OpenAPI
// document is generated from them, and the front end imports the inferred types.

export const LIMITS = {
  title: 200,
  content: 500_000,
  jsonBytes: 2 * 1024 * 1024,
  imageBytes: 10 * 1024 * 1024,
  page: 200,
}
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'] as const

const id = z.uuid().openapi({ example: '0b8f5a52-3f4e-4c1c-9d0c-6f1f0b1a2c3d' })
const timestamp = z.iso.datetime().openapi({ example: '2026-01-31T09:30:00.000Z' })
const title = z.string().trim().max(LIMITS.title).openapi({
  description: 'May be empty. Titles do not have to be unique; `[[Title]]` opens the oldest note with that title.',
  example: 'Reading list',
})
const content = z.string().max(LIMITS.content).openapi({ description: 'Markdown source.', example: '# Books\n\n- [ ] Middlemarch' })

export const UserSchema = z
  .object({ id: z.string().openapi({ example: 'local' }), name: z.string().openapi({ example: 'Local user' }) })
  .openapi('User')

export const NoteSummarySchema = z
  .object({
    id,
    title,
    excerpt: z.string().openapi({ description: 'The first characters of the note.', example: 'Books Middlemarch' }),
    pinned: z.boolean(),
    version: z.int().openapi({ description: 'Goes up by one with every change of title or content.', example: 3 }),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .openapi('NoteSummary')

export const NoteSchema = NoteSummarySchema.extend({ content }).openapi('Note')

export const CreateNoteSchema = z
  .object({ title: title.default(''), content: content.default('') })
  .openapi('CreateNote')

export const UpdateNoteSchema = z
  .object({
    version: z.int().min(1).openapi({ description: 'The version your change is based on.', example: 3 }),
    title: title.optional(),
    content: content.optional(),
  })
  .openapi('UpdateNote')

export const PinSchema = z.object({ pinned: z.boolean() }).openapi('Pin')

export const NoteListSchema = z
  .object({ notes: z.array(NoteSummarySchema), total: z.int().openapi({ example: 42 }) })
  .openapi('NoteList')

export const SearchResultsSchema = z
  .object({
    results: z.array(
      NoteSummarySchema.omit({ excerpt: true }).extend({
        snippet: z.string().openapi({ description: 'Text around the first match.', example: '…finish Middlemarch before…' }),
      }),
    ),
  })
  .openapi('SearchResults')

export const BacklinksSchema = z
  .object({
    backlinks: z.array(
      z.object({ id, title, context: z.string().openapi({ description: 'The line that holds the link, as plain text.', example: 'See Reading list.' }) }),
    ),
  })
  .openapi('Backlinks')

export const AttachmentSchema = z
  .object({
    id,
    name: z.string().openapi({ example: 'sketch.png' }),
    type: z.enum(IMAGE_TYPES),
    size: z.int().openapi({ description: 'Bytes.', example: 48213 }),
    url: z.string().openapi({ description: 'Use this in Markdown.', example: '/api/attachments/0b8f5a52-3f4e-4c1c-9d0c-6f1f0b1a2c3d' }),
  })
  .openapi('Attachment')

export const HealthSchema = z.object({ status: z.literal('ok') }).openapi('Health')

export const ErrorSchema = z
  .object({
    error: z.object({
      code: z.string().openapi({ description: 'Stable, for programs.', example: 'not_found' }),
      message: z.string().openapi({ description: 'For people.', example: 'There is no such note.' }),
    }),
  })
  .openapi('Error')

export const ConflictSchema = ErrorSchema.extend({
  current: NoteSchema.openapi({ description: 'The note as it is stored now.' }),
}).openapi('Conflict')

export const IdParam = z.object({ id: id.openapi({ param: { name: 'id', in: 'path' } }) })
export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(LIMITS.page).default(50).openapi({ example: 50 }),
  offset: z.coerce.number().int().min(0).default(0).openapi({ example: 0 }),
})
export const SearchQuery = z.object({
  q: z.string().trim().min(1).max(200).openapi({ description: 'Words. A note must contain all of them, in the title or the text.', example: 'middlemarch books' }),
  limit: z.coerce.number().int().min(1).max(100).default(50).openapi({ example: 50 }),
})
export const UploadQuery = z.object({
  name: z.string().trim().min(1).max(200).default('image').openapi({ description: 'The file name.', example: 'sketch.png' }),
})

export type User = z.infer<typeof UserSchema>
export type Note = z.infer<typeof NoteSchema>
export type NoteSummary = z.infer<typeof NoteSummarySchema>
export type NoteList = z.infer<typeof NoteListSchema>
export type SearchResults = z.infer<typeof SearchResultsSchema>
export type Backlinks = z.infer<typeof BacklinksSchema>
export type Attachment = z.infer<typeof AttachmentSchema>
export type Conflict = z.infer<typeof ConflictSchema>
export type ApiError = z.infer<typeof ErrorSchema>
