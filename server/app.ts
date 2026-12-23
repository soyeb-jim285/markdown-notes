import { serveStatic } from '@hono/node-server/serve-static'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { Scalar } from '@scalar/hono-api-reference'
import type { MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import * as S from './schemas.ts'
import type { Store } from './store.ts'
import { currentUser, type AppEnv } from './user.ts'

const APP_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  // Editor, toasts and KaTeX set styles from script. Styles cannot run code, and url() in them is
  // still held to the same origin by img-src and font-src.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')
// Scalar starts from an inline script. Only its own page gets the looser rule.
const DOCS_CSP = APP_CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")

const fail = (code: string, message: string) => ({ error: { code, message } })

const headers = createMiddleware(async (c, next) => {
  await next()
  const set = (name: string, value: string) => c.res.headers.has(name) || c.res.headers.set(name, value)
  set('Content-Security-Policy', APP_CSP)
  set('X-Content-Type-Options', 'nosniff')
  set('Referrer-Policy', 'same-origin')
  set('Cross-Origin-Opener-Policy', 'same-origin')
  set('Cross-Origin-Resource-Policy', 'same-origin')
  if (c.req.path.startsWith('/api/')) set('Cache-Control', 'no-store')
})

/**
 * Without login, anything that can reach the port can read the notes. A web page on another site can
 * try that in two ways, and this stops both: a direct request (wrong Origin), and a domain name that
 * is re-pointed at this machine (wrong Host).
 */
const sameOrigin = (publicHost?: string): MiddlewareHandler =>
  createMiddleware(async (c, next) => {
    const host = c.req.header('Host') ?? ''
    const name = host.replace(/:\d+$/, '').toLowerCase()
    const safeHost = /^(localhost|.+\.localhost|\d+\.\d+\.\d+\.\d+|\[[0-9a-f:.]+\])$/.test(name) || host.toLowerCase() === publicHost?.toLowerCase()
    if (!safeHost) return c.json(fail('unknown_host', `Set PUBLIC_HOST=${host} to use the app under this name.`), 403)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      const site = c.req.header('Sec-Fetch-Site')
      const origin = c.req.header('Origin')
      // Programs such as curl send neither header; browsers always send at least one.
      const foreign = (site && site !== 'same-origin') || (origin && URL.parse(origin)?.host !== host)
      if (foreign) return c.json(fail('cross_origin', 'Changes are only accepted from the app itself.'), 403)
    }
    await next()
  })

const json = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } })
const body = <T extends z.ZodType>(schema: T) => ({ body: { required: true, content: { 'application/json': { schema } } } })
const invalid = { 400: json('The request does not match the schema.', S.ErrorSchema) }
const missing = { 404: json('There is no such item, or it belongs to somebody else.', S.ErrorSchema) }
const guarded = {
  403: json('The request came from another site.', S.ErrorSchema),
  413: json('The body is too large.', S.ErrorSchema),
  415: json('The content type is not accepted here.', S.ErrorSchema),
}

