// The settings of each part, as the Settings panel shows them: a plain label, a unit, and the
// limits a typed number must keep to. The names and defaults are in model.ts and config.ts.
import { CONFIG } from '../../shared/config'
import type { PartType, PropsByType } from '../../shared/model'
import type { NumberRule } from './edit'

export type FieldSpec =
  | { kind: 'number'; key: string; label: string; unit: string; rule: NumberRule }
  | { kind: 'check'; key: string; label: string }

const MORE_THAN_NOTHING: NumberRule = { min: 0, moreThanMin: true, max: 1e7 }
const num = (key: string, label: string, unit: string, rule: NumberRule = MORE_THAN_NOTHING): FieldSpec => ({ kind: 'number', key, label, unit, rule })
const check = (key: string, label: string): FieldSpec => ({ kind: 'check', key, label })

const outlet = (): FieldSpec[] => [
  num('flowAtRefLMin', `Flow when fully open at ${CONFIG.outletReferenceKPa} kPa`, 'L/min'),
  check('openAtStart', 'Open when the test starts'),
]

export const FIELDS: { [T in PartType]: FieldSpec[] } = {
  mains: [num('pressureKPa', 'Pressure', 'kPa'), check('onAtStart', 'On when the test starts')],
  tank: [
    num('capacityL', 'Capacity', 'L'),
    num('heightM', 'Height', 'm'),
    num('startLevelPct', 'Level when the test starts', '%', { min: 0, max: 100 }),
    check('floatValve', 'Float valve on the inlet'),
    check('inletRight', 'Inlet on the right (the same side as the outlet)'),
  ],
  pump: [num('shutOffKPa', 'Shut-off pressure', 'kPa'), num('maxFlowLMin', 'Flow with the outlet open', 'L/min'), check('onAtStart', 'On when the test starts')],
  autoPump: [
    num('shutOffKPa', 'Shut-off pressure', 'kPa'),
    num('maxFlowLMin', 'Flow with the outlet open', 'L/min'),
    num('startKPa', 'Starts when the pressure falls below', 'kPa', { min: CONFIG.sim.controller.startKPaMin, max: CONFIG.sim.controller.startKPaMax }),
    num('stopDelayS', 'Stops after the flow has stopped for', 's'),
  ],
  valve: [check('openAtStart', 'Open when the test starts')],
  checkValve: [],
  reducingValve: [num('setKPa', 'Holds the pressure after it at', 'kPa', { min: CONFIG.sim.reducingValve.setMinKPa, max: CONFIG.sim.reducingValve.setMaxKPa })],
  stopper: [],
  junction: [],
  tap: outlet(),
  shower: outlet(),
  gardenTap: outlet(),
  bladderTank: [
    num('volumeL', 'Size', 'L', { min: CONFIG.sim.vessel.volumeMinL, max: CONFIG.sim.vessel.volumeMaxL }),
    num('prechargeKPa', 'Air pre-charge', 'kPa'),
    num('ratedKPa', 'Rated pressure', 'kPa'),
  ],
  toilet: [num('cisternL', 'Cistern volume', 'L'), num('flowAtRefLMin', `Fill flow at ${CONFIG.outletReferenceKPa} kPa`, 'L/min')],
  house: [
    num('widthM', 'Width', 'm', { min: CONFIG.house.widthMinM, max: CONFIG.house.widthMaxM }),
    num('heightM', 'Height of the walls', 'm', { min: CONFIG.house.heightMinM, max: CONFIG.house.heightMaxM }),
  ],
  geyser: [num('volumeL', 'Volume', 'L'), num('ratedKPa', 'Rated pressure', 'kPa')],
}

/** The current value of a setting. */
export const readProp = (props: PropsByType[PartType], key: string): number | boolean => (props as unknown as Record<string, number | boolean>)[key]

/** What a connection point is called in words. */
export function portWords(type: PartType, portId: string): string {
  if (type === 'tank') return portId === 'inlet' ? 'inlet at the top' : 'outlet at the bottom'
  if (type === 'geyser') return portId === 'in' ? 'cold in' : 'hot out'
  if (type === 'valve') return portId === 'a' ? 'one end' : 'other end'
  switch (portId) {
    case 'in':
      return 'inlet'
    case 'out':
      return 'outlet'
    default:
      return 'end'
  }
}
