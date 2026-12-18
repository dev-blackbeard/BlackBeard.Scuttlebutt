// A small demonstration of the props the Test tab will feed to <Diagram>, drawn on the sample
// project. Nothing here is real engine output: it is made up so the drawing can be seen in each
// state. To see it, open any project's Setup tab with ?diagramDemo on the address, for example
// /project/sample/setup?diagramDemo
//
// The Test tab builds the same three records from the engine's answer:
//   pipeStates   one entry per pipe: flowing (with its flow and direction), still, or dry
//   partStates   one entry per part: on, open, tank level, check valve passing or holding
//   readouts     the text beside a part
import { useState } from 'react'
import type { ProjectDoc } from '../../shared/model'
import { Diagram, type HighlightKind, type PartVisual, type PipeVisual, type Readout } from './Diagram'

/** Made-up state for the sample project's ids; any id the document does not have is ignored. */
export function demoProps(doc: ProjectDoc, open: Record<string, boolean>) {
  const pipeStates: Record<string, PipeVisual> = {}
  const flowing = new Set(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p20', 'p21', 'p22', 'p23', 'p24', 'p25'])
  const backwards = new Set(['p14'])
  for (const pipe of doc.pipes) {
    if (flowing.has(pipe.id)) pipeStates[pipe.id] = { state: 'flowing', flowLMin: 14 + (pipe.size === 'thick' ? 20 : 0), dir: 1 }
    else if (backwards.has(pipe.id)) pipeStates[pipe.id] = { state: 'flowing', flowLMin: 6, dir: -1 }
    else if (pipe.id === 'p19') pipeStates[pipe.id] = { state: 'dry' }
    else pipeStates[pipe.id] = { state: 'still' }
  }
  const partStates: Record<string, PartVisual> = {
    mains: { on: true },
    pump: { on: false },
    tank: { levelPct: 62 },
    'tank-low': { levelPct: 10 },
    'v-mains': { open: open['v-mains'] ?? true },
    'v-transfer': { open: open['v-transfer'] ?? false },
    'c-mains': { passing: true },
    'c-pump': { passing: false },
    shower: { open: false },
    'tap-kitchen': { open: true },
    garden: { open: false },
  }
  const readouts: Record<string, Readout> = {
    tank: { lines: ['1550 L', '62 %', 'full in 2 h 50 min'] },
    'tap-kitchen': { lines: ['9.6 L/min', '310 kPa'] },
    geyser: { lines: ['390 kPa', 'rated 400 kPa'], side: 'above' },
    'c-pump': { lines: ['Water is going back'], tone: 'warning', side: 'below' },
  }
  const highlight: { parts: Record<string, HighlightKind>; pipes: Record<string, HighlightKind> } = { parts: { 'c-pump': 'warning' }, pipes: { p14: 'warning' } }
  return { pipeStates, partStates, readouts, highlight }
}

export function DiagramDemo({ doc }: { doc: ProjectDoc }) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const props = demoProps(doc, open)
  return (
    <div className="setup-demo" data-control-id="diagram.demo">
      <Diagram
        doc={doc}
        {...props}
        // The valves are controls here: click one to open or close it.
        onPartClick={(id) => setOpen((o) => ({ ...o, [id]: !(o[id] ?? props.partStates[id]?.open ?? true) }))}
        clickableParts={['v-mains', 'v-transfer']}
      />
    </div>
  )
}
