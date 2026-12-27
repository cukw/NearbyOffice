import { SYNC } from '../../../server/static/room'
import { layout } from '../scene/layout'
import type { Look } from '../types'

// Chairs are deterministic on every client. Publish changed destinations only,
// coalescing rapid joins/leaves rather than sending the local animation frames.
export function sharePosition(send: (event: object) => void, lifetime: AbortSignal) {
  let timer = 0
  let last = ''
  let pending: Look
  let count = 0, seat = 0
  lifetime.addEventListener('abort', () => clearTimeout(timer))
  return (people: number, index: number, look: Look) => {
    count = people
    seat = index
    pending = look
    if (timer) return
    timer = window.setTimeout(() => {
      timer = 0
      const { x, z, side } = layout(count, seat)
      const yaw = Math.round(pending.yaw * 100) / 100
      const pitch = Math.round(pending.pitch * 100) / 100
      const key = [x, z, yaw, pitch].join(',')
      if (key !== last) send({ type: 'move', x, z, rotation: side > 0 ? 0 : Math.PI, look: { yaw, pitch } })
      last = key
    }, SYNC.moveMs)
  }
}
