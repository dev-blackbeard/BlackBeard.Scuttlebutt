// The app: one slim top bar, and the screen the address asks for.
import { useEffect, useState, type CSSProperties } from 'react'
import { BRAND } from '../shared/brand'
import { CONFIG } from '../shared/config'
import { BrandMark } from './brand/BrandMark'
import { Splash } from './brand/Splash'
import { navigate, parseRoute, projectPath, usePath } from './core'
import { HeaderSlot } from './layout/headerSlot'
import { OverflowMenu } from './layout/OverflowMenu'
import { useLayout } from './layout/useLayout'
import { Projects } from './pages/Projects'
import { ProjectScreen } from './project/ProjectScreen'
// Barlow and Barlow Condensed (SIL Open Font License), bundled so no font is loaded from another site.
import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import './app.css'

const L = CONFIG.layout
const sizes = {
  '--bar-h': `${L.barHeightPx}px`,
  '--target-min': `${L.targetMinPx}px`,
  '--target-touch': `${L.targetTouchPx}px`,
  '--side-panel-w': `${L.sidePanelWidthPx}px`,
  '--side-rail-w': `${L.sidePanelRailPx}px`,
  '--parts-panel-w': `${L.partsPanelWidthPx}px`,
  '--transport-h': `${L.transportHeightPx}px`,
  '--sheet-peek': `${L.sheetPeekPx}px`,
  '--sheet-open': `${L.sheetOpenDvh}dvh`,
  '--side-sheet-w': `${L.sideSheetWidthPx}px`,
} as CSSProperties

function LogoutForm() {
  return (
    // Signing out is the gate's business: it clears the cookie and shows the password page.
    <form method="post" action="/gate/logout">
      <button type="submit" data-control-id="header.logout">
        Log out
      </button>
    </form>
  )
}

export function App() {
  const path = usePath()
  const route = parseRoute(path)
  const layout = useLayout()
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (route.name === 'unknown') navigate('/', { replace: true })
  }, [route.name])
  // A project opened on a phone opens on Test: the drawing there is the point.
  const bareProject = route.name === 'project' && path.split('/').filter(Boolean).length === 2
  useEffect(() => {
    if (layout.compact && bareProject && route.name === 'project') navigate(projectPath(route.projectId, 'test'), { replace: true })
  }, [layout.compact, bareProject, route])

  const inProject = route.name === 'project'
  const brand = (
    <>
      <BrandMark className="app-brand" label={BRAND.name} />
      <button type="button" className="app-name" data-control-id="header.home" onClick={() => navigate('/')}>
        {CONFIG.appName}
      </button>
    </>
  )

  return (
    <div className={'app' + (layout.compact ? ' is-compact' : '')} style={sizes} data-layout={layout.compact ? 'compact' : 'wide'}>
      <Splash />
      <header className="app-header">
        {layout.compact && inProject ? <BrandMark className="app-brand" label={BRAND.name} /> : brand}
        <div className="header-slot" ref={setSlot} data-control-id="header.slot" />
        {layout.compact ? (
          <OverflowMenu>
            {(close) => (
              <>
                {inProject && (
                  <>
                    <button type="button" role="menuitem" data-control-id="header.menu.test" aria-current={route.tab === 'test' ? 'page' : undefined} onClick={() => (close(), navigate(projectPath(route.projectId, 'test')))}>
                      Test
                    </button>
                    <button type="button" role="menuitem" data-control-id="header.menu.setup" aria-current={route.tab === 'setup' ? 'page' : undefined} onClick={() => (close(), navigate(projectPath(route.projectId, 'setup')))}>
                      Setup (view only)
                    </button>
                    <button type="button" role="menuitem" data-control-id="header.menu.projects" onClick={() => (close(), navigate('/'))}>
                      Projects
                    </button>
                  </>
                )}
                <LogoutForm />
              </>
            )}
          </OverflowMenu>
        ) : (
          <LogoutForm />
        )}
      </header>
      <main className="app-main">
        <HeaderSlot.Provider value={slot}>
          {route.name === 'project' ? <ProjectScreen key={route.projectId} projectId={route.projectId} tab={route.tab} /> : route.name === 'projects' ? <Projects /> : null}
        </HeaderSlot.Provider>
      </main>
    </div>
  )
}
