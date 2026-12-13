import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'
import { ToastHost } from './components/ui'

// On phones, stacked tables label each cell with its column heading
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
    let i = 0, p = c
    while ((p = p.previousElementSibling)) i += p.colSpan
    c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''
  }
}).observe(document.body, { childList: true, subtree: true })

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ToastHost>
      <App />
    </ToastHost>
  </StrictMode>,
)
