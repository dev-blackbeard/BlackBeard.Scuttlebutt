// The app's own state: the current route. Screens call `navigate`; so does anything that wants
// to drive the app the way a person would.
import { useSyncExternalStore } from 'react'

export type ProjectTab = 'setup' | 'test'
export const PROJECT_TABS: readonly ProjectTab[] = ['setup', 'test']

export type Route = { name: 'projects' } | { name: 'project'; projectId: string; tab: ProjectTab } | { name: 'unknown' }

export function parseRoute(path: string): Route {
  const parts = path.split('/').filter(Boolean)
  if (parts.length === 0) return { name: 'projects' }
  if (parts[0] === 'project' && parts[1] && (parts.length === 2 || (parts.length === 3 && (PROJECT_TABS as readonly string[]).includes(parts[2])))) {
    return { name: 'project', projectId: decodeURIComponent(parts[1]), tab: (parts[2] as ProjectTab | undefined) ?? 'setup' }
  }
  return { name: 'unknown' }
}

export const projectPath = (projectId: string, tab: ProjectTab = 'setup') => `/project/${encodeURIComponent(projectId)}/${tab}`

let path = window.location.pathname
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

window.addEventListener('popstate', () => {
  path = window.location.pathname
  emit()
})

export function navigate(to: string, options: { replace?: boolean } = {}) {
  if (to === path) return
  if (options.replace) window.history.replaceState(null, '', to)
  else window.history.pushState(null, '', to)
  path = to
  emit()
}

export function usePath(): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => path,
  )
}
