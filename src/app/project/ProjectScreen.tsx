// A project: its name and save status, the tab panel on the left, and the open tab. The document
// lives in useProject; the tabs only show it and ask for changes.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CONFIG } from '../../shared/config'
import { navigate, projectPath, type ProjectTab } from '../core'
import { useHeaderSlot } from '../layout/headerSlot'
import { useLayout } from '../layout/useLayout'
import { ProjectNav, type ProjectNavTab } from '../ProjectNav'
import { SetupTab } from '../setup/SetupTab'
import { TestTab } from '../test/TestTab'
import { useProject } from './useProject'
import './project.css'

const TABS: ProjectNavTab[] = [
  { id: 'setup', label: 'Setup' },
  { id: 'test', label: 'Test' },
]

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

function NameEditor({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(name)
  const done = useRef(false)
  if (!editing) {
    return (
      <h1 className="project-name" data-control-id="project.name">
        <button
          type="button"
          className="link project-name-button"
          title="Click to rename"
          data-control-id="project.rename"
          onClick={() => {
            done.current = false
            setText(name)
            setEditing(true)
          }}
        >
          {name}
        </button>
      </h1>
    )
  }
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    setEditing(false)
    const next = text.trim()
    if (save && next && next !== name) onRename(next)
  }
  return (
    <input
      type="text"
      autoFocus
      className="project-name-input"
      aria-label="Project name"
      maxLength={CONFIG.limits.nameMax}
      value={text}
      data-control-id="project.name-input"
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true)
        else if (e.key === 'Escape') finish(false)
      }}
    />
  )
}

export function ProjectScreen({ projectId, tab }: { projectId: string; tab: ProjectTab }) {
  const project = useProject(projectId)
  const { undo, redo } = project
  const slot = useHeaderSlot()
  const layout = useLayout()
  // The project's own part of the one top bar.
  const inBar = (content: ReactNode) => (slot ? createPortal(content, slot) : null)

  // Undo and redo from the keyboard, unless the person is typing in a field.
  useEffect(() => {
    if (tab !== 'setup') return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || isTyping(e.target)) return
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (key === 'y' && !e.shiftKey) {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, undo, redo])

  const back = layout.compact ? (
    <button type="button" className="icon project-back" aria-label="Projects" data-control-id="project.back" onClick={() => navigate('/')}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </button>
  ) : (
    <>
      <span className="header-sep" aria-hidden="true">|</span>
      <button type="button" className="link" data-control-id="project.back" onClick={() => navigate('/')}>
        Projects
      </button>
      <span className="header-sep" aria-hidden="true">›</span>
    </>
  )

  if (project.load.kind !== 'ready' || !project.doc) {
    return (
      <div className="project" data-control-id="project">
        {inBar(back)}
        <div className="project-message" data-control-id={`project.${project.load.kind}`}>
          {project.load.kind === 'loading' && <p className="muted">Loading the project...</p>}
          {project.load.kind === 'notfound' && (
            <>
              <h2>This project is not here</h2>
              <p className="muted">It may have been deleted, or the address is wrong.</p>
              <button type="button" className="primary" data-control-id="project.not-found.back" onClick={() => navigate('/')}>
                Back to projects
              </button>
            </>
          )}
          {project.load.kind === 'error' && (
            <>
              <h2>The project did not load</h2>
              <p className="error-box" data-control-id="project.error.message">
                {project.load.message}
              </p>
              <button type="button" data-control-id="project.error.retry" onClick={() => void project.reload()}>
                Try again
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  const status = project.status
  return (
    <div className="project" data-control-id="project">
      {inBar(
        <>
        {back}
        <NameEditor name={project.name} onRename={project.rename} />
        <span className={'save-status save-' + status} role="status" data-control-id="project.save-status" data-status={status}>
          {status === 'saved' && 'Saved'}
          {(status === 'saving' || status === 'dirty') && 'Saving...'}
          {status === 'failed' && `Not saved: ${project.reason}`}
          {status === 'conflict' && 'Not saved: changed elsewhere'}
        </span>
        {status === 'failed' && (
          <button type="button" className="small" data-control-id="project.save-retry" onClick={project.retry}>
            Try again
          </button>
        )}
        </>,
      )}
      {status === 'conflict' && (
        <div className="conflict-box" role="alert" data-control-id="project.conflict">
          <span>Someone else changed this project, so your latest changes were not saved. Nothing has been overwritten.</span>
          <button type="button" className="primary small" data-control-id="project.load-theirs" onClick={project.loadTheirs}>
            Load their version
          </button>
        </div>
      )}
      <div className="project-body">
        {!layout.compact && <ProjectNav tabs={TABS} active={tab} defaultCollapsed={layout.widthClass !== 'large'} onSelect={(next) => navigate(projectPath(projectId, next))} />}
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
