'use client'

import { useEffect } from 'react'

export default function ChunkErrorHandler() {
  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      const msg = event.message || ''
      if (
        msg.includes('Loading chunk') ||
        msg.includes('ChunkLoadError') ||
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed')
      ) {
        const lastReload = sessionStorage.getItem('chunk_error_reload')
        const now = Date.now()
        // If not reloaded within the last 15 seconds, reload cleanly
        if (!lastReload || now - parseInt(lastReload, 10) > 15000) {
          sessionStorage.setItem('chunk_error_reload', now.toString())
          window.location.reload()
        }
      }
    }

    window.addEventListener('error', handleError)
    return () => window.removeEventListener('error', handleError)
  }, [])

  return null
}
