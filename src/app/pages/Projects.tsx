// The projects list. A placeholder until projects are stored: it opens the sample, unsaved.
import { SAMPLE_NAME } from '../../shared/sample'
import { navigate, projectPath } from '../core'

export function Projects() {
  return (
    <div className="page page-fill">
      <div className="title-row">
        <h1>Projects</h1>
      </div>
      <p className="muted empty-state" data-control-id="projects.placeholder">
        Projects are not stored yet.{' '}
        <button type="button" className="link" data-control-id="projects.open-sample" onClick={() => navigate(projectPath('sample'))}>
          Open "{SAMPLE_NAME}"
        </button>
      </p>
    </div>
  )
}
