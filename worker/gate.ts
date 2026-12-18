// The site password. A gate in front of the whole deployed site: every page and the API.
//
// - One shared password, kept as the Worker secret SITE_PASSWORD. It is never in the repository.
// - A correct password sets a signed cookie. Changing the password signs everyone out.
// - With no password configured the gate fails closed (503), except on localhost, where local
//   development and the tests run without one.
// - A wrong guess is answered slowly, and after too many wrong guesses from one address the gate
//   refuses to look at more for a while. This code is public, so the password must be long.
// - API calls may also pass with `Authorization: Bearer <site password>`.
import type { MiddlewareHandler } from 'hono'
import { CONFIG } from '../src/shared/config'
import { BRAND } from '../src/shared/brand'

export interface GateBindings {
  SITE_PASSWORD?: string
  APP_DB?: D1Database
}

const COOKIE = CONFIG.gate.cookieName
const MAX_AGE_S = CONFIG.gate.maxAgeDays * 24 * 3600
const WINDOW_MS = CONFIG.gate.attemptWindowMinutes * 60_000

const encoder = new TextEncoder()
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
}

/** Compare two secrets without stopping at the first difference. Both are hashed first, so length does not leak. */
export async function sameSecret(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256('gate:' + given), sha256('gate:' + expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function sign(password: string, expiresAt: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(`${COOKIE}:${password}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(String(expiresAt))))
}

export async function makeCookieValue(password: string, expiresAt: number): Promise<string> {
  return `${expiresAt}.${await sign(password, expiresAt)}`
}

async function cookieIsValid(value: string | undefined, password: string, now: number): Promise<boolean> {
  if (!value) return false
  const [exp, mac] = value.split('.')
  const expiresAt = Number(exp)
  if (!Number.isFinite(expiresAt) || expiresAt <= now || !mac) return false
  return sameSecret(mac, await sign(password, expiresAt))
}

function readCookie(header: string | null | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return v.join('=')
  }
  return undefined
}

const isLocal = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'

/** Only same-site paths are accepted as the place to go after signing in. */
function safeNext(next: unknown): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/gate/') ? next : '/'
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function gatePage(next: string, message = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#0C1E31" />
<meta name="robots" content="noindex, nofollow" />
<title>${CONFIG.appName}: private</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<style>
  html, body { margin: 0; }
  /* The padding keeps clear of a notch; dvh follows the phone's browser bars; the page scrolls if the keyboard leaves no room. */
  body { min-height: 100vh; min-height: 100dvh; box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)); background: #0C1E31; color: #fff; font: 16px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; }
  form { background: #0C1E31; border: 1px solid rgba(255,255,255,0.25); border-radius: 20px; padding: 24px; width: 100%; max-width: 340px; box-sizing: border-box; display: flex; flex-direction: column; gap: 16px; }
  h1 { font-size: 20px; margin: 0; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand svg { height: 44px; width: auto; flex: none; }
  .brand small { display: block; font-size: 11px; font-weight: 600; letter-spacing: 0.24em; color: rgba(255,255,255,0.6); margin-top: 2px; }
  p { margin: 0; color: rgba(255,255,255,0.8); }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 14px; color: rgba(255,255,255,0.8); }
  /* 16 px and 48 px high: a phone's browser does not zoom the page on focus, and a finger can hit it. */
  input { font: inherit; font-size: 16px; min-height: 48px; box-sizing: border-box; padding: 8px 10px; border: 1px solid rgba(255,255,255,0.25); border-radius: 5px; background: #06182B; color: #fff; }
  button { font: inherit; font-weight: 600; min-height: 48px; padding: 8px 12px; border: none; border-radius: 5px; background: #0077D4; color: #fff; cursor: pointer; }
  button:hover { background: #0B88E9; }
  :focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
  .error { color: #fff; font-weight: 600; border-left: 4px solid #D13237; padding-left: 8px; }
</style>
</head>
<body>
<form method="post" action="/gate/login" data-site-gate="locked">
  <div class="brand">
    <svg viewBox="0 0 ${BRAND.mark.width} ${BRAND.mark.height}" role="img" aria-label="${BRAND.name}"><path fill="#fff" fill-rule="evenodd" d="${BRAND.mark.path}"/></svg>
    <div><h1>${CONFIG.appName}</h1><small>${BRAND.name.toUpperCase()}</small></div>
  </div>
  <p>This site is private. Enter the site password you were given.</p>
  ${message ? `<p class="error" role="alert">${escapeHtml(message)}</p>` : ''}
  <label>Site password
    <input type="password" name="password" autocomplete="current-password" autofocus required />
  </label>
  <input type="hidden" name="next" value="${escapeHtml(next)}" />
  <button type="submit">Open</button>
</form>
</body>
</html>`
}

const html = (body: string, status: number, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Site-Gate': 'locked', ...headers } })

// ---------------------------------------------------------------------------------- wrong guesses

/** Counts wrong guesses per address. Kept behind an interface so the tests need no database. */
export interface AttemptStore {
  count(who: string, windowStart: number): Promise<number>
  add(who: string, windowStart: number): Promise<void>
}

function d1Attempts(db: D1Database): AttemptStore {
  return {
    async count(who, windowStart) {
      const row = await db.prepare('SELECT count FROM gate_attempts WHERE who = ? AND window_start = ?').bind(who, windowStart).first<{ count: number }>()
      return row?.count ?? 0
    },
    async add(who, windowStart) {
      await db.batch([
        db.prepare('INSERT INTO gate_attempts (who, window_start, count) VALUES (?, ?, 1) ON CONFLICT (who, window_start) DO UPDATE SET count = count + 1').bind(who, windowStart),
        // Old windows are of no use to anyone.
        db.prepare('DELETE FROM gate_attempts WHERE window_start < ?').bind(windowStart - 4 * WINDOW_MS),
      ])
    },
  }
}

export interface GateDeps {
  now?: () => number
  wait?: (ms: number) => Promise<void>
  /** Overrides the database-backed counter. */
  attempts?: AttemptStore
}

/** Deps are injectable so the tests need neither a clock, a real delay nor a database. */
export function siteGate(deps: GateDeps = {}): MiddlewareHandler<{ Bindings: GateBindings }> {
  const now = deps.now ?? (() => Date.now())
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))

  return async (c, next) => {
    const url = new URL(c.req.url)
    const password = c.env?.SITE_PASSWORD
    const isApi = url.pathname.startsWith('/api/')

    if (!password) {
      // No password configured. Local development runs open; anything else stays shut.
      if (isLocal(url.hostname)) return next()
      return isApi
        ? c.json({ error: 'site_locked', message: 'The site password is not configured.' }, 503, { 'X-Site-Gate': 'locked' })
        : html(`<!doctype html><title>${CONFIG.appName}</title><p style="font:15px system-ui;margin:40px">The site password is not configured. Set the SITE_PASSWORD secret (see the README).</p>`, 503)
    }

    // The counter must never be the reason a correct password is refused: if it fails, the slow
    // answer is still there.
    const attempts = deps.attempts ?? (c.env.APP_DB ? d1Attempts(c.env.APP_DB) : null)
    const windowStart = Math.floor(now() / WINDOW_MS) * WINDOW_MS
    const who = await sha256(`${COOKIE}:${password}:${c.req.header('CF-Connecting-IP') ?? 'unknown'}`)
    const tooMany = async () => {
      try {
        return attempts ? (await attempts.count(who, windowStart)) >= CONFIG.gate.maxWrongAttempts : false
      } catch {
        return false
      }
    }
    const wrongGuess = async () => {
      try {
        await attempts?.add(who, windowStart)
      } catch {
        /* the delay below still applies */
      }
      await wait(CONFIG.gate.wrongPasswordDelayMs)
    }
    const refused = 'Too many wrong passwords. Wait a while, then try again.'

    if (url.pathname === '/gate/logout' && c.req.method === 'POST') {
      return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`, 'Cache-Control': 'no-store' } })
    }

    if (url.pathname === '/gate/login' && c.req.method === 'POST') {
      const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
      const target = safeNext(form.next)
      if (await tooMany()) return html(gatePage(target, refused), 429)
      if (typeof form.password === 'string' && (await sameSecret(form.password, password))) {
        const expiresAt = now() + MAX_AGE_S * 1000
        const secure = url.protocol === 'https:' ? '; Secure' : ''
        return new Response(null, {
          status: 303,
          headers: {
            Location: target,
            'Set-Cookie': `${COOKIE}=${await makeCookieValue(password, expiresAt)}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Lax${secure}`,
            'Cache-Control': 'no-store',
          },
        })
      }
      await wrongGuess()
      return html(gatePage(target, 'That is not the site password.'), 401)
    }

    if (await cookieIsValid(readCookie(c.req.header('Cookie'), COOKIE), password, now())) return next()

    if (isApi) {
      const bearer = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1]
      if (bearer) {
        if (await tooMany()) return c.json({ error: 'too_many_attempts', message: refused }, 429, { 'X-Site-Gate': 'locked' })
        if (await sameSecret(bearer, password)) return next()
        await wrongGuess()
      }
      return c.json({ error: 'site_locked', message: 'Enter the site password first.' }, 401, { 'X-Site-Gate': 'locked' })
    }
    if (url.pathname.startsWith('/gate/')) return html(gatePage('/'), 401)
    return html(gatePage(safeNext(url.pathname + url.search)), 401)
  }
}
