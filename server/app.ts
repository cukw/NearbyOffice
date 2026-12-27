import { createReadStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { basename, extname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { attachSockets, Room } from './rooms.js'
import { upload, UploadError } from './upload.js'
import { ROOM_API, ROOM_LIMITS, ROOM_LINK, ROUTES } from './static/room.js'
import { UPLOAD } from './static/presentation.js'

// Resolve both source (server/) and compiled (server/dist/) entry points.
const root = resolve(import.meta.dirname, basename(import.meta.dirname) === 'dist' ? '../..' : '..')
const contentTypes: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon',
}

function json(response: ServerResponse, status: number, data: object) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(data))
}

async function serve(request: IncomingMessage, response: ServerResponse, file: string, media = false) {
  const type = contentTypes[extname(file)]
  if (!type) return json(response, 404, { error: 'Not found.' })
  const accept = (request.headers['accept-encoding'] ?? '').split(',').map(value => value.trim())
  const candidates = media ? [] : ['br', 'gzip'].filter(encoding => accept.includes(encoding))
  for (const encoding of [...candidates, '']) {
    const path = file + (encoding === 'gzip' ? '.gz' : encoding ? '.br' : '')
    const info = await stat(path).catch(() => null)
    if (!info?.isFile()) continue
    if (!media) response.setHeader('Vary', 'Accept-Encoding')
    if (encoding) response.setHeader('Content-Encoding', encoding)
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': info.size,
      'Cache-Control': media ? 'private, no-store' : file.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
    })
    if (request.method === 'HEAD') return response.end()
    await pipeline(createReadStream(path), response)
    return
  }
  json(response, 404, { error: 'Not found.' })
}

export function createApp({
  uploadRoot = join(root, 'uploads'),
  clientRoot = join(root, 'client', 'dist'),
} = {}) {
  const rooms = new Map<string, Room>()
  let activeUploads = 0
  function discard(roomId: string, fileId = '') {
    void rm(join(uploadRoot, roomId, fileId), { recursive: true, force: true })
      .catch(() => console.warn('Could not remove expired slides.'))
  }

  async function route(request: IncomingMessage, response: ServerResponse) {
    const path = request.url?.split('?', 1)[0] ?? ''
    const get = request.method === 'GET' || request.method === 'HEAD'
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (get && path === ROUTES.health) return json(response, 200, { ok: true })
    if (request.method === 'POST' && request.headers['sec-fetch-site'] === 'cross-site') {
      return json(response, 403, { error: 'Cross-site requests are not allowed.' })
    }
    if (request.method === 'POST' && path === ROUTES.rooms) {
      if (rooms.size >= ROOM_LIMITS.rooms) return json(response, 503, { error: 'Room capacity reached.' })
      const room = new Room(discard)
      rooms.set(room.roomId, room)
      return json(response, 201, { roomId: room.roomId, adminKey: room.adminKey })
    }

    const api = ROOM_API.exec(path)
    if (api) {
      const room = rooms.get(api[1]!)
      if (!room) return json(response, 404, { error: 'Room not found.' })
      if (get && !api[2]) return json(response, 200, { roomId: room.roomId, count: room.members.size })
      if (request.method === 'POST' && api[2]) {
        const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1]
        if (!token || !room.mayUpload(token)) return json(response, 403, { error: 'Presenter access required.' })
        if (room.uploading || activeUploads >= UPLOAD.concurrency) return json(response, 429, { error: 'An upload is in progress. Try again shortly.' })
        room.uploading = true
        activeUploads++
        try {
          const file = await upload(request, uploadRoot, room.roomId)
          // The presenter may have been revoked or disconnected during conversion.
          if (!room.mayUpload(token)) {
            discard(room.roomId, file.fileId)
            return json(response, 403, { error: 'Presenter access expired.' })
          }
          room.stage(file)
          return json(response, 201, file)
        } finally {
          room.uploading = false
          activeUploads--
        }
      }
    }

    if (get) {
      const media = /^\/uploads\/([a-f0-9-]+)\/[a-f0-9-]+\/page-\d+\.(?:png|jpg)$/.exec(path)
      if (media) {
        const room = rooms.get(media[1]!)
        if (room?.file?.pages.includes(path) || room?.pending?.pages.includes(path)) {
          return serve(request, response, join(uploadRoot, path.slice('/uploads/'.length)), true)
        }
      }
      if ((path === '/' || path === '/index.html' || ROOM_LINK.test(path))) {
        return serve(request, response, join(clientRoot, 'index.html'))
      }
      if (/^\/assets\/[\w-]+\.[\w]+$/.test(path)) {
        return serve(request, response, join(clientRoot, path))
      }
    }
    json(response, 404, { error: 'Not found.' })
  }

  const server = createServer((request, response) => {
    void route(request, response).catch(cause => {
      if (response.headersSent || response.destroyed) return response.destroy()
      if (cause instanceof UploadError) return json(response, cause.status, { error: cause.message })
      console.error('Request failed:', (cause as NodeJS.ErrnoException).code ?? 'unknown error')
      json(response, 500, { error: 'Request failed.' })
    })
  })
  attachSockets(server, rooms)
  return server
}
