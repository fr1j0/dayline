import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './ui/App'
import { preloadScriptFont } from './ui/fonts'
import { Tooltips } from './ui/Tooltips'

preloadScriptFont()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
    <Tooltips />
  </React.StrictMode>,
)
