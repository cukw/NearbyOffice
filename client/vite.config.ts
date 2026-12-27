import { defineConfig } from 'vite'
import { ROUTES, SERVER_DEFAULTS } from '../server/static/room.ts'

const api = 'http://' + SERVER_DEFAULTS.host + ':' + (process.env.PORT ?? SERVER_DEFAULTS.port)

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
    host: SERVER_DEFAULTS.host,
    port: SERVER_DEFAULTS.devPort,
    strictPort: true,
    proxy: {
      '/api/': api,
      [ROUTES.uploads + '/']: api,
      [ROUTES.socket]: { target: api, ws: true },
    },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/uploads/**'] },
  },
}))
