// The Setup tab: build the plumbing. A placeholder until the editor is built.
import type { SetupTabProps } from '../project/tabs'

export function SetupTab({ doc }: SetupTabProps) {
  return (
    <div className="tab-body" data-control-id="setup.placeholder">
      <h2>Setup</h2>
      <p className="muted">
        The editor is not built yet. This project has {doc.parts.length} parts and {doc.pipes.length} pipes.
      </p>
    </div>
  )
}
