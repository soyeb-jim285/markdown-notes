import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  build: { outDir: 'dist/web' },
  server: { host: '127.0.0.1', port: 3101, proxy: { '/api': 'http://127.0.0.1:3000' } },
})
