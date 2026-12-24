import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // In development the browser talks to Vite (5173); /api is forwarded to the FastAPI backend (8000),
  // so there are no CORS problems and the API key never reaches the browser.
  const backend = env.VITE_BACKEND_URL || 'http://127.0.0.1:8000'
  return {
    base: env.VITE_BASE_PATH || '/',
    plugins: [react(), tailwindcss()],
    server: { port: 5173, proxy: { '/api': { target: backend, changeOrigin: true } } },
    preview: { port: 4173, proxy: { '/api': { target: backend, changeOrigin: true } } },
    test: { environment: 'node', include: ['src/**/*.test.{js,jsx}'], setupFiles: ['src/test/setup.js'] },
  }
})
