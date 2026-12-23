export const JACKETS = ['#7989ed', '#3cabb1', '#dd7060', '#e9a74b', '#70af72', '#b88adb', '#ed93b3', '#64728a'] as const
export const SKINS = ['#ffdbba', '#edb282', '#cc895e', '#985a3c', '#603827'] as const
export const HAIR = ['short', 'long', 'bald'] as const

export interface Profile {
  jacket: number
  skin: number
  hair: typeof HAIR[number]
}

export interface Look { yaw: number; pitch: number }

export interface Participant {
  userId: string
  name: string
  profile: Profile
  seat: number
  role: 'admin' | 'presenter' | 'participant'
  mic: boolean
  observer: boolean
  look?: Look
}

export interface RoomFile {
  fileId: string
  name: string
  pages: string[]
}

export type ServerEvent =
  | { type: 'joined'; userId: string; token: string; participants: Participant[]; file: RoomFile | null; page: number; iceServers?: RTCIceServer[] }
  | { type: 'participants'; participants: Participant[] }
  | { type: 'speak'; userId: string; level: number }
  | { type: 'move'; userId: string; x: number; z: number; rotation: number; look?: Look }
  | { type: 'monitor'; file: RoomFile | null; page: number }
  | { type: 'rtc:offer' | 'rtc:answer'; from: string; description: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; from: string; candidate: RTCIceCandidateInit }
  | { type: 'error'; message: string }
  | { type: 'kicked' }
