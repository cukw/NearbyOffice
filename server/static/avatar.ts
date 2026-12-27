export const JACKETS = ['#7989ed', '#3cabb1', '#dd7060', '#e9a74b', '#70af72', '#b88adb', '#ed93b3', '#64728a'] as const
export const SKINS = ['#ffdbba', '#edb282', '#cc895e', '#985a3c', '#603827'] as const
export const HAIR = ['short', 'long', 'bald'] as const

export interface Profile {
  jacket: number
  skin: number
  hair: typeof HAIR[number]
}

export const DEFAULT_PROFILE: Readonly<Profile> = { jacket: 0, skin: 1, hair: 'short' }
