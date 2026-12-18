// The API. Contract: src/shared/api.ts. The clock and the id maker are passed in, so tests can
// fix them.
import { Hono, type Context } from 'hono'
import { CONFIG } from '../src/shared/config'
import type { ConflictResponse, CreateBody, ErrorResponse, HealthResponse, ProjectListResponse, ProjectResponse, SaveBody } from '../src/shared/api'
import { blankDoc, type Project, type ProjectSummary } from '../src/shared/model'
import { SAMPLES, sampleByKey } from '../src/shared/sample'
import { DocError, parseDoc } from '../src/shared/validate'

export interface ApiBindings {
  APP_DB: D1Database
}
export interface ApiDeps {
  now: () => Date
  newId: () => string
}

interface Row {
  id: string
  name: string
  description: string
  doc?: string
  version: number
  created_at: string
  updated_at: string
}

type Ctx = Context<{ Bindings: ApiBindings }>

/** A refusal with a plain message. */
class Refusal extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly code: ErrorResponse['error'],
    message: string,
  ) {
    super(message)
  }
}
const badRequest = (message: string) => new Refusal(400, 'bad_request', message)

const summaryOf = (r: Row): ProjectSummary => ({ id: r.id, name: r.name, description: r.description, version: r.version, createdAt: r.created_at, updatedAt: r.updated_at })
const projectOf = (r: Row): Project => ({ ...summaryOf(r), doc: JSON.parse(r.doc as string) })

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const byteLength = (s: string) => new TextEncoder().encode(s).length

function readName(v: unknown): string {
  if (typeof v !== 'string') throw badRequest('Give the project a name.')
  const name = v.trim()
  if (!name) throw badRequest('Give the project a name.')
  if (name.length > CONFIG.limits.nameMax) throw badRequest(`The name can be at most ${CONFIG.limits.nameMax} characters.`)
  return name
}
function readDescription(v: unknown): string {
  if (typeof v !== 'string') throw badRequest('The description must be text.')
  if (v.length > CONFIG.limits.descriptionMax) throw badRequest(`The description can be at most ${CONFIG.limits.descriptionMax} characters.`)
  return v
}
/** Reads a document and returns it with the text that will be stored. */
function readDoc(v: unknown) {
  let doc
  try {
    doc = parseDoc(v)
  } catch (e) {
    if (e instanceof DocError) throw badRequest(e.message)
    throw e
  }
  const text = JSON.stringify(doc)
  if (byteLength(text) > CONFIG.limits.maxDocBytes) throw badRequest('This drawing is too big to save.')
  return { doc, text }
}

async function readBody(c: Ctx): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null)
  if (!isObject(body)) throw badRequest('The request must be a JSON object.')
  return body
}

