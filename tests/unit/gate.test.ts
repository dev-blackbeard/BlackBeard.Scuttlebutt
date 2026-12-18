// The site password gate: locked without the password, open with it, slow and then shut to guessing.
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { siteGate, type AttemptStore, type GateBindings } from '../../worker/gate'

const PASSWORD = 'correct horse battery staple'
const SITE = 'https://site.example.com'

function memoryAttempts(): AttemptStore & { total(): number } {
  const counts = new Map<string, number>()
  return {
    async count(who, windowStart) {
      return counts.get(`${who}:${windowStart}`) ?? 0
    },
    async add(who, windowStart) {
      counts.set(`${who}:${windowStart}`, (counts.get(`${who}:${windowStart}`) ?? 0) + 1)
    },
    total: () => [...counts.values()].reduce((a, b) => a + b, 0),
  }
}

function build(env: GateBindings = { SITE_PASSWORD: PASSWORD }, clock = { now: 1_000_000 }) {
  const attempts = memoryAttempts()
  const waits: number[] = []
  const app = new Hono<{ Bindings: GateBindings }>()
  app.use('*', siteGate({ now: () => clock.now, wait: async (ms) => void waits.push(ms), attempts }))
  app.get('/api/health', (c) => c.json({ ok: true }))
  app.all('*', (c) => c.text('the app'))
  const call = (path: string, init: RequestInit = {}, base = SITE) => app.request(base + path, init, env)
  const login = (password: string, next = '/') =>
    call('/gate/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password, next }).toString() })
  return { call, login, attempts, waits, clock }
}

const cookieOf = (res: Response) => (res.headers.get('Set-Cookie') ?? '').split(';')[0]

describe('site password gate', () => {
  it('shows the password page instead of the app, and locks the API', async () => {
    const { call } = build()
    const page = await call('/project/abc/setup')
    expect(page.status).toBe(401)
    expect(await page.text()).toContain('data-site-gate="locked"')
    const api = await call('/api/health')
    expect(api.status).toBe(401)
    expect(api.headers.get('X-Site-Gate')).toBe('locked')
  })

  it('lets a correct password in and sends the person where they were going', async () => {
    const { call, login } = build()
    const res = await login(PASSWORD, '/project/abc/test')
    expect(res.status).toBe(303)
    expect(res.headers.get('Location')).toBe('/project/abc/test')
    expect(res.headers.get('Set-Cookie')).toMatch(/HttpOnly; SameSite=Lax; Secure$/)
    const page = await call('/', { headers: { Cookie: cookieOf(res) } })
    expect(await page.text()).toBe('the app')
    expect((await call('/api/health', { headers: { Cookie: cookieOf(res) } })).status).toBe(200)
  })

  it('never sends a person to another site after signing in', async () => {
    const { login } = build()
    expect((await login(PASSWORD, '//elsewhere.example.com')).headers.get('Location')).toBe('/')
    expect((await login(PASSWORD, 'https://elsewhere.example.com')).headers.get('Location')).toBe('/')
  })

  it('answers a wrong password slowly and counts it', async () => {
    const { login, waits, attempts } = build()
    const res = await login('wrong')
    expect(res.status).toBe(401)
    expect(await res.text()).toContain('That is not the site password.')
    expect(waits).toEqual([CONFIG.gate.wrongPasswordDelayMs])
    expect(attempts.total()).toBe(1)
  })

  it('refuses even the correct password after too many wrong ones, until the window passes', async () => {
    const { login, clock } = build()
    for (let i = 0; i < CONFIG.gate.maxWrongAttempts; i++) await login('wrong')
    expect((await login(PASSWORD)).status).toBe(429)
    clock.now += CONFIG.gate.attemptWindowMinutes * 60_000
    expect((await login(PASSWORD)).status).toBe(303)
  })

  it('rejects a cookie that has run out, was signed with another password, or was made up', async () => {
    const { call, login, clock } = build()
    const cookie = cookieOf(await login(PASSWORD))
    expect((await call('/', { headers: { Cookie: cookie } })).status).toBe(200)
    const other = build({ SITE_PASSWORD: 'a different password' })
    expect((await other.call('/', { headers: { Cookie: cookie } })).status).toBe(401)
    expect((await call('/', { headers: { Cookie: `${CONFIG.gate.cookieName}=9999999999999.abcdef` } })).status).toBe(401)
    clock.now += (CONFIG.gate.maxAgeDays + 1) * 24 * 3600 * 1000
    expect((await call('/', { headers: { Cookie: cookie } })).status).toBe(401)
  })

  it('lets the API through with the password as a bearer token, and counts a wrong one', async () => {
    const { call, attempts } = build()
    expect((await call('/api/health', { headers: { Authorization: `Bearer ${PASSWORD}` } })).status).toBe(200)
    expect((await call('/api/health', { headers: { Authorization: 'Bearer nope' } })).status).toBe(401)
    expect(attempts.total()).toBe(1)
  })

  it('signs out by clearing the cookie', async () => {
    const { call } = build()
    const res = await call('/gate/logout', { method: 'POST' })
    expect(res.status).toBe(303)
    expect(res.headers.get('Set-Cookie')).toContain('Max-Age=0')
  })

  it('stays shut when no password is configured, except on localhost', async () => {
    const { call } = build({})
    expect((await call('/')).status).toBe(503)
    expect((await call('/api/health')).status).toBe(503)
    expect((await call('/api/health', {}, 'http://localhost:5173')).status).toBe(200)
  })
})
