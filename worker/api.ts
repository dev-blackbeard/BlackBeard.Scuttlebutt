// The API. Contract: src/shared/api.ts. The clock and the id maker are passed in, so tests can
// fix them.
import { Hono } from 'hono'
import { CONFIG } from '../src/shared/config'
import type { HealthResponse } from '../src/shared/api'

export interface ApiBindings {
  APP_DB: D1Database
}
export interface ApiDeps {
  now: () => Date
  newId: () => string
}

export function createApi(_deps: ApiDeps) {
  const api = new Hono<{ Bindings: ApiBindings }>()

  api.get('/health', (c) => c.json<HealthResponse>({ ok: true, app: CONFIG.appName }))

  return api
}
