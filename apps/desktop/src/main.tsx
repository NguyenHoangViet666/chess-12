import '@chess12/web/styles.css'
import { OnlineApp } from '@chess12/web/online'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createDesktopAdapter, parseDesktopDeepLink } from './platform/desktopAdapter.js'

const desktopAdapter = createDesktopAdapter()

function DesktopShell() {
  const [deepPath, setDeepPath] = useState<string | undefined>(undefined)

  useEffect(() => {
    function applyRawDeepLink(raw: unknown) {
      const target = typeof raw === 'string' ? parseDesktopDeepLink(raw) : null
      if (target) setDeepPath(target)
    }

    function onDeepLink(e: Event) {
      applyRawDeepLink((e as CustomEvent<string>).detail)
    }
    window.addEventListener('chess12:deep-link', onDeepLink)

    let unlistenTauri: (() => void) | undefined
    const isTauri = Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
    if (isTauri) {
      void invoke<string | null>('take_startup_deep_link')
        .then(link => {
          if (link) applyRawDeepLink(link)
        })
        .catch(() => undefined)
      void listen<string>('chess12:deep-link', event => {
        applyRawDeepLink(event.payload)
      })
        .then(unsub => {
          unlistenTauri = unsub
        })
        .catch(() => undefined)
    }

    return () => {
      window.removeEventListener('chess12:deep-link', onDeepLink)
      unlistenTauri?.()
    }
  }, [])

  return <OnlineApp adapter={desktopAdapter} initialPath={deepPath} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DesktopShell />
  </StrictMode>,
)
