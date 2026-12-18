// Reading a project document that came from outside (the API, a stored row). Anything that does
// not fit the model is refused with a plain message, so a broken document never reaches the
// editor or the engine.
import { CONFIG } from './config'
import { PART_TYPES, PIPE_SIZES, SCHEMA_VERSION, defaultProps, type Part, type PartType, type Pipe, type PipeSize, type PortRef, type ProjectDoc } from './model'
import { portsOf } from './parts'

export class DocError extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const ID = /^[A-Za-z0-9_-]{1,40}$/

function fail(message: string): never {
  throw new DocError(message)
}

function readNumber(v: unknown, what: string, min: number, max: number): number {
  if (!isNumber(v) || v < min || v > max) fail(`${what} must be a number from ${min} to ${max}.`)
  return v
}

function readId(v: unknown, what: string): string {
  if (typeof v !== 'string' || !ID.test(v)) fail(`${what} is not a valid id.`)
  return v
}

/** Settings added after version 1 was first stored: a document without them gets the default. */
const ADDED_LATER = new Set(['inletRight'])

/** Each setting must be of the same kind as its default, and inside a sane range. */
function readProps(type: PartType, raw: unknown, where: string): Part['props'] {
  const defaults = defaultProps(type) as Record<string, number | boolean>
  if (!isObject(raw)) fail(`${where} has no settings.`)
  const out: Record<string, number | boolean> = {}
  for (const [key, standard] of Object.entries(defaults)) {
    const given = raw[key] === undefined && ADDED_LATER.has(key) ? standard : raw[key]
    if (typeof standard === 'boolean') {
      if (typeof given !== 'boolean') fail(`${where}: ${key} must be true or false.`)
      out[key] = given
    } else {
      const [min, max] = propRange(type, key)
      out[key] = readNumber(given, `${where}: ${key}`, min, max)
    }
  }
  return out as unknown as Part['props']
}

export function propRange(type: PartType, key: string): [number, number] {
  const house = CONFIG.house
  if (key === 'startLevelPct') return [0, 100]
  if (key === 'startKPa') return [CONFIG.sim.controller.startKPaMin, CONFIG.sim.controller.startKPaMax]
  if (type === 'reducingValve') return [CONFIG.sim.reducingValve.setMinKPa, CONFIG.sim.reducingValve.setMaxKPa]
  if (type === 'bladderTank' && key === 'volumeL') return [CONFIG.sim.vessel.volumeMinL, CONFIG.sim.vessel.volumeMaxL]
  if (type === 'house') return key === 'widthM' ? [house.widthMinM, house.widthMaxM] : [house.heightMinM, house.heightMaxM]
  return [1e-6, 1e7]
}

function readPart(raw: unknown, index: number): Part {
  const where = `Part ${index + 1}`
  if (!isObject(raw)) fail(`${where} is not a part.`)
  const type = raw.type as PartType
  if (!PART_TYPES.includes(type)) fail(`${where} has an unknown type.`)
  const rot = raw.rot
  if (rot !== 0 && rot !== 1 && rot !== 2 && rot !== 3) fail(`${where}: the turn must be 0, 1, 2 or 3.`)
  if (typeof raw.flip !== 'boolean') fail(`${where}: mirrored must be true or false.`)
  if (typeof raw.name !== 'string' || raw.name.length > CONFIG.limits.nameMax) fail(`${where}: the name is missing or too long.`)
  return {
    id: readId(raw.id, `${where}: its id`),
    type,
    x: readNumber(raw.x, `${where}: x`, -1e5, 1e5),
    y: readNumber(raw.y, `${where}: y`, -1e5, 1e5),
    rot,
    flip: raw.flip,
    name: raw.name,
    props: readProps(type, raw.props, where),
  } as Part
}

function readRef(raw: unknown, where: string, ports: Map<string, Set<string>>): PortRef {
  if (!isObject(raw)) fail(`${where} is missing.`)
  const partId = readId(raw.partId, `${where}: the part`)
  const portId = readId(raw.portId, `${where}: the connection point`)
  if (!ports.get(partId)?.has(portId)) fail(`${where} is joined to something that is not on the drawing.`)
  return { partId, portId }
}

function readPipe(raw: unknown, index: number, ports: Map<string, Set<string>>): Pipe {
  const where = `Pipe ${index + 1}`
  if (!isObject(raw)) fail(`${where} is not a pipe.`)
  if (!PIPE_SIZES.includes(raw.size as PipeSize)) fail(`${where} has an unknown size.`)
  if (!Array.isArray(raw.via) || raw.via.length > 60) fail(`${where}: its corners are missing or too many.`)
  const a = readRef(raw.a, `${where}, first end`, ports)
  const b = readRef(raw.b, `${where}, second end`, ports)
  if (a.partId === b.partId && a.portId === b.portId) fail(`${where} starts and ends on the same point.`)
  return {
    id: readId(raw.id, `${where}: its id`),
    a,
    b,
    size: raw.size as PipeSize,
    via: raw.via.map((p, i) => {
      if (!isObject(p)) fail(`${where}: corner ${i + 1} is not a point.`)
      return { x: readNumber(p.x, `${where}: corner ${i + 1} x`, -1e5, 1e5), y: readNumber(p.y, `${where}: corner ${i + 1} y`, -1e5, 1e5) }
    }),
    lengthM: raw.lengthM === null || raw.lengthM === undefined ? null : readNumber(raw.lengthM, `${where}: its length`, 0.01, 10000),
  }
}

/** Read a document from untrusted data. Throws DocError with a message a person can act on. */
export function parseDoc(raw: unknown): ProjectDoc {
  if (!isObject(raw)) fail('The project is not a drawing.')
  if (raw.schemaVersion !== SCHEMA_VERSION) fail('The project was saved by a different version of the app.')
  if (!Array.isArray(raw.parts) || !Array.isArray(raw.pipes)) fail('The project has no parts or no pipes list.')
  if (raw.parts.length > CONFIG.limits.maxParts) fail(`A project may hold at most ${CONFIG.limits.maxParts} parts.`)
  if (raw.pipes.length > CONFIG.limits.maxPipes) fail(`A project may hold at most ${CONFIG.limits.maxPipes} pipes.`)
  const gridM = readNumber(raw.gridM, 'The grid scale', CONFIG.drawing.gridMMin, CONFIG.drawing.gridMMax)

  if (!isObject(raw.pipeSizes)) fail('The project has no pipe sizes.')
  const pipeSizes = {} as ProjectDoc['pipeSizes']
  for (const size of PIPE_SIZES) {
    const spec = raw.pipeSizes[size]
    if (!isObject(spec)) fail(`The ${size} pipe size is missing.`)
    pipeSizes[size] = { nominalMm: readNumber(spec.nominalMm, `The ${size} pipe size`, 1, 1000), boreMm: readNumber(spec.boreMm, `The ${size} pipe bore`, 1, 1000) }
  }

  const parts = raw.parts.map(readPart)
  const ids = new Set<string>()
  const ports = new Map<string, Set<string>>()
  for (const part of parts) {
    if (ids.has(part.id)) fail('Two parts share one id.')
    ids.add(part.id)
    ports.set(part.id, new Set(portsOf(part, gridM).map((p) => p.id)))
  }
  const pipes = raw.pipes.map((p, i) => readPipe(p, i, ports))
  for (const pipe of pipes) {
    if (ids.has(pipe.id)) fail('A pipe shares its id with something else.')
    ids.add(pipe.id)
  }
  return { schemaVersion: SCHEMA_VERSION, gridM, pipeSizes, parts, pipes }
}
