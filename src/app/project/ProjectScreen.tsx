// A project: its name, the tab panel on the left, and the open tab.
//
// For now the document is held in memory and lost on reload: /project/blank starts empty and any
// other id opens the sample. The projects work replaces `useProject` with loading, saving, undo
// and redo; the tabs do not change.
import { useState } from 'react'
import { blankDoc } from '../../shared/model'
import { SAMPLE_NAME, sampleDoc } from '../../shared/sample'
import { navigate, projectPath, type ProjectTab } from '../core'
import { ProjectNav, type ProjectNavTab } from '../ProjectNav'
import { SetupTab } from '../setup/SetupTab'
import { TestTab } from '../test/TestTab'

const TABS: ProjectNavTab[] = [
  { id: 'setup', label: 'Setup' },
  { id: 'test', label: 'Test' },
]

function useProject(projectId: string) {
  const blank = projectId === 'blank'
  const [doc, setDoc] = useState(blank ? blankDoc : sampleDoc)
  return { name: blank ? 'Blank project' : SAMPLE_NAME, doc, onChange: setDoc, undo: () => {}, redo: () => {}, canUndo: false, canRedo: false }
}

export function ProjectScreen({ projectId, tab }: { projectId: string; tab: ProjectTab }) {
  const project = useProject(projectId)
  return (
    <div className="project" data-control-id="project">
      <div className="project-header">
        <button type="button" className="link" data-control-id="project.back" onClick={() => navigate('/')}>
          Projects
        </button>
        <h1 data-control-id="project.name">{project.name}</h1>
      </div>
      <div className="project-body">
        <ProjectNav tabs={TABS} active={tab} onSelect={(next) => navigate(projectPath(projectId, next))} />
        <section className="tab-panel" data-control-id={`project.panel.${tab}`}>
          {tab === 'setup' ? (
            <SetupTab doc={project.doc} onChange={project.onChange} undo={project.undo} redo={project.redo} canUndo={project.canUndo} canRedo={project.canRedo} />
          ) : (
            <TestTab doc={project.doc} />
          )}
        </section>
      </div>
    </div>
  )
}
