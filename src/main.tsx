import './utils/zodConfig'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/reset.css'
import './styles/glass.css'
import './styles/focus.css'
import './index.css'
import App from './App.tsx'
import { installInputModality } from './utils/inputModality'
import { reloadWhenUpdated } from './utils/serviceWorkerUpdate'

reloadWhenUpdated()
installInputModality()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
