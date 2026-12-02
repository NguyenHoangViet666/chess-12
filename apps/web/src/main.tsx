import { StrictMode, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { OnlineApp } from './app/OnlineApp.js'
import { createWebAdapter } from './platform/webAdapter.js'
import './styles/app.css'

const LazyBotPractice = lazy(async () => {
  await import('../../../src/styles.css')
  const mod = await import('../../../src/App.js')
  return { default: mod.App }
})
const webAdapter = createWebAdapter()

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <OnlineApp adapter={webAdapter} botPracticeComponent={LazyBotPractice} />
  </StrictMode>,
)
