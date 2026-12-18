import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'

// The site password gate sits in front of everything (worker/gate.ts). If its cookie runs out
// while a page is open, API calls start answering "locked"; reloading shows the gate's own page.
const plainFetch = window.fetch.bind(window)
window.fetch = async (...args) => {
  const res = await plainFetch(...args)
  if (res.status === 401 && res.headers.get('X-Site-Gate') === 'locked') window.location.reload()
  return res
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
