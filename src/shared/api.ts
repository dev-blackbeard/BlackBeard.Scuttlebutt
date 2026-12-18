// The API's contract, shared by the Worker and the app. Every path is under /api and behind the
// site password.
//
//   GET    /api/health                      -> HealthResponse
//   GET    /api/projects                    -> ProjectListResponse
//   POST   /api/projects        CreateBody  -> ProjectResponse (201)
//   GET    /api/projects/:id                -> ProjectResponse
//   PUT    /api/projects/:id    SaveBody    -> ProjectResponse, or 409 ConflictResponse
//   POST   /api/projects/:id/duplicate      -> ProjectResponse (201)
//   DELETE /api/projects/:id                -> 204
//
// Errors are ErrorResponse with a status that fits: 400 bad input, 404 not found, 409 conflict.
import type { Project, ProjectDoc, ProjectSummary } from './model'

export interface HealthResponse {
  ok: true
  app: string
}
export interface ProjectListResponse {
  projects: ProjectSummary[]
}
export interface ProjectResponse {
  project: Project
}
export interface CreateBody {
  name: string
  description?: string
  /** What the new project starts with. Default: blank. */
  from?: 'blank' | 'sample'
  /** With `from: 'sample'`, which sample, by its key in src/shared/sample.ts. Default: the first. */
  sample?: string
}
export interface SaveBody {
  /** The version this save was based on. A stale version is refused with 409. */
  version: number
  name?: string
  description?: string
  doc?: ProjectDoc
}
export interface ErrorResponse {
  error: 'bad_request' | 'not_found' | 'conflict' | 'site_locked' | 'too_many_attempts' | 'server_error'
  message: string
}
/** A save was based on an old version. `project` is what is stored now. */
export interface ConflictResponse extends ErrorResponse {
  error: 'conflict'
  project: Project
}
