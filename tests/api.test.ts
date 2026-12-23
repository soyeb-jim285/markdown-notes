import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, test } from 'node:test'
import { createMiddleware } from 'hono/factory'
import { createApp } from '../server/app.ts'
import { LIMITS } from '../server/schemas.ts'
import { Store } from '../server/store.ts'
import type { AppEnv } from '../server/user.ts'

const HOST = 'localhost:3000'
let app: ReturnType<typeof createApp>

// Two users through the same seam that login will use.
const testUser = createMiddleware<AppEnv>(async (c, next) => {
  const id = c.req.header('X-Test-User') ?? 'ann'
  c.set('user', { id, name: id })
  await next()
})

beforeEach(() => {
  app = createApp(new Store(':memory:'), { user: testUser, publicHost: 'notes.example.com' })
})

const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await app.request(`http://${HOST}${path}`, {
    method,
    headers: { Host: HOST, ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, headers: res.headers, body: res.headers.get('content-type')?.includes('json') ? ((await res.json()) as any) : undefined }
}
const create = async (title: string, content = '', user = 'ann') => (await call('POST', '/api/notes', { title, content }, { 'X-Test-User': user })).body
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const upload = (data: Uint8Array | string, headers: Record<string, string> = {}) =>
  app.request(`http://${HOST}/api/attachments?name=dot.png`, { method: 'POST', headers: { Host: HOST, 'Content-Type': 'image/png', ...headers }, body: data as BodyInit })

test('a note can be created, read, changed, listed, deleted and restored', async () => {
  const note = await create('One', 'text')
  assert.equal(note.version, 1)
  const saved = await call('PATCH', `/api/notes/${note.id}`, { version: 1, content: 'new' })
  assert.equal(saved.status, 200)
  assert.deepEqual([saved.body.version, saved.body.content, saved.body.title], [2, 'new', 'One'])
  assert.equal((await call('GET', '/api/notes')).body.total, 1)
  assert.equal((await call('DELETE', `/api/notes/${note.id}`)).status, 204)
  assert.equal((await call('GET', `/api/notes/${note.id}`)).status, 404)
  assert.equal((await call('GET', '/api/notes')).body.total, 0)
  assert.equal((await call('POST', `/api/notes/${note.id}/restore`)).body.content, 'new')
})

test('an outdated version changes nothing and returns the stored note', async () => {
  const note = await create('One', 'a')
  await call('PATCH', `/api/notes/${note.id}`, { version: 1, content: 'b' })
  const late = await call('PATCH', `/api/notes/${note.id}`, { version: 1, content: 'c' })
  assert.equal(late.status, 409)
  assert.equal(late.body.error.code, 'conflict')
  assert.deepEqual([late.body.current.content, late.body.current.version], ['b', 2])
  assert.equal((await call('GET', `/api/notes/${note.id}`)).body.content, 'b')
})

test('pinned notes come first and pinning keeps the version', async () => {
  const first = await create('First')
  await create('Second')
  assert.equal((await call('PUT', `/api/notes/${first.id}/pin`, { pinned: true })).body.version, 1)
  assert.deepEqual((await call('GET', '/api/notes')).body.notes.map((n: any) => n.title), ['First', 'Second'])
})

test('one user never sees or changes what another user owns', async () => {
  const note = await create('Secret plan', 'of ann [[Target]]')
  await create('Target', '', 'bob')
  const target = await create('Target')
  const image = (await (await upload(PNG)).json()) as any
  const bob = { 'X-Test-User': 'bob' }
  assert.deepEqual((await call('GET', '/api/notes', undefined, bob)).body.notes.map((n: any) => n.title), ['Target'])
  assert.equal((await call('GET', '/api/search?q=secret', undefined, bob)).body.results.length, 0)
  const path = `/api/notes/${note.id}`
  assert.equal((await call('GET', path, undefined, bob)).status, 404)
  assert.equal((await call('GET', `${path}/backlinks`, undefined, bob)).status, 404)
  assert.equal((await call('PATCH', path, { version: 1, content: 'x' }, bob)).status, 404)
  assert.equal((await call('PUT', `${path}/pin`, { pinned: true }, bob)).status, 404)
  assert.equal((await call('DELETE', path, undefined, bob)).status, 404)
  assert.equal((await call('GET', image.url, undefined, bob)).status, 404)
  assert.equal((await call('DELETE', image.url, undefined, bob)).status, 404)
  await call('DELETE', path)
  assert.equal((await call('POST', `${path}/restore`, undefined, bob)).status, 404)
  await call('POST', `${path}/restore`)
  assert.equal((await call('GET', path)).body.content, 'of ann [[Target]]')
  assert.equal((await call('GET', `/api/notes/${target.id}/backlinks`)).body.backlinks.length, 1)
  const bobsTarget = (await call('GET', '/api/notes', undefined, bob)).body.notes[0]
  assert.equal((await call('GET', `/api/notes/${bobsTarget.id}/backlinks`, undefined, bob)).body.backlinks.length, 0)
})

test('search needs every word, ignores case beyond ASCII and treats % as text', async () => {
  await create('Äpfel', 'rot und süß')
  await create('Other', '100% sure')
  const titles = async (q: string) => (await call('GET', `/api/search?q=${encodeURIComponent(q)}`)).body.results.map((n: any) => n.title)
  assert.deepEqual(await titles('ÄPFEL SÜSS'.replace('SS', 'ß')), ['Äpfel'])
  assert.deepEqual(await titles('äpfel sure'), [])
  assert.deepEqual(await titles('0%'), ['Other'])
})

test('backlinks find aliases and headings but not code or longer titles', async () => {
  const target = await create('Trip')
  await create('Yes', 'go\nsee [[ trip#Day 1|the plan]]')
  await create('No 1', '```\n[[Trip]]\n```')
  await create('No 2', 'write `[[Trip]]` like this')
  await create('No 3', '[[Trip to Rome]]')
  assert.deepEqual((await call('GET', `/api/notes/${target.id}/backlinks`)).body.backlinks.map((b: any) => [b.title, b.context]), [['Yes', 'see the plan']])
})

test('a long note made to be slow does not hold up search or backlinks', async () => {
  const store = new Store(':memory:')
  const slow = createApp(store, { user: testUser })
  const made = store.create('ann', 'target', '')
  for (const part of ['\n', '[', '[[', '[[a|', ' ', '1', '- ', '```\n', '~~~', '`', '*', '---\n']) store.create('ann', 'x', `needle [[target]] ${part.repeat(LIMITS.content / part.length - 40)} z`)
  const start = performance.now()
  for (const path of ['/api/search?q=needle', `/api/notes/${made.id}/backlinks`]) assert.equal((await slow.request(`http://${HOST}${path}`, { headers: { Host: HOST } })).status, 200)
  const took = performance.now() - start
  assert.ok(took < 5000, `${took} ms`)
})

test('changes from other sites are refused, reads and programs are not', async () => {
  const tryPost = async (headers: Record<string, string>) => (await call('POST', '/api/notes', {}, headers)).status
  assert.equal(await tryPost({ Origin: 'https://evil.example' }), 403)
  assert.equal(await tryPost({ Origin: 'null' }), 403)
  assert.equal(await tryPost({ Origin: 'http://localhost:9999' }), 403)
  assert.equal(await tryPost({ 'Sec-Fetch-Site': 'cross-site' }), 403)
  assert.equal(await tryPost({ 'Sec-Fetch-Site': 'same-site' }), 403)
  assert.equal(await tryPost({ Origin: `http://${HOST}`, 'Sec-Fetch-Site': 'same-origin' }), 201)
  assert.equal(await tryPost({}), 201)
  const note = await create('x')
  for (const [method, path] of [['DELETE', ''], ['PATCH', ''], ['PUT', '/pin'], ['POST', '/restore']])
    assert.equal((await call(method, `/api/notes/${note.id}${path}`, {}, { Origin: 'https://evil.example' })).status, 403)
  assert.equal((await upload(PNG, { Origin: 'https://evil.example' })).status, 403)
})

test('an unknown host name is refused even for reads (DNS rebinding)', async () => {
  const status = async (Host: string) => (await call('GET', '/api/notes', undefined, { Host })).status
  assert.equal(await status('evil.example:3000'), 403)
  assert.equal(await status('127.0.0.1.evil.example'), 403)
  assert.equal(await status('notes.example.com'), 200)
  assert.equal(await status('notes.localhost:3000'), 200)
  assert.equal(await status('[::1]:3000'), 200)
})

test('bad input gets 400, a large body 413', async () => {
  const note = await create('x')
  assert.equal((await call('GET', '/api/notes/nope')).status, 400)
  assert.equal((await call('GET', '/api/notes?limit=9999')).status, 400)
  assert.equal((await call('GET', '/api/search?q=')).status, 400)
  assert.equal((await call('PATCH', `/api/notes/${note.id}`, { content: 'no version' })).status, 400)
  assert.equal((await call('POST', '/api/notes', { title: 'a'.repeat(LIMITS.title + 1) })).status, 400)
  assert.equal((await call('POST', '/api/notes', { content: 'a'.repeat(LIMITS.content + 1) })).status, 400)
  assert.equal((await call('POST', '/api/notes', { content: 'a'.repeat(LIMITS.jsonBytes) })).status, 413)
  const text = await app.request(`http://${HOST}/api/notes`, { method: 'POST', headers: { Host: HOST, 'Content-Type': 'text/plain' }, body: '{"title":"x"}' })
  assert.equal(text.status, 415)
  const broken = await app.request(`http://${HOST}/api/notes`, { method: 'POST', headers: { Host: HOST, 'Content-Type': 'application/json' }, body: '{' })
  assert.equal(broken.status, 400)
  assert.equal(((await broken.json()) as any).error.code, 'invalid_request')
})

test('images are stored by their real type; SVG, HTML and large files are refused', async () => {
  const res = await upload(PNG)
  assert.equal(res.status, 201)
  const image = (await res.json()) as any
  const read = await app.request(`http://${HOST}${image.url}`, { headers: { Host: HOST } })
  assert.equal(read.headers.get('content-type'), 'image/png')
  assert.match(read.headers.get('content-security-policy')!, /sandbox/)
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), PNG)
  assert.equal((await upload('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')).status, 415)
  assert.equal((await upload('<html><script>alert(1)</script>')).status, 415)
  assert.equal((await upload(Buffer.concat([PNG, Buffer.alloc(LIMITS.imageBytes)]))).status, 413)
})

