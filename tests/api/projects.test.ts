// The projects API, called in-process against a real local database with the real migrations.
import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import type { ConflictResponse, ErrorResponse, ProjectListResponse, ProjectResponse } from '../../src/shared/api'
import { CONFIG } from '../../src/shared/config'
import { blankDoc, newPart, type ProjectDoc } from '../../src/shared/model'
import { AUTO_SAMPLE_DESCRIPTION, AUTO_SAMPLE_NAME, SAMPLE_DESCRIPTION, SAMPLE_NAME, SAMPLES, autoSampleDoc, sampleDoc } from '../../src/shared/sample'
import { createApi, type ApiBindings } from '../../worker/api'

let proxy: Awaited<ReturnType<typeof getPlatformProxy<ApiBindings>>>
let env: ApiBindings
let clock = Date.UTC(2030, 0, 1)
let counter = 0
const api = createApi({ now: () => new Date(clock), newId: () => `id-${++counter}` })

const call = (path: string, init?: RequestInit) => api.request(path, init, env)
const send = (method: string, path: string, body?: unknown) =>
  call(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const tick = () => (clock += 1000)
const list = async () => ((await (await call('/projects')).json()) as ProjectListResponse).projects

async function create(body: unknown) {
  tick()
  return send('POST', '/projects', body)
}
async function created(body: unknown) {
  const res = await create(body)
  expect(res.status).toBe(201)
  return ((await res.json()) as ProjectResponse).project
}
const doc1 = (): ProjectDoc => ({ ...blankDoc(), parts: [newPart('valve', 'v1', 3, 3)] })

beforeAll(async () => {
  proxy = await getPlatformProxy<ApiBindings>({ configPath: 'wrangler.jsonc', persist: false })
  env = proxy.env
  for (const file of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(`migrations/${file}`, 'utf8').replace(/^--.*$/gm, '')
    const statements = sql.split(';').map((s) => s.trim()).filter(Boolean)
    await env.APP_DB.batch(statements.map((s) => env.APP_DB.prepare(s)))
  }
})
afterAll(async () => {
  await proxy.dispose()
})
beforeEach(async () => {
  await env.APP_DB.batch([env.APP_DB.prepare('DELETE FROM projects'), env.APP_DB.prepare('DELETE FROM samples_added'), env.APP_DB.prepare('DELETE FROM sample_added')])
})

describe('health', () => {
  it('answers', async () => {
    expect(await (await call('/health')).json()).toEqual({ ok: true, app: CONFIG.appName })
  })
})

const sampleNames = async () => (await list()).map((p) => p.name).sort()
const bothNames = [AUTO_SAMPLE_NAME, SAMPLE_NAME].sort()

describe('the sample projects', () => {
  it('are there on first visit, once each', async () => {
    const first = await list()
    expect(first).toHaveLength(SAMPLES.length)
    expect(first.map((p) => p.name).sort()).toEqual(bothNames)
    expect(first.find((p) => p.name === SAMPLE_NAME)?.description).toBe(SAMPLE_DESCRIPTION)
    expect(first.find((p) => p.name === AUTO_SAMPLE_NAME)?.description).toBe(AUTO_SAMPLE_DESCRIPTION)
    expect(await list()).toHaveLength(SAMPLES.length)
  })
  it('do not come back after they are deleted', async () => {
    for (const sample of await list()) expect((await send('DELETE', `/projects/${sample.id}`)).status).toBe(204)
    expect(await list()).toEqual([])
    expect(await list()).toEqual([])
  })
  it('can be added again by hand, either one', async () => {
    for (const sample of await list()) await send('DELETE', `/projects/${sample.id}`)
    const first = await created({ name: '', from: 'sample' })
    expect(first.name).toBe(SAMPLE_NAME)
    expect(first.description).toBe(SAMPLE_DESCRIPTION)
    expect(first.doc).toEqual(sampleDoc())
    const second = await created({ name: '', from: 'sample', sample: 'automatic-pump' })
    expect(second.name).toBe(AUTO_SAMPLE_NAME)
    expect(second.description).toBe(AUTO_SAMPLE_DESCRIPTION)
    expect(second.doc).toEqual(autoSampleDoc())
    expect(await sampleNames()).toEqual(bothNames)
  })
  it('refuse a sample that does not exist', async () => {
    expect((await create({ name: 'x', from: 'sample', sample: 'nope' })).status).toBe(400)
    expect((await create({ name: 'x', from: 'sample', sample: 7 })).status).toBe(400)
  })
  it('are not added later if the first thing done was making a project from one', async () => {
    await created({ name: 'Mine', from: 'sample', sample: 'automatic-pump' })
    // The one made by hand counts as that sample being added; the other is still added by the list.
    expect(await sampleNames()).toEqual(['Mine', SAMPLE_NAME].sort())
    expect(await list()).toHaveLength(2)
  })
  it('add only the new sample to a database that already had the first one', async () => {
    // A database from before the second sample: the old table holds its one mark. Apply the migration again from there.
    await env.APP_DB.batch([env.APP_DB.prepare('DROP TABLE samples_added'), env.APP_DB.prepare("INSERT INTO sample_added (id, added_at) VALUES (1, '2029-01-01T00:00:00.000Z')")])
    const migration = readFileSync('migrations/0003_samples_added.sql', 'utf8').replace(/^--.*$/gm, '')
    await env.APP_DB.batch(
      migration
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => env.APP_DB.prepare(x)),
    )
    const marks = await env.APP_DB.prepare('SELECT sample_key, added_at FROM samples_added').all<{ sample_key: string; added_at: string }>()
    expect(marks.results).toEqual([{ sample_key: 'tank-and-pump', added_at: '2029-01-01T00:00:00.000Z' }])
    // The first sample is not added again, even though no project of that name is there; the second is, once.
    expect(await sampleNames()).toEqual([AUTO_SAMPLE_NAME])
    expect(await sampleNames()).toEqual([AUTO_SAMPLE_NAME])
    const [auto] = await list()
    await send('DELETE', `/projects/${auto.id}`)
    expect(await list()).toEqual([])
  })
})