export function createApi(deps: ApiDeps) {
  const api = new Hono<{ Bindings: ApiBindings }>()
  const stamp = () => deps.now().toISOString()

  api.onError((e, c) => {
    if (e instanceof Refusal) return c.json<ErrorResponse>({ error: e.code, message: e.message }, e.status)
    console.error('API error', e)
    return c.json<ErrorResponse>({ error: 'server_error', message: 'Something went wrong on the server. Try again.' }, 500)
  })

  const find = (db: D1Database, id: string) => db.prepare('SELECT * FROM projects WHERE id = ?').bind(id).first<Row>()
  const count = async (db: D1Database) => (await db.prepare('SELECT COUNT(*) AS n FROM projects').first<{ n: number }>())?.n ?? 0
  async function checkRoom(db: D1Database) {
    if ((await count(db)) >= CONFIG.limits.maxProjects) throw badRequest(`There can be at most ${CONFIG.limits.maxProjects} projects. Delete one first.`)
  }

  const insert = (db: D1Database, id: string, name: string, description: string, docText: string, at: string) =>
    db.prepare('INSERT INTO projects (id, name, description, doc, version, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').bind(id, name, description, docText, at, at)
  const markSample = (db: D1Database, key: string, at: string) => db.prepare('INSERT OR IGNORE INTO samples_added (sample_key, added_at) VALUES (?, ?)').bind(key, at)

  /** Each sample is added once per database, the first time the list is asked for after it exists, and never by itself again. */
  async function addSamplesOnce(db: D1Database) {
    const { results } = await db.prepare('SELECT sample_key FROM samples_added').all<{ sample_key: string }>()
    const seen = new Set(results.map((r) => r.sample_key))
    for (const sample of SAMPLES) {
      if (seen.has(sample.key) || (await count(db)) >= CONFIG.limits.maxProjects) continue
      const at = stamp()
      try {
        // The marker has no OR IGNORE here: if another request got in first, the batch is undone.
        await db.batch([
          db.prepare('INSERT INTO samples_added (sample_key, added_at) VALUES (?, ?)').bind(sample.key, at),
          insert(db, deps.newId(), sample.name, sample.description, JSON.stringify(sample.doc()), at),
        ])
      } catch {
        // Lost the race: the sample was added by the other request.
      }
    }
  }

  api.get('/health', (c) => c.json<HealthResponse>({ ok: true, app: CONFIG.appName }))

  api.get('/projects', async (c) => {
    const db = c.env.APP_DB
    await addSamplesOnce(db)
    const { results } = await db.prepare('SELECT id, name, description, version, created_at, updated_at FROM projects ORDER BY updated_at DESC, created_at DESC, id').all<Row>()
    return c.json<ProjectListResponse>({ projects: results.map(summaryOf) })
  })

  api.post('/projects', async (c) => {
    const db = c.env.APP_DB
    const body = (await readBody(c)) as Partial<Record<keyof CreateBody, unknown>>
    const from = body.from ?? 'blank'
    if (from !== 'blank' && from !== 'sample') throw badRequest('Start from a blank project or from a sample.')
    // Which sample: the one named by its key, and the first when none is named.
    const sample = from === 'sample' ? (body.sample === undefined ? SAMPLES[0] : typeof body.sample === 'string' ? sampleByKey(body.sample) : undefined) : null
    if (sample === undefined) throw badRequest('There is no such sample.')
    const name = sample && (body.name === undefined || (typeof body.name === 'string' && !body.name.trim())) ? sample.name : readName(body.name)
    const description = body.description === undefined ? (sample ? sample.description : '') : readDescription(body.description)
    await checkRoom(db)
    const { text } = readDoc(sample ? sample.doc() : blankDoc())
    const id = deps.newId()
    const at = stamp()
    // Making a project from a sample counts as that sample having been added.
    await db.batch(sample ? [insert(db, id, name, description, text, at), markSample(db, sample.key, at)] : [insert(db, id, name, description, text, at)])
    return c.json<ProjectResponse>({ project: projectOf((await find(db, id))!) }, 201)
  })

  api.get('/projects/:id', async (c) => {
    const row = await find(c.env.APP_DB, c.req.param('id'))
    if (!row) throw new Refusal(404, 'not_found', 'There is no such project.')
    return c.json<ProjectResponse>({ project: projectOf(row) })
  })

  api.put('/projects/:id', async (c) => {
    const db = c.env.APP_DB
    const id = c.req.param('id')
    const body = (await readBody(c)) as Partial<Record<keyof SaveBody, unknown>>
    if (typeof body.version !== 'number' || !Number.isInteger(body.version) || body.version < 1) throw badRequest('A save must carry the version it was based on.')
    const name = body.name === undefined ? undefined : readName(body.name)
    const description = body.description === undefined ? undefined : readDescription(body.description)
    const docText = body.doc === undefined ? undefined : readDoc(body.doc).text

    // One statement checks the version and stores, so two saves cannot both win.
    const res = await db
      .prepare(
        'UPDATE projects SET name = COALESCE(?, name), description = COALESCE(?, description), doc = COALESCE(?, doc), version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
      )
      .bind(name ?? null, description ?? null, docText ?? null, stamp(), id, body.version)
      .run()
    const row = await find(db, id)
    if (!row) throw new Refusal(404, 'not_found', 'There is no such project.')
    if (res.meta.changes === 0) {
      return c.json<ConflictResponse>({ error: 'conflict', message: 'Someone else changed this project. Load their version to carry on.', project: projectOf(row) }, 409)
    }
    return c.json<ProjectResponse>({ project: projectOf(row) })
  })

  api.post('/projects/:id/duplicate', async (c) => {
    const db = c.env.APP_DB
    const source = await find(db, c.req.param('id'))
    if (!source) throw new Refusal(404, 'not_found', 'There is no such project.')
    await checkRoom(db)
    const name = `Copy of ${source.name}`.slice(0, CONFIG.limits.nameMax)
    const id = deps.newId()
    await insert(db, id, name, source.description, source.doc as string, stamp()).run()
    return c.json<ProjectResponse>({ project: projectOf((await find(db, id))!) }, 201)
  })

  api.delete('/projects/:id', async (c) => {
    const res = await c.env.APP_DB.prepare('DELETE FROM projects WHERE id = ?').bind(c.req.param('id')).run()
    if (res.meta.changes === 0) throw new Refusal(404, 'not_found', 'There is no such project.')
    return c.body(null, 204)
  })

  return api
}
