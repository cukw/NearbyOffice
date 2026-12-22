import { defineConfig } from 'vite'

const api = 'http://127.0.0.1:' + (process.env.PORT ?? '3000')

export default defineConfig(async ({ mode }) => ({
  plugins: mode === 'analyze' ? [
    (await import('rollup-plugin-visualizer')).visualizer({
      filename: 'bundle-report.html', gzipSize: true, brotliSize: true,
    }),
  ] : [],
  build: {
    target: 'es2022',
    modulePreload: { polyfill: false },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api/': api,
      '/uploads/': api,
      '/ws': { target: api, ws: true },
    },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/uploads/**'] },
  },
}))
