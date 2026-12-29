import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { defineCustomElements as jeepSqlite } from 'jeep-sqlite/loader'
import './style.css'
import App from './App'

jeepSqlite(window);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)