/** The type comes from the first bytes. What the client claims is not used. */
function imageType(b: Uint8Array): (typeof S.IMAGE_TYPES)[number] | undefined {
  const ascii = String.fromCharCode(...b.subarray(0, 12))
  if (ascii.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (ascii.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (/^GIF8[79]a/.test(ascii)) return 'image/gif'
  if (/^RIFF[^]{4}WEBP/.test(ascii)) return 'image/webp'
  if (/^[^]{4}ftypavi[fs]/.test(ascii)) return 'image/avif'
}

export function createApp(store: Store, options: { webRoot?: string; scalarFile?: string; publicHost?: string; user?: MiddlewareHandler<AppEnv> } = {}) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (result.success) return
      const issue = result.error.issues[0]
      return c.json(fail('invalid_request', `${issue.path.join('.') || 'body'}: ${issue.message}`), 400)
    },
  })
  app.onError((error, c) => {
    if (error instanceof HTTPException && error.status < 500) {
      return c.json(fail(error.status === 415 ? 'unsupported_type' : 'invalid_request', error.message), error.status)
    }
    console.error(error)
    return c.json(fail('internal', 'Something went wrong on the server.'), 500)
  })
  app.notFound((c) => c.json(fail('not_found', 'There is nothing here.'), 404))

  app.use(headers)
  app.use(sameOrigin(options.publicHost))
  const tooLarge = (max: number) =>
    bodyLimit({ maxSize: max, onError: (c) => c.json(fail('too_large', `The limit is ${max / 1024 / 1024} MB.`), 413) })
  app.use('/api/attachments', tooLarge(S.LIMITS.imageBytes))
  app.use('/api/notes/*', tooLarge(S.LIMITS.jsonBytes))
  for (const path of ['/api/me', '/api/search', '/api/notes/*', '/api/attachments/*']) app.use(path, options.user ?? currentUser)

  app.openapi(
    createRoute({ method: 'get', path: '/api/health', tags: ['System'], summary: 'Is the app up?', description: 'Also checks that the database answers. Needs no user.', responses: { 200: json('It is up.', S.HealthSchema) } }),
    (c) => {
      store.db.prepare('SELECT 1').get()
      return c.json({ status: 'ok' as const }, 200)
    },
  )
  app.openapi(
    createRoute({ method: 'get', path: '/api/me', tags: ['System'], summary: 'Who am I?', description: 'The user that all other requests act for.', responses: { 200: json('The current user.', S.UserSchema) } }),
    (c) => c.json(c.get('user'), 200),
  )

  app.openapi(
    createRoute({
      method: 'get', path: '/api/notes', tags: ['Notes'], summary: 'List notes',
      description: 'Pinned notes first, then the most recently changed. Without the full text.',
      request: { query: S.PageQuery }, responses: { 200: json('One page of notes.', S.NoteListSchema), ...invalid },
    }),
    (c) => {
      const { limit, offset } = c.req.valid('query')
      return c.json(store.list(c.get('user').id, limit, offset), 200)
    },
  )
  app.openapi(
    createRoute({
      method: 'post', path: '/api/notes', tags: ['Notes'], summary: 'Create a note', description: 'The new note starts at version 1.',
      request: body(S.CreateNoteSchema), responses: { 201: json('The new note.', S.NoteSchema), ...invalid, ...guarded },
    }),
    (c) => {
      const { title, content } = c.req.valid('json')
      return c.json(store.create(c.get('user').id, title, content), 201)
    },
  )
  app.openapi(
    createRoute({ method: 'get', path: '/api/notes/{id}', tags: ['Notes'], summary: 'Read a note', description: 'With its full Markdown source.', request: { params: S.IdParam }, responses: { 200: json('The note.', S.NoteSchema), ...invalid, ...missing } }),
    (c) => {
      const note = store.get(c.get('user').id, c.req.valid('param').id)
      return note ? c.json(note, 200) : c.json(fail('not_found', 'There is no such note.'), 404)
    },
  )
  app.openapi(
    createRoute({
      method: 'patch', path: '/api/notes/{id}', tags: ['Notes'], summary: 'Change title or text',
      description: 'Send the version that you started from. If somebody saved in between, nothing is changed and you get 409 with the stored note.',
      request: { params: S.IdParam, ...body(S.UpdateNoteSchema) },
      responses: { 200: json('The saved note with its new version.', S.NoteSchema), ...invalid, ...guarded, ...missing, 409: json('Your version is outdated.', S.ConflictSchema) },
    }),
    (c) => {
      const owner = c.get('user').id
      const { id } = c.req.valid('param')
      const { version, ...change } = c.req.valid('json')
      const saved = store.update(owner, id, version, change)
      if (saved) return c.json(saved, 200)
      const current = store.get(owner, id)
      if (!current) return c.json(fail('not_found', 'There is no such note.'), 404)
      return c.json({ ...fail('conflict', 'The note was changed somewhere else.'), current }, 409)
    },
  )
  app.openapi(
    createRoute({
      method: 'put', path: '/api/notes/{id}/pin', tags: ['Notes'], summary: 'Pin or unpin a note', description: 'Does not count as a change: version and change date stay.',
      request: { params: S.IdParam, ...body(S.PinSchema) }, responses: { 200: json('The note.', S.NoteSchema), ...invalid, ...guarded, ...missing },
    }),
    (c) => {
      const note = store.setPinned(c.get('user').id, c.req.valid('param').id, c.req.valid('json').pinned)
      return note ? c.json(note, 200) : c.json(fail('not_found', 'There is no such note.'), 404)
    },
  )
  app.openapi(
    createRoute({
      method: 'delete', path: '/api/notes/{id}', tags: ['Notes'], summary: 'Delete a note', description: 'It can be restored for seven days. After that it is removed at the next start.',
      request: { params: S.IdParam }, responses: { 204: { description: 'Deleted.' }, ...invalid, 403: guarded[403], ...missing },
    }),
    (c) =>
      store.delete(c.get('user').id, c.req.valid('param').id) ? c.body(null, 204) : c.json(fail('not_found', 'There is no such note.'), 404),
  )
  app.openapi(
    createRoute({
      method: 'post', path: '/api/notes/{id}/restore', tags: ['Notes'], summary: 'Bring back a deleted note', description: 'Undoes a delete.',
      request: { params: S.IdParam }, responses: { 200: json('The note.', S.NoteSchema), ...invalid, 403: guarded[403], ...missing },
    }),
    (c) => {
      const note = store.restore(c.get('user').id, c.req.valid('param').id)
      return note ? c.json(note, 200) : c.json(fail('not_found', 'There is no such deleted note.'), 404)
    },
  )
  app.openapi(
    createRoute({
      method: 'get', path: '/api/notes/{id}/backlinks', tags: ['Notes'], summary: 'Which notes link here?', description: 'Notes that contain `[[Title]]` of this note. Links inside code do not count.',
      request: { params: S.IdParam }, responses: { 200: json('The linking notes.', S.BacklinksSchema), ...invalid, ...missing },
    }),
    (c) => {
      const owner = c.get('user').id
      const note = store.get(owner, c.req.valid('param').id)
      return note ? c.json(store.backlinks(owner, note), 200) : c.json(fail('not_found', 'There is no such note.'), 404)
    },
  )
  app.openapi(
    createRoute({
      method: 'get', path: '/api/search', tags: ['Notes'], summary: 'Search titles and text', description: 'Upper and lower case are the same. Matches in the title come first.',
      request: { query: S.SearchQuery }, responses: { 200: json('The matching notes.', S.SearchResultsSchema), ...invalid },
    }),
    (c) => {
      const { q, limit } = c.req.valid('query')
      return c.json(store.search(c.get('user').id, q, limit), 200)
    },
  )

  const binary = { schema: z.string().openapi({ format: 'binary' }) }
  app.openapi(
    createRoute({
      method: 'post', path: '/api/attachments', tags: ['Attachments'], summary: 'Upload an image',
      description: 'Send the raw bytes as the body. PNG, JPEG, GIF, WebP and AVIF, up to 10 MB. SVG is refused because it can hold scripts.',
      request: { query: S.UploadQuery, body: { required: true, content: Object.fromEntries(S.IMAGE_TYPES.map((t) => [t, binary])) } },
      responses: { 201: json('The stored image.', S.AttachmentSchema), ...invalid, ...guarded },
    }),
    async (c) => {
      const data = new Uint8Array(await c.req.arrayBuffer())
      const type = imageType(data)
      if (!type) return c.json(fail('unsupported_type', 'Use a PNG, JPEG, GIF, WebP or AVIF image.'), 415)
      return c.json(store.addAttachment(c.get('user').id, c.req.valid('query').name, type, data), 201)
    },
  )
  app.openapi(
    createRoute({
      method: 'get', path: '/api/attachments/{id}', tags: ['Attachments'], summary: 'Read an image', description: 'The bytes, with the type found at upload.',
      request: { params: S.IdParam }, responses: { 200: { description: 'The image.', content: Object.fromEntries(S.IMAGE_TYPES.map((t) => [t, binary])) }, ...invalid, ...missing },
    }),
    (c) => {
      const file = store.attachment(c.get('user').id, c.req.valid('param').id)
      if (!file) return c.json(fail('not_found', 'There is no such image.'), 404)
      return c.body(file.data, 200, {
        'Content-Type': file.type,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      })
    },
  )
  app.openapi(
    createRoute({
      method: 'delete', path: '/api/attachments/{id}', tags: ['Attachments'], summary: 'Delete an image', description: 'At once and for good. Notes that show it keep their Markdown.',
      request: { params: S.IdParam }, responses: { 204: { description: 'Deleted.' }, ...invalid, 403: guarded[403], ...missing },
    }),
    (c) =>
      store.deleteAttachment(c.get('user').id, c.req.valid('param').id) ? c.body(null, 204) : c.json(fail('not_found', 'There is no such image.'), 404),
  )

  app.doc31('/api/openapi.json', {
    openapi: '3.1.0',
    info: { title: 'Markdown Notes API', version: '0.1.2', description: 'Notes in Markdown, with search, backlinks and images. Changes are only accepted from the same origin, or from programs that send no `Origin`.' },
    servers: [{ url: '/' }],
    tags: [{ name: 'Notes' }, { name: 'Attachments' }, { name: 'System' }],
  })
  app.get(
    '/api/docs',
    async (c, next) => {
      await next()
      c.res.headers.set('Content-Security-Policy', DOCS_CSP)
    },
    Scalar({ url: '/api/openapi.json', pageTitle: 'Markdown Notes API', cdn: '/api/docs/scalar.js', withDefaultFonts: false, telemetry: false, agent: { disabled: true }, mcp: { disabled: true }, hideClientButton: true, showDeveloperTools: 'never' }),
  )

  if (options.scalarFile) {
    app.get('/api/docs/scalar.js', serveStatic({ path: options.scalarFile, precompressed: true, onFound: (_, c) => c.header('Cache-Control', 'public, max-age=86400') }))
  }
  if (options.webRoot) {
    const root = options.webRoot
    app.get('/assets/*', serveStatic({ root, precompressed: true, onFound: (_, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable') }))
    app.get('/n/:id', serveStatic({ path: `${root}/index.html`, onFound: (_, c) => c.header('Cache-Control', 'no-cache') }))
    app.get('*', serveStatic({ root, onFound: (_, c) => c.header('Cache-Control', 'no-cache') }))
  }
  return app
}
