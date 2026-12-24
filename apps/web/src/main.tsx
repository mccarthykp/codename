import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './favicon'
import { App } from './shell/App'
import { hostModels } from './modules/agent/workspace'
import { repository } from './core'
import './styles.css'

if (hostModels) repository.setModelSession(null)
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
