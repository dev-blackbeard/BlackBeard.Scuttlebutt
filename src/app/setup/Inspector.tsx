// The settings of whatever is selected: a part, a pipe, or (with nothing selected) the project.
// Typed numbers are checked when you leave the box or press Enter. Nonsense is refused with a
// sentence and stays in the box, so nothing you typed is lost.
import { useEffect, useState } from 'react'
import { CONFIG } from '../../shared/config'
import type { Part, PartType, Pipe, PipeSize, PortRef, ProjectDoc } from '../../shared/model'
import { PART_KINDS, drawnLengthM, looseEnds, partLabel } from '../../shared/parts'
import { EditError, readTypedNumber, setGridM, setPartName, setPartProps, setPipeLength, setPipeSize, setPipeSizeSpec, shownLengthM, type NumberRule } from './edit'
import { FIELDS, portWords, readProp } from './fields'
import { SidePanel } from '../layout/SidePanel'

export type Selection = { kind: 'part'; id: string } | { kind: 'pipe'; id: string }

const show = (v: number) => String(Number(v.toPrecision(6)))

function NumberField({ id, label, unit, value, rule, onCommit, help }: { id: string; label: string; unit: string; value: number; rule: NumberRule; onCommit: (v: number) => void; help?: string }) {
  const [text, setText] = useState(show(value))
  const [error, setError] = useState('')
  useEffect(() => {
    setText(show(value))
    setError('')
  }, [value])
  const commit = () => {
    const read = readTypedNumber(text, rule)
    if (!read.ok) return setError(read.message)
    if (read.value === value) return setError('')
    try {
      onCommit(read.value)
      setError('')
    } catch (e) {
      if (e instanceof EditError) setError(e.message)
      else throw e
    }
  }
  return (
    <label className="field setup-field">
      <span>{label}</span>
      <span className="setup-input-row">
        <input
          type="text" inputMode="decimal" value={text} data-control-id={id} aria-invalid={!!error}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') {
              setText(show(value))
              setError('')
            }
          }}
        />
        <span className="setup-unit">{unit}</span>
      </span>
      {help && !error && <span className="muted setup-help">{help}</span>}
      {error && (
        <span className="setup-error" role="alert" data-control-id={`${id}.error`}>
          {error}
        </span>
      )}
    </label>
  )
}

