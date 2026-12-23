import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import type { Presentation } from './upload.js'

const VOICE_SEATS = 6
const EMPTY_ROOM_TTL = 60 * 60_000
const secret = () => randomBytes(32).toString('base64url')
type Message = Record<string, unknown>
type Role = 'admin' | 'presenter' | 'participant'
type Profile = { jacket: number; skin: number; hair: 'short' | 'long' | 'bald' }
interface Participant {
  userId: string
  name: string
  profile: Profile
  seat: number
  role: Role
  mic: boolean
  observer: boolean
  look?: { yaw: number; pitch: number }
}

// Only participant is public. Credentials, connection and rate limits stay server-side.
interface Member {
  participant: Participant
  token: string
  socket: WebSocket
  lastSpeak: number
  lastMove: number
}

function record(value: unknown): value is Message {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function profileOf(value: unknown): Profile | null {
  if (!record(value)) return null
  const { jacket, skin, hair } = value
  if (typeof jacket !== 'number' || !Number.isInteger(jacket) || jacket < 0 || jacket > 7 ||
      typeof skin !== 'number' || !Number.isInteger(skin) || skin < 0 || skin > 4 ||
      (hair !== 'short' && hair !== 'long' && hair !== 'bald')) return null
  return { jacket, skin, hair }
}

function iceServers(userId: string) {
  const { STUN_URL, TURN_URL, TURN_SECRET } = process.env
  const servers = []
  if (STUN_URL) servers.push({ urls: STUN_URL })
  if (TURN_URL && TURN_SECRET) {
    // coturn REST credentials expire independently of the WebSocket session.
    const username = Math.floor(Date.now() / 1000 + 12 * 3600) + ':' + userId
    const credential = createHmac('sha1', TURN_SECRET).update(username).digest('base64')
    servers.push({ urls: TURN_URL, username, credential })
  }
  return servers
}

function send(socket: WebSocket, payload: string) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 1024 * 1024) return socket.terminate()
  socket.send(payload)
}

function error(socket: WebSocket, message: string): undefined {
  send(socket, JSON.stringify({ type: 'error', message }))
}

export class Room {
  readonly roomId = randomUUID()
  readonly adminKey = secret()
  readonly members = new Map<string, Member>()
  file: Presentation | null = null
  pending: Presentation | null = null
  page = 1
  emptySince = Date.now()
  uploading = false

  constructor(readonly discard: (roomId: string, fileId?: string) => void) {}

  private roster() {
    return Array.from(this.members.values(), (member) => member.participant)
      .sort((a, b) => a.seat - b.seat)
  }

  private broadcast(message: Message, except?: Member) {
    const data = JSON.stringify(message)
    for (const member of this.members.values()) {
      if (member !== except) send(member.socket, data)
    }
  }

  private updateRoster() {
    this.broadcast({ type: 'participants', participants: this.roster() })
  }

  mayUpload(token: string) {
    for (const member of this.members.values()) {
      if (member.token === token && member.participant.role !== 'participant') return true
    }
    return false
  }

  stage(file: Presentation) {
    if (this.pending) this.discard(this.roomId, this.pending.fileId)
    this.pending = file
  }

  join(socket: WebSocket, message: Message): Member | undefined {
    const name = typeof message.name === 'string' ? message.name.trim() : ''
    const profile = profileOf(message.profile)
    if (!name || name.length > 40 || /[\x00-\x1f\x7f]/.test(name) || !profile) {
      return error(socket, 'Invalid name or profile.')
    }
    if (this.members.size >= 64) return error(socket, 'Room is full.')
    const admin = message.adminKey === this.adminKey && !this.roster().some(p => p.role === 'admin')
    const userId = randomUUID()
    const participant: Participant = {
      userId, name, profile, seat: this.members.size, role: admin ? 'admin' : 'participant',
      mic: false, observer: false,
    }
    const member = { socket, participant, token: secret(), lastSpeak: 0, lastMove: 0 }
    this.members.set(userId, member)
    send(socket, JSON.stringify({
      type: 'joined', userId, token: member.token, participants: this.roster(),
      file: this.file, page: this.page, iceServers: iceServers(userId),
    }))
    this.updateRoster()
    return member
  }

  leave(member: Member) {
    if (!this.members.delete(member.participant.userId)) return
    // Fill the one vacancy with the last seat, leaving all other seats stable.
    for (const { participant } of this.members.values()) {
      if (participant.seat === this.members.size) participant.seat = member.participant.seat
    }
    if (!this.members.size) this.emptySince = Date.now()
    this.updateRoster()
  }

