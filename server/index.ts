import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { Store } from './store.ts'
import { LOCAL_USER } from './user.ts'

const dataDir = process.env.DATA_DIR ?? './data'
mkdirSync(dataDir, { recursive: true })
const store = new Store(join(dataDir, 'notes.db'), LOCAL_USER.id)
const app = createApp(store, {
  webRoot: process.env.WEB_ROOT ?? './dist/web',
  scalarFile: process.env.SCALAR_FILE ?? './node_modules/@scalar/api-reference/dist/browser/standalone.js',
  publicHost: process.env.PUBLIC_HOST,
})

const server = serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000), hostname: process.env.HOST ?? '127.0.0.1' }, (info) =>
  console.log(`Markdown Notes listens on http://${info.address}:${info.port}`),
)

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.close(() => {
      store.db.close()
      process.exit(0)
    })
    // Browsers keep connections open; requests in progress get two seconds.
    if ('closeIdleConnections' in server) server.closeIdleConnections()
    setTimeout(() => 'closeAllConnections' in server && server.closeAllConnections(), 2000).unref()
  })
}
