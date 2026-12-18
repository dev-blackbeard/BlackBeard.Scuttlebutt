// The app: the header, and the screen the address asks for.
import { useEffect } from 'react'
import { BRAND } from '../shared/brand'
import { CONFIG } from '../shared/config'
import { BrandMark } from './brand/BrandMark'
import { Splash } from './brand/Splash'
import { navigate, parseRoute, usePath } from './core'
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

export function App() {
  const route = parseRoute(usePath())
  useEffect(() => {
    if (route.name === 'unknown') navigate('/', { replace: true })
  }, [route.name])

  return (
    <div className="app">
      <Splash />
      <header className="app-header">
        <BrandMark className="app-brand" label={BRAND.name} />
        <button type="button" className="app-name" data-control-id="header.home" onClick={() => navigate('/')}>
          {CONFIG.appName}
        </button>
        <span className="spacer" />
        {/* Signing out is the gate's business: it clears the cookie and shows the password page. */}
        <form method="post" action="/gate/logout">
          <button type="submit" data-control-id="header.logout">
            Log out
          </button>
        </form>
      </header>
      <main className="app-main">
        {route.name === 'project' ? <ProjectScreen key={route.projectId} projectId={route.projectId} tab={route.tab} /> : route.name === 'projects' ? <Projects /> : null}
      </main>
    </div>
  )
}
