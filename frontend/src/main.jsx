import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/index.css'

// Cypress drives motion-sensitive UI (slide-over drawers, popovers).
// Flag the document so global CSS can zero animations/transitions and keep
// cy.should('be.visible') deterministic. No markup or routes are changed.
if (typeof window !== 'undefined' && window.Cypress) {
  document.documentElement.classList.add('cypress-testing')
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
