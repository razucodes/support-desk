import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5181,
    // In development the API runs separately (npm run dev:api); production serves both from one server.
    proxy: { '/api': 'http://localhost:3000' },
  },
})
