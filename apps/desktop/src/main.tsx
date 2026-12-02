import '@chess12/web/styles.css'
import { OnlineApp } from '@chess12/web/online'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createDesktopAdapter, parseDesktopDeepLink } from './platform/desktopAdapter.js'

const desktopAdapter = createDesktopAdapter()

function DesktopShell() {
  const [deepPath, setDeepPath] = useState<string | undefined>(undefined)

  useEffect(() => {
    function onDeepLink(e: Event) {
      const detail = (e as CustomEvent<string>).detail
      const target = typeof detail === 'string' ? parseDesktopDeepLink(detail) : null
      if (target) setDeepPath(target)
    }
    window.addEventListener('chess12:deep-link', onDeepLink)
    return () => window.removeEventListener('chess12:deep-link', onDeepLink)
  }, [])

  return <OnlineApp adapter={desktopAdapter} initialPath={deepPath} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DesktopShell />
  </StrictMode>,
)
