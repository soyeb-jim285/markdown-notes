import { createMiddleware } from 'hono/factory'
import type { User } from './schemas.ts'

export type AppEnv = { Variables: { user: User } }

export const LOCAL_USER: User = { id: 'local', name: 'Local user' }

/**
 * THE LOGIN SEAM. Every API route behind this middleware reads `c.get('user')`, and every query
 * filters by `user.id`. To add login, replace the body: read the session, set the signed-in user,
 * or answer 401 with `{ error: { code: 'unauthorized', message } }`. See README, "Add login".
 */
export const currentUser = createMiddleware<AppEnv>(async (c, next) => {
  c.set('user', LOCAL_USER)
  await next()
})
