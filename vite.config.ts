import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist/web' },
  server: {
    proxy: Object.fromEntries(['/api', '/healthz'].map(path => [path, 'http://127.0.0.1:8000'])),
  },
})
