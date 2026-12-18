// The Test tab: run the plumbing live. A placeholder until the engine and the live drawing are built.
import type { TestTabProps } from '../project/tabs'

export function TestTab({ doc }: TestTabProps) {
  return (
    <div className="tab-body" data-control-id="test.placeholder">
      <h2>Test</h2>
      <p className="muted">
        The live test is not built yet. This project has {doc.parts.length} parts and {doc.pipes.length} pipes.
      </p>
    </div>
  )
}
