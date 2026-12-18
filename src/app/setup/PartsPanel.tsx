// The parts panel: every part that can be put on the drawing, grouped, each with its drawing, its
// name and a line about it. Press on one and drag it onto the drawing; a plain click adds it in
// the middle of what is on the screen.
import type { PointerEvent as ReactPointerEvent } from 'react'
import { CONFIG } from '../../shared/config'
import { newPart, type PartType, type PipeSize, type ProjectDoc } from '../../shared/model'
import { PART_GROUPS, PART_KINDS, tankSquares } from '../../shared/parts'
import { ICON_BOX, PartSymbol } from '../diagram/symbols'

export function PartIcon({ type }: { type: PartType }) {
  const part = newPart(type, 'icon', 0, 0)
  if (type === 'house') {
    // The real outline is far too big for the panel: a small house in the same style.
    return (
      <svg className="setup-icon" viewBox="-0.3 -3.2 4.6 3.4" aria-hidden="true">
        <g className="dg-symbol" strokeWidth={0.16}>
          <path d="M0,0 V-1.8 L2,-3 L4,-1.8 V0 Z" className="dg-house" />
        </g>
      </svg>
    )
  }
  let [x, y, w, h] = ICON_BOX[type]
  if (type === 'tank') {
    const t = tankSquares(part as ReturnType<typeof newPart<'tank'>>, CONFIG.drawing.gridM)
    // A real tank is big: draw it small enough for the panel, in the same shape.
    return (
      <svg className="setup-icon" viewBox={`${-t.halfWidth - 0.6} ${-(t.height + 0.8)} ${2 * t.halfWidth + 1.2} ${t.height + 1.4}`} aria-hidden="true">
        <g transform="scale(1,-1)">
          <g className="dg-symbol" strokeWidth={0.2}>
            <PartSymbol part={part} gridM={CONFIG.drawing.gridM} visual={{ levelPct: 50, waterPct: 50 }} />
          </g>
        </g>
      </svg>
    )
  }
  return (
    <svg className="setup-icon" viewBox={`${x} ${-(y + h)} ${w} ${h}`} aria-hidden="true">
      <g transform="scale(1,-1)">
        <g className="dg-symbol" strokeWidth={CONFIG.drawing.partStrokeSquares * 1.3}>
          <PartSymbol part={part} gridM={CONFIG.drawing.gridM} />
        </g>
      </g>
    </svg>
  )
}

export function PartsPanel({ doc, pipeSize, onPipeSize, onStartDrag }: { doc: ProjectDoc; pipeSize: PipeSize; onPipeSize: (s: PipeSize) => void; onStartDrag: (type: PartType, e: ReactPointerEvent) => void }) {
  return (
    <aside className="setup-parts" data-control-id="setup.parts">
      <div className="setup-block">
        <h3>Pipe size</h3>
        <div className="setup-switch" role="group" aria-label="Pipe size">
          {(['thin', 'thick'] as const).map((size) => (
            <button
              key={size}
              type="button"
              className={pipeSize === size ? 'toggled' : ''}
              aria-pressed={pipeSize === size}
              data-control-id={`setup.pipeSize.${size}`}
              onClick={() => onPipeSize(size)}
            >
              <span className="setup-switch-name">{size === 'thin' ? 'Thin' : 'Thick'}</span>
              <span className="setup-switch-size">{doc.pipeSizes[size].nominalMm} mm</span>
            </button>
          ))}
        </div>
        <p className="muted setup-tip">New pipes are drawn in this size.</p>
      </div>
      {PART_GROUPS.map((group) => {
        const kinds = Object.values(PART_KINDS).filter((k) => k.group === group.id)
        if (!kinds.length) return null
        return (
          <div className="setup-block" key={group.id}>
            <h3>{group.label}</h3>
            <div className="setup-part-list">
              {kinds.map((kind) => (
                <div
                  key={kind.type}
                  className="setup-part"
                  role="button"
                  tabIndex={0}
                  data-control-id={`setup.part.${kind.type}`}
                  title={`Drag the ${kind.label.toLowerCase()} onto the drawing`}
                  onPointerDown={(e) => e.button === 0 && onStartDrag(kind.type, e)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onStartDrag(kind.type, e as unknown as ReactPointerEvent)
                    }
                  }}
                >
                  <PartIcon type={kind.type} />
                  <span className="setup-part-text">
                    <span className="setup-part-name">{kind.label}</span>
                    <span className="setup-part-hint">{kind.hint}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </aside>
  )
}
