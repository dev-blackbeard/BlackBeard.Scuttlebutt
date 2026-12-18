// The project tabs: a narrow panel down the left edge of a project screen, one row per tab with
// an icon and the tab's name. A button at the top collapses the panel to its icons and expands
// it again. The icons do not move when it collapses; only the names are hidden.
import type { ReactNode } from 'react'
import { usePersistedFlag } from './layout/usePersisted'
import type { ProjectTab } from './core'

export interface ProjectNavTab {
  id: ProjectTab
  label: string
  /** A flag or a count carried by the tab. At the end of the row; on the icon's corner when collapsed. */
  mark?: ReactNode
}

// Simple line drawings in the text colour, one size and one line weight.
const ICONS: Record<ProjectTab, ReactNode> = {
  // A pipe with a tee and a valve wheel: building the plumbing.
  setup: (
    <>
      <path d="M3 15.500h18" />
      <path d="M12 15.500V9" />
      <path d="M8.500 9h7" />
      <path d="M6 12.500v6M18 12.500v6" />
    </>
  ),
  // A play triangle inside a drop: running water.
  test: (
    <>
      <path d="M12 3s6.500 6.800 6.500 11.200a6.500 6.500 0 0 1-13 0C5.500 9.800 12 3 12 3z" />
      <path d="M10.500 11.500l4 2.700-4 2.700z" />
    </>
  ),
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="project-nav-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

// Remembered on the device. Until the person chooses, the names show on large windows only.
export function ProjectNav({ tabs, active, onSelect, defaultCollapsed }: { tabs: ProjectNavTab[]; active: ProjectTab; onSelect: (id: ProjectTab) => void; defaultCollapsed: boolean }) {
  const [collapsed, setCollapsed] = usePersistedFlag('nav-collapsed', defaultCollapsed)
  const toggle = () => setCollapsed(!collapsed)
  const toggleName = collapsed ? 'Show tab names' : 'Hide tab names'
  return (
    <nav className={'project-nav' + (collapsed ? ' collapsed' : '')} aria-label="Project tabs" data-control-id="project.nav" data-collapsed={collapsed}>
      {/* The toggle only shows or hides the names. It changes neither the selected tab nor the content. */}
      <button type="button" className="project-nav-row project-nav-toggle" aria-expanded={!collapsed} aria-label={toggleName} data-tip={toggleName} data-control-id="project.nav.toggle" onClick={toggle}>
        <Icon>
          <rect x="3" y="4.500" width="18" height="15" rx="2" />
          <path d="M9.500 4.500v15" />
          <path d="M5 4.500h4.500v15H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z" fill="currentColor" />
        </Icon>
      </button>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className={'project-nav-row' + (t.id === active ? ' active' : '')}
          aria-current={t.id === active ? 'page' : undefined}
          aria-label={t.label}
          // Collapsed, the name is shown as a tooltip on hover and on keyboard focus.
          data-tip={t.label}
          data-control-id={`project.tab.${t.id}`}
          onClick={() => onSelect(t.id)}
        >
          <Icon>{ICONS[t.id]}</Icon>
          <span className="project-nav-name">{t.label}</span>
          {t.mark && <span className="project-nav-mark">{t.mark}</span>}
        </button>
      ))}
    </nav>
  )
}
