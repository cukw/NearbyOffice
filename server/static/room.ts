export const ROOM_LIMITS = {
  rooms: 1000,
  seats: 64,
  voiceSeats: 6,
  displayName: 40,
  emptyTtlMs: 60 * 60_000,
} as const

export const SYNC = {
  moveMs: 85,
  minMoveMs: 65,
  speakMs: 150,
  minSpeakMs: 95,
  speakingTimeoutMs: 650,
  maxYaw: 1.5,
  maxPitch: .85,
} as const

export const SERVER_DEFAULTS = { host: '127.0.0.1', port: 3000, devPort: 5173 } as const
export const ROUTES = {
  rooms: '/api/rooms',
  room: '/room',
  socket: '/ws',
  health: '/api/health',
  uploads: '/uploads',
  uploadSuffix: '/upload',
} as const

const roomIdPattern = '([a-f0-9-]+)'
export const ROOM_LINK = new RegExp('^/(?:room|r)/' + roomIdPattern + '/?$')
export const ROOM_API = new RegExp('^' + ROUTES.rooms + '/' + roomIdPattern + '(' + ROUTES.uploadSuffix + ')?$')

export const ROLES = { admin: 'admin', presenter: 'presenter', participant: 'participant' } as const
export type Role = typeof ROLES[keyof typeof ROLES]