describe('create', () => {
  it('makes a blank project with a trimmed name', async () => {
    const p = await created({ name: '  Garden  ', description: 'Notes' })
    expect(p).toMatchObject({ name: 'Garden', description: 'Notes', version: 1 })
    expect(p.doc).toEqual(blankDoc())
    expect(p.createdAt).toBe(p.updatedAt)
  })
  it('uses the sample document and a given name', async () => {
    const p = await created({ name: 'House', from: 'sample' })
    expect(p.name).toBe('House')
    expect(p.doc).toEqual(sampleDoc())
  })
  it('refuses an empty or missing name, a long name and a long description', async () => {
    for (const body of [{ name: '   ' }, {}, { name: 5 }, { name: 'x'.repeat(CONFIG.limits.nameMax + 1) }, { name: 'a', description: 'x'.repeat(CONFIG.limits.descriptionMax + 1) }, { name: 'a', description: 4 }]) {
      const res = await create(body)
      expect(res.status).toBe(400)
      expect(((await res.json()) as ErrorResponse).error).toBe('bad_request')
    }
    expect(await create({ name: 'a', from: 'other' })).toHaveProperty('status', 400)
  })
  it('refuses a body that is not JSON', async () => {
    expect((await call('/projects', { method: 'POST', body: 'nope' })).status).toBe(400)
    expect((await send('POST', '/projects', [1])).status).toBe(400)
  })
  it('accepts the longest name', async () => {
    await created({ name: 'x'.repeat(CONFIG.limits.nameMax) })
  })
  it('stops at the project limit', async () => {
    await list()
    const now = new Date(clock).toISOString()
    const stmt = env.APP_DB.prepare("INSERT INTO projects (id, name, description, doc, version, created_at, updated_at) VALUES (?, 'p', '', '{}', 1, ?, ?)")
    const have = (await list()).length
    await env.APP_DB.batch(Array.from({ length: CONFIG.limits.maxProjects - have }, (_, i) => stmt.bind(`fill-${i}`, now, now)))
    const res = await create({ name: 'one too many' })
    expect(res.status).toBe(400)
    expect(((await res.json()) as ErrorResponse).message).toContain(String(CONFIG.limits.maxProjects))
    const [any] = await list()
    expect((await send('POST', `/projects/${any.id}/duplicate`)).status).toBe(400)
  })
})

describe('read', () => {
  it('returns the project with its document', async () => {
    const p = await created({ name: 'A' })
    const res = await call(`/projects/${p.id}`)
    expect(res.status).toBe(200)
    expect(((await res.json()) as ProjectResponse).project).toEqual(p)
  })
  it('says 404 for an unknown id', async () => {
    const res = await call('/projects/nope')
    expect(res.status).toBe(404)
    expect(((await res.json()) as ErrorResponse).error).toBe('not_found')
  })
})

describe('list', () => {
  it('is newest change first and carries no documents', async () => {
    await list()
    const a = await created({ name: 'A' })
    const b = await created({ name: 'B' })
    tick()
    const saved = await send('PUT', `/projects/${a.id}`, { version: 1, description: 'touched' })
    expect(saved.status).toBe(200)
    const projects = await list()
    expect(projects.map((p) => p.name)).toEqual(['A', 'B', SAMPLE_NAME, AUTO_SAMPLE_NAME])
    expect(projects[0]).not.toHaveProperty('doc')
    expect(b.version).toBe(1)
  })
})

