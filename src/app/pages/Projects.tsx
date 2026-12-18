// The projects list: open, create, duplicate, rename and delete.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { ConflictResponse, ProjectListResponse, ProjectResponse } from '../../shared/api'
import { CONFIG } from '../../shared/config'
import type { ProjectSummary } from '../../shared/model'
import { SAMPLE_NAME } from '../../shared/sample'
import { api, ApiError } from '../api'
import { navigate, projectPath } from '../core'
import { Modal } from '../ui'
import './projects.css'

type Dialog = { kind: 'create' } | { kind: 'rename'; project: ProjectSummary } | { kind: 'delete'; project: ProjectSummary }

const firstLine = (text: string, max = 90) => {
  const line = text.split('\n')[0].trim()
  return line.length > max ? line.slice(0, max - 1).trimEnd() + '…' : line
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

function CreateDialog({ onClose, onDone }: { onClose: () => void; onDone: (p: ProjectSummary) => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [from, setFrom] = useState<'blank' | 'sample'>('blank')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      // From the sample, an empty description means the sample's own.
      const body = { name: name.trim() || (from === 'sample' ? SAMPLE_NAME : ''), ...(description.trim() || from === 'blank' ? { description } : {}), from }
      const { project } = await api<ProjectResponse>('POST', '/projects', body)
      onDone(project)
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }
  return (
    <Modal title="Create project" onClose={onClose} controlId="projects.create-dialog">
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Name</span>
          <input type="text" autoFocus maxLength={CONFIG.limits.nameMax} value={name} data-control-id="projects.create.name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Description (optional)</span>
          <textarea maxLength={CONFIG.limits.descriptionMax} value={description} data-control-id="projects.create.description" onChange={(e) => setDescription(e.target.value)} />
        </label>
        <fieldset className="choice">
          <legend>Start from</legend>
          <label>
            <input type="radio" name="from" checked={from === 'blank'} data-control-id="projects.create.from-blank" onChange={() => setFrom('blank')} /> A blank project
          </label>
          <label>
            <input type="radio" name="from" checked={from === 'sample'} data-control-id="projects.create.from-sample" onChange={() => setFrom('sample')} /> A copy of the sample
          </label>
        </fieldset>
        {error && (
          <p className="error-box" data-control-id="projects.create.error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" data-control-id="projects.create.cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || (from === 'blank' && !name.trim())} data-control-id="projects.create.submit">
            Create
          </button>
        </div>
      </form>
    </Modal>
  )
}

function RenameDialog({ project, onClose, onDone }: { project: ProjectSummary; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      // The list does not carry the document, so a rename sends only the words. If the project
      // was saved since the list loaded, take the stored version and send the words again: the
      // drawing is not touched either way.
      const url = `/projects/${encodeURIComponent(project.id)}`
      try {
        await api('PUT', url, { version: project.version, name, description })
      } catch (err) {
        const stored = err instanceof ApiError && err.status === 409 ? (err.body as ConflictResponse | null)?.project : undefined
        if (!stored) throw err
        await api('PUT', url, { version: stored.version, name, description })
      }
      onDone()
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }
  return (
    <Modal title="Rename project" onClose={onClose} controlId="projects.rename-dialog">
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Name</span>
          <input type="text" autoFocus maxLength={CONFIG.limits.nameMax} value={name} data-control-id="projects.rename.name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Description</span>
          <textarea maxLength={CONFIG.limits.descriptionMax} value={description} data-control-id="projects.rename.description" onChange={(e) => setDescription(e.target.value)} />
        </label>
        {error && (
          <p className="error-box" data-control-id="projects.rename.error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" data-control-id="projects.rename.cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !name.trim()} data-control-id="projects.rename.submit">
            Save
          </button>
        </div>
      </form>
    </Modal>
  )
}

function DeleteDialog({ project, onClose, onDone }: { project: ProjectSummary; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirm = async () => {
    setBusy(true)
    setError('')
    try {
      await api('DELETE', `/projects/${encodeURIComponent(project.id)}`)
      onDone()
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }
  return (
    <Modal title="Delete project" onClose={onClose} controlId="projects.delete-dialog">
      <p>
        Delete <strong>{project.name}</strong>? This cannot be undone.
      </p>
      {error && (
        <p className="error-box" data-control-id="projects.delete.error">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" data-control-id="projects.delete.cancel" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="danger" disabled={busy} data-control-id="projects.delete.confirm" onClick={() => void confirm()}>
          Delete
        </button>
      </div>
    </Modal>
  )
}

export function Projects() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [actionError, setActionError] = useState('')

  const reload = useCallback(async () => {
    setError('')
    try {
      setProjects((await api<ProjectListResponse>('GET', '/projects')).projects)
    } catch (e) {
      setError(messageOf(e))
    }
  }, [])
  useEffect(() => {
    void reload()
  }, [reload])

  const closeAndReload = () => {
    setDialog(null)
    void reload()
  }
  const run = async (what: () => Promise<unknown>) => {
    setActionError('')
    try {
      await what()
      await reload()
    } catch (e) {
      setActionError(messageOf(e))
    }
  }

  const hasSample = projects?.some((p) => p.name === SAMPLE_NAME) ?? true

  return (
    <div className="page page-fill projects-page" data-control-id="projects">
      <div className="title-row">
        <h1>Projects</h1>
        <div className="title-actions">
          {!hasSample && (
            <button type="button" data-control-id="projects.add-sample" onClick={() => void run(() => api('POST', '/projects', { name: SAMPLE_NAME, from: 'sample' }))}>
              Add the sample project
            </button>
          )}
          <button type="button" className="primary" data-control-id="projects.create" onClick={() => setDialog({ kind: 'create' })}>
            Create project
          </button>
        </div>
      </div>
      {actionError && (
        <p className="error-box" data-control-id="projects.action-error">
          {actionError}
        </p>
      )}
      {error ? (
        <div className="empty-state" data-control-id="projects.error">
          <p className="error-box">{error}</p>
          <button type="button" data-control-id="projects.retry" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      ) : projects === null ? (
        <p className="muted empty-state" data-control-id="projects.loading">
          Loading projects...
        </p>
      ) : projects.length === 0 ? (
        <p className="muted empty-state" data-control-id="projects.empty">
          There are no projects yet. Create one to get started.
        </p>
      ) : (
        <table className="table project-table" data-control-id="projects.table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Description</th>
              <th>Last changed</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id} data-control-id={`projects.row.${p.id}`} onClick={() => navigate(projectPath(p.id))}>
                <td className="project-cell-name">
                  <a
                    href={projectPath(p.id)}
                    data-control-id={`projects.open.${p.id}`}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      navigate(projectPath(p.id))
                    }}
                  >
                    {p.name}
                  </a>
                </td>
                <td className="muted project-cell-description">{firstLine(p.description)}</td>
                <td className="nowrap">{when(p.updatedAt)}</td>
                {/* Clicks on the buttons must not open the project. */}
                <td className="row-actions nowrap" onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="small" data-control-id={`projects.duplicate.${p.id}`} onClick={() => void run(() => api('POST', `/projects/${encodeURIComponent(p.id)}/duplicate`))}>
                    Duplicate
                  </button>
                  <button type="button" className="small" data-control-id={`projects.rename.${p.id}`} onClick={() => setDialog({ kind: 'rename', project: p })}>
                    Rename
                  </button>
                  <button type="button" className="small danger" data-control-id={`projects.delete.${p.id}`} onClick={() => setDialog({ kind: 'delete', project: p })}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {dialog?.kind === 'create' && <CreateDialog onClose={() => setDialog(null)} onDone={(p) => navigate(projectPath(p.id))} />}
      {dialog?.kind === 'rename' && <RenameDialog project={dialog.project} onClose={() => setDialog(null)} onDone={closeAndReload} />}
      {dialog?.kind === 'delete' && <DeleteDialog project={dialog.project} onClose={() => setDialog(null)} onDone={closeAndReload} />}
    </div>
  )
}
