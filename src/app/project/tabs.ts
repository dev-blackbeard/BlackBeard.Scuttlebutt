// What the project screen hands to its two tabs. The project screen owns the document: loading,
// saving, undo and redo. The tabs only show it and ask for changes.
import type { ProjectDoc } from '../../shared/model'

export interface SetupTabProps {
  doc: ProjectDoc
  /** Ask for a change. Call it once per finished action (a drop, a join, a typed setting), not on
   *  every pointer move: each call is one Undo step and starts a save. */
  onChange: (next: ProjectDoc) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
}

export interface TestTabProps {
  /** The drawing as saved. The Test tab never changes it. */
  doc: ProjectDoc
}
