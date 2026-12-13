import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' keeps asset paths relative, so the build runs from any sub-path or static host
export default defineConfig({
  plugins: [react()],
  base: './',
  // in dev, forward /api to the Node server (npm run dev in /server)
  server: { proxy: { '/api': 'http://localhost:4000' } },
})
