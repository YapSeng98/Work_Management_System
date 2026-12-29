import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Lumen (design approved by the owner, 2026-12-24): the shared components and shell in a low
// cascade layer, the shared tokens and local fonts (no font host), then the Daily Brief's own look.
import './styles/lumen-layer.css'
import './styles/lumen/tokens.css'
import './styles/brief.css'
import App from './App.tsx'
import { applyTheme } from './lib/theme'
import { startLumenLight } from './lib/lumenLight'

applyTheme() // the head script already painted it; this keeps the browser's bar colour in step
startLumenLight() // the light that follows the pointer on panels

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
