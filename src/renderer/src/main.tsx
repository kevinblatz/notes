import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css'
import '@fontsource-variable/literata/wght.css'
import '@fontsource-variable/literata/wght-italic.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import './styles/app.css'
import './styles/feel.css'
import './styles/drawing.css'
import './styles/opacity.css'
import './styles/hotkeys.css'
import './styles/spelling.css'
import './styles/trades.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installCursors } from './lib/cursors'
import { installFieldUndo } from './lib/fieldUndo'
import { installHand } from './lib/hand'
import { reportUncaught } from './lib/problems'
import { getState } from './state/store'

reportUncaught()
installCursors()
installFieldUndo()
installHand(() => {
  const { tab, view, preview } = getState()
  return `${tab} ${view.mode === 'note' ? view.noteId : ''} ${preview ? 'picture' : ''}`
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary where="the window">
      <App />
    </ErrorBoundary>
  </StrictMode>
)