describe('save', () => {
  it('stores the document and raises the version by one', async () => {
    const p = await created({ name: 'A' })
    tick()
    const res = await send('PUT', `/projects/${p.id}`, { version: 1, doc: doc1() })
    expect(res.status).toBe(200)
    const saved = ((await res.json()) as ProjectResponse).project
    expect(saved.version).toBe(2)
    expect(saved.name).toBe('A')
    expect(saved.doc.parts).toHaveLength(1)
    expect(saved.updatedAt > p.updatedAt).toBe(true)
    expect(((await (await call(`/projects/${p.id}`)).json()) as ProjectResponse).project).toEqual(saved)
  })
  it('renames and changes the description alone, keeping the document', async () => {
    const p = await created({ name: 'A', from: 'sample' })
    const res = await send('PUT', `/projects/${p.id}`, { version: 1, name: ' New ', description: '' })
    const saved = ((await res.json()) as ProjectResponse).project
    expect(saved).toMatchObject({ name: 'New', description: '', version: 2 })
    expect(saved.doc).toEqual(sampleDoc())
  })
  it('answers 409 with the stored project when the version is old, and stores nothing', async () => {
    const p = await created({ name: 'A' })
    await send('PUT', `/projects/${p.id}`, { version: 1, doc: doc1() })
    const res = await send('PUT', `/projects/${p.id}`, { version: 1, name: 'Mine' })
    expect(res.status).toBe(409)
    const body = (await res.json()) as ConflictResponse
    expect(body.error).toBe('conflict')
    expect(body.project.version).toBe(2)
    expect(body.project.name).toBe('A')
    expect(body.project.doc.parts).toHaveLength(1)
    expect(((await (await call(`/projects/${p.id}`)).json()) as ProjectResponse).project.name).toBe('A')
  })
  it('refuses a version from the future', async () => {
    const p = await created({ name: 'A' })
    expect((await send('PUT', `/projects/${p.id}`, { version: 9, name: 'x' })).status).toBe(409)
  })
  it('refuses a missing or odd version', async () => {
    const p = await created({ name: 'A' })
    for (const version of [undefined, 'one', 1.5, 0, null]) expect((await send('PUT', `/projects/${p.id}`, { version, name: 'x' })).status).toBe(400)
  })
  it('refuses a bad name, description or document with the reason', async () => {
    const p = await created({ name: 'A' })
    expect((await send('PUT', `/projects/${p.id}`, { version: 1, name: ' ' })).status).toBe(400)
    expect((await send('PUT', `/projects/${p.id}`, { version: 1, description: 'x'.repeat(CONFIG.limits.descriptionMax + 1) })).status).toBe(400)
    const res = await send('PUT', `/projects/${p.id}`, { version: 1, doc: { ...blankDoc(), parts: [{ id: 'x', type: 'warp-drive' }] } })
    expect(res.status).toBe(400)
    expect(((await res.json()) as ErrorResponse).message).toBe('Part 1 has an unknown type.')
    expect((await send('PUT', `/projects/${p.id}`, { version: 1, doc: 'nope' })).status).toBe(400)
    expect(((await (await call(`/projects/${p.id}`)).json()) as ProjectResponse).project.version).toBe(1)
  })
  it('refuses a document that is too big', async () => {
    const p = await created({ name: 'A' })
    // Valid in shape, but a part name at the limit across the most parts the model allows.
    const doc = blankDoc()
    doc.parts = Array.from({ length: CONFIG.limits.maxParts }, (_, i) => newPart('valve', `v${i}`, i, 1, { name: 'n'.repeat(CONFIG.limits.nameMax) }))
    const res = await send('PUT', `/projects/${p.id}`, { version: 1, doc })
    if (JSON.stringify(doc).length > CONFIG.limits.maxDocBytes) expect(res.status).toBe(400)
    else expect(res.status).toBe(200)
    const tooMany = { ...blankDoc(), parts: Array.from({ length: CONFIG.limits.maxParts + 1 }, (_, i) => newPart('valve', `w${i}`, i, 1)) }
    expect((await send('PUT', `/projects/${p.id}`, { version: 1, doc: tooMany })).status).toBe(400)
  })
  it('says 404 for an unknown id', async () => {
    expect((await send('PUT', '/projects/nope', { version: 1, name: 'x' })).status).toBe(404)
  })
})

describe('duplicate', () => {
  it('makes "Copy of ..." with the same description and document, at version 1', async () => {
    const p = await created({ name: 'A', description: 'd', from: 'sample' })
    const res = await send('POST', `/projects/${p.id}/duplicate`)
    expect(res.status).toBe(201)
    const copy = ((await res.json()) as ProjectResponse).project
    expect(copy).toMatchObject({ name: 'Copy of A', description: 'd', version: 1 })
    expect(copy.id).not.toBe(p.id)
    expect(copy.doc).toEqual(p.doc)
  })
  it('keeps the name inside the limit', async () => {
    const p = await created({ name: 'x'.repeat(CONFIG.limits.nameMax) })
    const copy = ((await (await send('POST', `/projects/${p.id}/duplicate`)).json()) as ProjectResponse).project
    expect(copy.name).toHaveLength(CONFIG.limits.nameMax)
  })
  it('says 404 for an unknown id', async () => {
    expect((await send('POST', '/projects/nope/duplicate')).status).toBe(404)
  })
})

describe('delete', () => {
  it('removes the project', async () => {
    const p = await created({ name: 'A' })
    expect((await send('DELETE', `/projects/${p.id}`)).status).toBe(204)
    expect((await call(`/projects/${p.id}`)).status).toBe(404)
  })
  it('says 404 for an unknown id', async () => {
    expect((await send('DELETE', '/projects/nope')).status).toBe(404)
  })
})
