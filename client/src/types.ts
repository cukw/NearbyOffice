import type { Profile } from '../../server/static/avatar'
import type { Role } from '../../server/static/room'
import type { Ticket, TicketServerEvent } from '../../server/static/tickets'

export type { Profile } from '../../server/static/avatar'

export interface Look { yaw: number; pitch: number }

export interface Participant {
  userId: string
  name: string
  profile: Profile
  seat: number
  role: Role
  mic: boolean
  observer: boolean
  look?: Look
}

export interface RoomFile {
  fileId: string
  name: string
  pages: string[]
}

export interface ScreenShare { userId: string; streamId: string }

export type ScreenSignal =
  | { type: 'screen:offer' | 'screen:answer'; streamId: string; from: string; description: RTCSessionDescriptionInit }
  | { type: 'screen:ice'; streamId: string; from: string; candidate: RTCIceCandidateInit }

export type ServerEvent =
  | TicketServerEvent
  | { type: 'joined'; userId: string; token: string; participants: Participant[]; file: RoomFile | null; page: number; screen: ScreenShare | null; tickets: Ticket[]; iceServers?: RTCIceServer[] }
  | { type: 'participants'; participants: Participant[] }
  | { type: 'speak'; userId: string; level: number }
  | { type: 'move'; userId: string; x: number; z: number; rotation: number; look?: Look }
  | { type: 'monitor'; file: RoomFile | null; page: number }
  | { type: 'screen'; screen: ScreenShare | null }
  | { type: 'screen:denied'; message: string }
  | ScreenSignal
  | { type: 'rtc:offer' | 'rtc:answer'; from: string; description: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; from: string; candidate: RTCIceCandidateInit }
  | { type: 'error'; message: string }
  | { type: 'kicked' }
