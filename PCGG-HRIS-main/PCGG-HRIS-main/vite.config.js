import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Vitest runs the frontend only; server/ has its own Jest suite (cd server && npm test).
  test: {
    include: ['src/**/*.test.{js,jsx}'],
  },
  server: {
    host: '0.0.0.0', // Allow access from network
    port: 3000,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      }
    }
  }
})
