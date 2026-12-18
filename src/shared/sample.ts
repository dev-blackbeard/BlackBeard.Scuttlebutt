// The sample project: a house on mains water with a backup tank and pump.
//
// Mains comes in through a stop valve and a check valve, then splits. One branch fills the tank
// through its float valve. The other is the bypass straight to the house, with its own check
// valve. The tank feeds the pump, which delivers through a third check valve into the house line.
// The house line feeds the geyser (then a shower and a hot tap) and a cold kitchen tap. Below the
// tank outlet a garden tap drains the tank by gravity, and a valved line runs down to a second
// tank at a lower level, whose outlet is capped with a stopper.
//
// A second sample, "House with automatic pump", is the same house with the pump replaced by a pump
// with a controller (see `autoSampleDoc`). `SAMPLES` lists both, each under a key.
//
// Ids are short and fixed so tests can name parts.
import { blankDoc, newPart, type GridPoint, type Part, type Pipe, type PipeSize, type ProjectDoc } from './model'

export const SAMPLE_NAME = 'House with tank and pump'
export const SAMPLE_DESCRIPTION = [
  'A classic water backup: mains, a tank with a float valve, a pump, a bypass and three check valves.',
  'Things to try in Test:',
  '1. Mains on: the tank fills and the house runs on the mains.',
  '2. Mains off, pump on: the house runs on the tank.',
  '3. In Setup, delete the bypass check valve (the pipe closes up). Back in Test, mains off and pump on: the pump sends water round into its own tank.',
  '4. Delete the mains check valve as well: now the pump pushes water back into the street.',
  '5. Open the garden tap to drain the tank.',
  '6. Open the transfer valve to fill the lower tank.',
].join('\n')

export function sampleDoc(): ProjectDoc {
  const doc = blankDoc()
  const parts: Part[] = [
    newPart('mains', 'mains', 2, 2, { name: 'Mains' }),
    newPart('valve', 'v-mains', 6, 2, { name: 'Mains stop valve' }),
    newPart('checkValve', 'c-mains', 10, 2, { name: 'Mains check valve' }),
    newPart('junction', 'j-in', 13, 2),
    newPart('junction', 'j-fill', 13, 11),
    newPart('valve', 'v-fill', 17, 11, { name: 'Tank fill valve' }),
    newPart('tank', 'tank', 24, 4, { name: 'Main tank' }),
    newPart('valve', 'v-bypass', 30, 14, { name: 'Bypass valve' }),
    newPart('checkValve', 'c-bypass', 36, 14, { name: 'Bypass check valve' }),
    newPart('junction', 'j-out', 30, 4),
    newPart('valve', 'v-pump', 33, 4, { name: 'Pump valve' }),
    newPart('pump', 'pump', 37, 4, { name: 'Pump' }),
    newPart('checkValve', 'c-pump', 41, 4, { name: 'Pump check valve' }),
    newPart('junction', 'j-house', 46, 4),
    newPart('junction', 'j-low', 30, 1),
    newPart('gardenTap', 'garden', 32, 1, { name: 'Garden tap' }),
    newPart('valve', 'v-transfer', 33, -2, { name: 'Transfer valve', props: { openAtStart: false } }),
    newPart('tank', 'tank-low', 40, -12, { name: 'Lower tank', props: { capacityL: 1000, heightM: 1.25, startLevelPct: 10, floatValve: true } }),
    newPart('stopper', 'stopper', 44, -12),
    newPart('junction', 'j-cold', 52, 4),
    newPart('geyser', 'geyser', 58, 12, { name: 'Geyser' }),
    newPart('junction', 'j-hot', 64, 12),
    newPart('shower', 'shower', 65, 8, { name: 'Shower' }),
    newPart('tap', 'tap-hot', 71, 5, { name: 'Basin hot tap' }),
    newPart('tap', 'tap-kitchen', 77, 5, { name: 'Kitchen cold tap' }),
  ]

  let n = 0
  const pipe = (a: string, b: string, size: PipeSize, via: GridPoint[] = []): Pipe => {
    const [aPart, aPort] = a.split('.')
    const [bPart, bPort] = b.split('.')
    return { id: `p${++n}`, a: { partId: aPart, portId: aPort }, b: { partId: bPart, portId: bPort }, size, via, lengthM: null }
  }
  const pipes: Pipe[] = [
    // In from the street.
    pipe('mains.out', 'v-mains.a', 'thick'),
    pipe('v-mains.b', 'c-mains.in', 'thick'),
    pipe('c-mains.out', 'j-in.j', 'thick'),
    pipe('j-in.j', 'j-fill.j', 'thick'),
    // To the tank.
    pipe('j-fill.j', 'v-fill.a', 'thick'),
    pipe('v-fill.b', 'tank.inlet', 'thick'),
    // The bypass, over the tank and down to the house line.
    pipe('j-fill.j', 'v-bypass.a', 'thick', [{ x: 13, y: 14 }]),
    pipe('v-bypass.b', 'c-bypass.in', 'thick'),
    pipe('c-bypass.out', 'j-house.j', 'thick', [{ x: 46, y: 14 }]),
    // Tank to pump to house.
    pipe('tank.outlet', 'j-out.j', 'thick'),
    pipe('j-out.j', 'v-pump.a', 'thick'),
    pipe('v-pump.b', 'pump.in', 'thick'),
    pipe('pump.out', 'c-pump.in', 'thick'),
    pipe('c-pump.out', 'j-house.j', 'thick'),
    // Below the tank outlet: the garden tap and the line to the lower tank.
    pipe('j-out.j', 'j-low.j', 'thick'),
    pipe('j-low.j', 'garden.in', 'thin'),
    pipe('j-low.j', 'v-transfer.a', 'thick', [{ x: 30, y: -2 }]),
    pipe('v-transfer.b', 'tank-low.inlet', 'thick', [{ x: 38, y: -2 }]),
    pipe('tank-low.outlet', 'stopper.a', 'thick'),
    // The house.
    pipe('j-house.j', 'j-cold.j', 'thick'),
    pipe('j-cold.j', 'geyser.in', 'thick', [{ x: 52, y: 12 }]),
    pipe('geyser.out', 'j-hot.j', 'thick'),
    pipe('j-hot.j', 'shower.in', 'thin'),
    pipe('j-hot.j', 'tap-hot.in', 'thin', [{ x: 70, y: 12 }]),
    pipe('j-cold.j', 'tap-kitchen.in', 'thin', [{ x: 76, y: 4 }]),
  ]
  return { ...doc, parts, pipes }
}