function TextField({ id, label, value, placeholder, onCommit }: { id: string; label: string; value: string; placeholder: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value)
  const [error, setError] = useState('')
  useEffect(() => setText(value), [value])
  const commit = () => {
    if (text.trim() === value) return
    try {
      onCommit(text)
      setError('')
    } catch (e) {
      if (e instanceof EditError) setError(e.message)
      else throw e
    }
  }
  return (
    <label className="field setup-field">
      <span>{label}</span>
      <input type="text" value={text} placeholder={placeholder} data-control-id={id} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      {error && (
        <span className="setup-error" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}

function PartSettings({ doc, part, onChange }: { doc: ProjectDoc; part: Part; onChange: (d: ProjectDoc) => void }) {
  const kind = PART_KINDS[part.type]
  const fields = FIELDS[part.type]
  const heightM = part.y * doc.gridM
  return (
    <div className="setup-settings" data-control-id="setup.settings.part">
      <h2>{kind.label}</h2>
      <p className="muted setup-help">{kind.hint}.</p>
      <TextField id="setup.part.name" label="Name" value={part.name} placeholder={kind.label} onCommit={(v) => onChange(setPartName(doc, part.id, v))} />
      {fields.map((f) =>
        f.kind === 'number' ? (
          <NumberField
            key={f.key} id={`setup.prop.${f.key}`} label={f.label} unit={f.unit} rule={f.rule}
            value={readProp(part.props, f.key) as number}
            onCommit={(v) => onChange(setPartProps(doc, part.id, { [f.key]: v } as never))}
          />
        ) : (
          <label className="setup-check" key={f.key}>
            <input type="checkbox" checked={readProp(part.props, f.key) as boolean} data-control-id={`setup.prop.${f.key}`} onChange={(e) => onChange(setPartProps(doc, part.id, { [f.key]: e.target.checked } as never))} />
            <span>{f.label}</span>
          </label>
        ),
      )}
      <p className="muted setup-help" data-control-id="setup.part.height">
        {part.type === 'tank' ? 'Its base is' : part.type === 'house' ? 'Its floor is' : 'It sits'} {Number((heightM).toPrecision(3))} m {heightM < 0 ? 'below' : 'above'} the ground line.
      </p>
    </div>
  )
}

function PipeSettings({ doc, pipe, onChange }: { doc: ProjectDoc; pipe: Pipe; onChange: (d: ProjectDoc) => void }) {
  const drawn = drawnLengthM(doc, pipe)
  const name = (r: PortRef) => {
    const part = doc.parts.find((p) => p.id === r.partId)
    return part ? `${partLabel(part)}, ${portWords(part.type, r.portId)}` : 'a part that is gone'
  }
  return (
    <div className="setup-settings" data-control-id="setup.settings.pipe">
      <h2>Pipe</h2>
      <p className="muted setup-help">
        From {name(pipe.a)} to {name(pipe.b)}.
      </p>
      <div className="field setup-field">
        <span>Size</span>
        <div className="setup-switch" role="group" aria-label="Size of this pipe">
          {(['thin', 'thick'] as const).map((size: PipeSize) => (
            <button key={size} type="button" className={pipe.size === size ? 'toggled' : ''} aria-pressed={pipe.size === size} data-control-id={`setup.pipe.size.${size}`} onClick={() => onChange(setPipeSize(doc, pipe.id, size))}>
              <span className="setup-switch-name">{size === 'thin' ? 'Thin' : 'Thick'}</span>
              <span className="setup-switch-size">{doc.pipeSizes[size].nominalMm} mm</span>
            </button>
          ))}
        </div>
      </div>
      <NumberField
        id="setup.pipe.length" label="Length" unit="m" value={shownLengthM(doc, pipe)} rule={{ min: 0.01, max: 10000 }}
        onCommit={(v) => onChange(setPipeLength(doc, pipe.id, v))}
        help={pipe.lengthM === null ? 'This is the drawn length. Type a number for a longer or shorter run.' : `Typed. The drawn length is ${Number(drawn.toPrecision(3))} m.`}
      />
      <button type="button" className="small" disabled={pipe.lengthM === null} data-control-id="setup.pipe.useDrawn" onClick={() => onChange(setPipeLength(doc, pipe.id, null))}>
        Use the drawn length
      </button>
    </div>
  )
}

function ProjectSettings({ doc, onChange }: { doc: ProjectDoc; onChange: (d: ProjectDoc) => void }) {
  const { gridMMin, gridMMax } = CONFIG.drawing
  return (
    <div className="setup-settings" data-control-id="setup.settings.project">
      <h2>Drawing</h2>
      <p className="muted setup-help">Click a part or a pipe to see its settings.</p>
      <NumberField id="setup.grid" label="One square is" unit="m" value={doc.gridM} rule={{ min: gridMMin, max: gridMMax }} onCommit={(v) => onChange(setGridM(doc, v))} help="The drawing is to scale: this sets how long each pipe is." />
      {(['thin', 'thick'] as const).map((size) => (
        <div className="setup-pair" key={size}>
          <NumberField id={`setup.size.${size}.nominal`} label={`${size === 'thin' ? 'Thin' : 'Thick'} pipe, size`} unit="mm" value={doc.pipeSizes[size].nominalMm} rule={{ min: 1, max: 1000 }} onCommit={(v) => onChange(setPipeSizeSpec(doc, size, { nominalMm: v }))} />
          <NumberField id={`setup.size.${size}.bore`} label="Inside width" unit="mm" value={doc.pipeSizes[size].boreMm} rule={{ min: 1, max: 1000 }} onCommit={(v) => onChange(setPipeSizeSpec(doc, size, { boreMm: v }))} />
        </div>
      ))}
    </div>
  )
}

export function LooseEnds({ doc, onPick }: { doc: ProjectDoc; onPick: (partId: string) => void }) {
  const loose = looseEnds(doc)
  const shown = loose.slice(0, 8)
  return (
    <div className="setup-loose" data-control-id="setup.loose">
      <h3>
        Loose ends <span className="count-badge" data-control-id="setup.loose.count">{loose.length}</span>
      </h3>
      {loose.length === 0 ? (
        <p className="muted setup-help">Every connection point has a pipe.</p>
      ) : (
        <>
          <p className="muted setup-help">A point with no pipe is treated as capped. That is fine if you meant it.</p>
          <ul>
            {shown.map((ref) => {
              const part = doc.parts.find((p) => p.id === ref.partId)!
              return (
                <li key={`${ref.partId}.${ref.portId}`}>
                  <button type="button" className="link" data-control-id={`setup.loose.${ref.partId}.${ref.portId}`} onClick={() => onPick(ref.partId)}>
                    {partLabel(part)}, {portWords(part.type as PartType, ref.portId)}
                  </button>
                </li>
              )
            })}
          </ul>
          {loose.length > shown.length && <p className="muted setup-help">and {loose.length - shown.length} more</p>}
        </>
      )}
    </div>
  )
}

export function Inspector({ doc, selection, onChange, onPickLoose, defaultOpen }: { doc: ProjectDoc; selection: Selection | null; onChange: (d: ProjectDoc) => void; onPickLoose: (partId: string) => void; defaultOpen: boolean }) {
  const part = selection?.kind === 'part' ? doc.parts.find((p) => p.id === selection.id) : undefined
  const pipe = selection?.kind === 'pipe' ? doc.pipes.find((p) => p.id === selection.id) : undefined
  const loose = looseEnds(doc).length
  return (
    <SidePanel
      id="setup.settings"
      title="Settings"
      defaultOpen={defaultOpen}
      badges={
        loose > 0 ? (
          <span className="badges">
            <span className="badge badge-warning" title={`${loose} loose ends`} data-control-id="setup.settings.badge">
              {loose}
              <span className="sr-only"> loose ends</span>
            </span>
          </span>
        ) : null
      }
      railStatus={`${loose} loose ends`}
    >
      <div className="setup-inspector" data-control-id="setup.inspector">
        {part ? <PartSettings key={part.id} doc={doc} part={part} onChange={onChange} /> : pipe ? <PipeSettings key={pipe.id} doc={doc} pipe={pipe} onChange={onChange} /> : <ProjectSettings doc={doc} onChange={onChange} />}
        <LooseEnds doc={doc} onPick={onPickLoose} />
      </div>
    </SidePanel>
  )
}