  handle(member: Member, message: Message) {
    const { socket, participant: self } = member
    const { type, userId, level, x, z, rotation, mic, observer, role } = message
    if (!this.members.has(self.userId)) return
    if (message.roomId !== undefined && message.roomId !== this.roomId) return error(socket, 'Room mismatch.')
    const now = Date.now()
    switch (type) {
      case 'leave':
        this.leave(member)
        return socket.close(1000)
      case 'profile': {
        const profile = profileOf(message.profile)
        if (!profile) return error(socket, 'Invalid profile.')
        self.profile = profile
        return this.updateRoster()
      }
      case 'mic':
        if (typeof mic !== 'boolean' || typeof observer !== 'boolean') return error(socket, 'Invalid mic state.')
        if (mic && (observer || self.seat >= VOICE_SEATS)) return error(socket, 'Voice unavailable.')
        if (mic === self.mic && self.observer === observer) return
        self.mic = mic
        self.observer = observer
        return this.updateRoster()
      case 'speak':
        if (!self.mic || typeof level !== 'number' || !(level >= 0 && level <= 1)) return
        if (now - member.lastSpeak < 95) return
        member.lastSpeak = now
        return this.broadcast({ type, userId: self.userId, level }, member)
      case 'move': {
        if (![x, z, rotation].every(Number.isFinite)) return error(socket, 'Invalid position.')
        let pose = self.look
        if (message.look !== undefined) {
          const look = message.look
          if (!record(look) || typeof look.yaw !== 'number' || !(Math.abs(look.yaw) <= 1.5) ||
              typeof look.pitch !== 'number' || !(Math.abs(look.pitch) <= .85)) {
            return error(socket, 'Invalid head orientation.')
          }
          pose = { yaw: look.yaw, pitch: look.pitch }
        }
        if (now - member.lastMove < 65) return
        member.lastMove = now
        // Keep the last pose for late arrivals. Seat assignment is independent.
        self.look = pose
        return this.broadcast({ type, userId: self.userId, x, z, rotation, look: self.look }, member)
      }
      case 'rtc:offer':
      case 'rtc:answer':
      case 'rtc:ice': {
        const peer = typeof message.to === 'string' && this.members.get(message.to)
        if (!peer || peer === member || self.seat >= VOICE_SEATS || peer.participant.seat >= VOICE_SEATS) {
          return error(socket, 'Invalid voice peer.')
        }
        const { candidate, description } = message
        if (type === 'rtc:ice') {
          if (!record(candidate) || typeof candidate.candidate !== 'string') return error(socket, 'Invalid ICE.')
          return send(peer.socket, JSON.stringify({ type, from: self.userId, candidate }))
        }
        if (!record(description) || description.type !== type.slice(4) || typeof description.sdp !== 'string') {
          return error(socket, 'Invalid session description.')
        }
        return send(peer.socket, JSON.stringify({ type, from: self.userId, description }))
      }
      case 'role:assign':
      case 'kick': {
        if (self.role !== 'admin') return error(socket, 'Admin access required.')
        const target = typeof userId === 'string' && this.members.get(userId)
        if (!target || target === member) return error(socket, 'Invalid participant.')
        if (type === 'kick') {
          send(target.socket, JSON.stringify({ type: 'kicked' }))
          this.leave(target)
          return target.socket.close(4003, 'Removed by admin')
        }
        if (role !== 'presenter' && role !== 'participant') return error(socket, 'Invalid role.')
        target.participant.role = role
        return this.updateRoster()
      }
      case 'slide:change':
      case 'file:set': {
        if (self.role === 'participant') return error(socket, 'Presenter access required.')
        if (type === 'slide:change') {
          const page = message.page
          if (!this.file || typeof page !== 'number' || !Number.isInteger(page) ||
              page < 1 || page > this.file.pages.length) return error(socket, 'Invalid slide.')
          this.page = page
        } else {
          const id = message.fileId
          if (id !== null && (!this.pending || id !== this.pending.fileId)) return error(socket, 'Unknown file.')
          if (this.file) this.discard(this.roomId, this.file.fileId)
          this.file = id === null ? null : this.pending
          if (id !== null) this.pending = null
          this.page = 1
        }
        return this.broadcast({ type: 'monitor', file: this.file, page: this.page })
      }
      default:
        return error(socket, 'Unknown event.')
    }
  }
}

export function attachSockets(server: Server, rooms: Map<string, Room>) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false })
  const awaitingPong = new Set<WebSocket>()
  server.on('upgrade', (request, socket, head) => {
    const { origin, host } = request.headers
    if (request.url !== '/ws' || (origin && origin !== 'http://' + host && origin !== 'https://' + host)) {
      socket.destroy()
      return
    }
    sockets.handleUpgrade(request, socket, head, ws => sockets.emit('connection', ws, request))
  })

  sockets.on('connection', socket => {
    let room: Room | undefined
    let member: Member | undefined
    let windowStart = Date.now()
    let events = 0
    const timeout = setTimeout(() => socket.close(1008, 'Join timed out'), 15_000)
    socket.on('error', () => socket.terminate())
    socket.on('pong', () => awaitingPong.delete(socket))
    socket.on('close', () => {
      clearTimeout(timeout)
      awaitingPong.delete(socket)
      if (member) room?.leave(member)
    })
    socket.on('message', (data, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return
      if (binary) return socket.close(1003, 'Text required')
      if (Date.now() - windowStart >= 1000) {
        windowStart = Date.now()
        events = 0
      }
      if (++events > 150) return socket.close(1008, 'Too many messages')
      let message: unknown
      try { message = JSON.parse(data.toString()) }
      catch { return error(socket, 'Invalid JSON.') }
      if (!record(message)) return error(socket, 'Invalid event.')
      if (room && member) return room.handle(member, message)
      if (message.type !== 'join' || typeof message.roomId !== 'string') return error(socket, 'Join first.')
      room = rooms.get(message.roomId)
      if (!room) return error(socket, 'Room not found.')
      member = room.join(socket, message)
      if (member) clearTimeout(timeout)
    })
  })

  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (awaitingPong.has(socket)) socket.terminate()
      else {
        awaitingPong.add(socket)
        socket.ping()
      }
    }
    for (const [id, room] of rooms) {
      if (!room.members.size && !room.uploading && Date.now() - room.emptySince > EMPTY_ROOM_TTL) {
        rooms.delete(id)
        room.discard(id)
      }
    }
  }, 25_000).unref()
  server.on('close', () => {
    clearInterval(heartbeat)
    sockets.close()
  })
}