// ----------------------------------------------------------------------------- the second sample

export const AUTO_SAMPLE_NAME = 'House with automatic pump'
export const AUTO_SAMPLE_DESCRIPTION = [
  'The same house, with a pump that has an automatic controller. It starts when the pressure falls and stops when the water stops. Its check valve is built in, so there is no separate one.',
  'Things to try in Test:',
  '1. Mains on, open a tap: the pump stands by, and the mains feeds the house.',
  '2. Close the taps and turn the mains off: the pump still stands by, because the bypass check valve keeps the pressure in. Open a tap and the pump starts at once. Close the tap and it stops about 10 seconds later.',
  '3. In Setup, delete the bypass check valve and the mains check valve. Turn the mains off: the pump starts the moment the mains goes, and water runs back into the street.',
  '4. Put them back, then delete only the bypass check valve. Turn the mains off: the pump starts at once and keeps running, sending water round into its own tank. It stays on until the tank is full.',
].join('\n')

/** The sample house with the pump swapped for a pump with a controller, and the pump's own check valve left out. */
export function autoSampleDoc(): ProjectDoc {
  const doc = sampleDoc()
  const parts = doc.parts
    .filter((p) => p.id !== 'c-pump')
    .map((p): Part => (p.id === 'pump' ? newPart('autoPump', 'pump', p.x, p.y, { name: 'Pump with controller' }) : p))
  // The pump's outlet now goes straight to the house line.
  const pipes = doc.pipes
    .filter((p) => p.a.partId !== 'c-pump' && p.b.partId !== 'c-pump')
    .concat({ id: 'p-pump-house', a: { partId: 'pump', portId: 'out' }, b: { partId: 'j-house', portId: 'j' }, size: 'thick', via: [], lengthM: null })
  return { ...doc, parts, pipes }
}

/** The samples, in the order they are offered. Each has a key that is kept for good: the database remembers which were added. */
export interface Sample {
  key: string
  name: string
  description: string
  doc: () => ProjectDoc
}
export const SAMPLES: readonly Sample[] = [
  { key: 'tank-and-pump', name: SAMPLE_NAME, description: SAMPLE_DESCRIPTION, doc: sampleDoc },
  { key: 'automatic-pump', name: AUTO_SAMPLE_NAME, description: AUTO_SAMPLE_DESCRIPTION, doc: autoSampleDoc },
]
export const sampleByKey = (key: string): Sample | undefined => SAMPLES.find((s) => s.key === key)