test('the OpenAPI document describes every route, with descriptions and error shapes', async () => {
  const doc = (await call('GET', '/api/openapi.json')).body
  assert.equal(doc.openapi, '3.1.0')
  const operations = Object.entries<any>(doc.paths).flatMap(([path, item]) => Object.entries<any>(item).map(([method, op]) => [`${method} ${path}`, op] as const))
  assert.deepEqual(operations.map(([name]) => name).sort(), [
    'delete /api/attachments/{id}', 'delete /api/notes/{id}', 'get /api/attachments/{id}', 'get /api/health', 'get /api/me', 'get /api/notes',
    'get /api/notes/{id}', 'get /api/notes/{id}/backlinks', 'get /api/search', 'patch /api/notes/{id}', 'post /api/attachments', 'post /api/notes',
    'post /api/notes/{id}/restore', 'put /api/notes/{id}/pin',
  ])
  for (const [name, op] of operations) assert.ok(op.summary && op.description, name)
  assert.ok(doc.paths['/api/notes/{id}'].patch.responses['409'].content['application/json'])
})

test('a new database gets the two first notes, an existing one keeps its data', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mdnotes-'))
  try {
    const file = join(dir, 'notes.db')
    const first = new Store(file, 'local')
    assert.deepEqual(first.list('local', 10, 0).notes.map((n) => n.title), ['Welcome', 'Everything you can write'])
    first.delete('local', first.list('local', 10, 0).notes[0].id)
    first.db.close()
    const again = new Store(file, 'local')
    assert.equal(again.list('local', 10, 0).total, 1)
    again.db.close()
  } finally {
    rmSync(dir, { recursive: true })
  }
})
