// The Worker. Every request comes here first: the site password gate, then the API, then the
// static single-page app.
import { Hono } from 'hono'
import { brandIconSvg } from '../src/shared/brand'
import { CONFIG } from '../src/shared/config'
import { createApi, type ApiBindings } from './api'
import { siteGate, type GateBindings } from './gate'

type Bindings = GateBindings & ApiBindings & { ASSETS: { fetch(request: Request): Promise<Response> } }

const app = new Hono<{ Bindings: Bindings }>()

// The browser tab icon is the one thing served without the site password: it is only the logo,
// and the password page shows it too.
app.get('/favicon.svg', (c) =>
  c.body(brandIconSvg(CONFIG.brandIcon.background, CONFIG.brandIcon.foreground), 200, {
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Cache-Control': `public, max-age=${CONFIG.brandIcon.cacheSeconds}`,
  }),
)

// Nothing below is reachable without the site password.
app.use('*', siteGate())

app.route('/api', createApi({ now: () => new Date(), newId: () => crypto.randomUUID() }))

app.all('/api/*', (c) => c.json({ error: 'not_found', message: 'Not found.' }, 404))

// Everything else is the single-page app.
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
