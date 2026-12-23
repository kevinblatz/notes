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
import { reportUncaught } from './lib/problems'

reportUncaught()
installCursors()
installFieldUndo()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary where="the window">
      <App />
    </ErrorBoundary>
  </StrictMode>
)
