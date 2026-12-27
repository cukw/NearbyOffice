import { existsSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { createApp } from './app.js'
import { SERVER_DEFAULTS } from './static/room.js'

const env = resolve(import.meta.dirname, basename(import.meta.dirname) === 'dist' ? '../..' : '..', '.env.local')
if (existsSync(env)) process.loadEnvFile(env)

const port = Number(process.env.PORT ?? SERVER_DEFAULTS.port)
const host = process.env.HOST ?? SERVER_DEFAULTS.host
createApp().listen(port, host, () => {
  console.log('Co-op room listening on http://' + host + ':' + port)
})
