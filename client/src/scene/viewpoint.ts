import { ROOM_LIMITS } from '../../../server/static/room'
import type { Camera } from 'ogl'
import type { Look, Participant } from '../types'
import { layout } from './layout'

export type PublishLook = (count: number, seat: number, look: Look) => void
const clamp = (v: number) => Math.max(-1, Math.min(1, v))

// The outer seats face slightly inwards. A positive yaw always means the
// sitter's right, including on the opposite side of the table.
export function aim(x: number, side: number, horizontal: number, vertical: number): Look {
  const center = Math.atan(side * x / 4.1)
  const h = clamp(horizontal), v = clamp(vertical)
  return {
    yaw: center * (1 - Math.abs(h)) + h * 1.45,
    pitch: -.165 + v * .605,
  }
}

export function sit(camera: Camera, seats: number[], seat: number, look: Look, aspect: number, zoom: number) {
  const i = seat * 4, side = seats[i + 2]!
  const x = seats[i]!, z = seats[i + 1]! + side * .07
  const { yaw, pitch } = look
  const facing = side * Math.cos(pitch)
  const fov = Math.max(58, Math.min(94, 92 - 12 * aspect))
  camera.perspective({ aspect, fov: 360 / Math.PI * Math.atan(Math.tan(fov * Math.PI / 360) / zoom) })
  camera.position.set(x, 1.53, z)
  camera.lookAt([x - facing * Math.sin(yaw), 1.53 + Math.sin(pitch), z + facing * Math.cos(yaw)])
}

interface Head {
  current: Look
  target: Look
}

// Keep the same head state through seat reassignments. The GPU rotates each
// head as one rigid group so looking around doesn't rebuild chair geometry.
export function headMotion(host: HTMLElement, draw: () => void) {
  const values = new Array<number>(ROOM_LIMITS.seats * 4).fill(0)
  const heads = new Map<string, Head>()
  let publish: PublishLook | undefined
  let id = '', count = 0, seat = 0
  let horizontal = 0, vertical = 0
  let enabled = false
  let drag: { pointer: number; x: number; y: number; h: number; v: number; moved: boolean } | undefined

  function setTarget(userId: string, look: Look) {
    const head = heads.get(userId)
    if (!head) return
    head.target = look
    draw()
  }

  function move(h: number, v: number) {
    horizontal = clamp(h)
    vertical = clamp(v)
    if (!publish) return
    const { x, side } = layout(count, seat)
    const look = aim(x, side, horizontal, vertical)
    setTarget(id, look)
    publish(count, seat, look)
  }

  function update(people: Participant[], self: string, send?: PublishLook) {
    const changed = id !== self
    id = self
    publish = send
    count = people.length
    seat = people.find(person => person.userId === id)!.seat
    for (const key of heads.keys()) if (!people.some(person => person.userId === key)) heads.delete(key)
    for (const person of people) {
      if (heads.has(person.userId)) continue
      const look = person.look ?? { yaw: 0, pitch: 0 }
      heads.set(person.userId, { current: { ...look }, target: look })
    }
    move(changed ? 0 : horizontal, changed ? 0 : vertical)
    if (changed) {
      const head = heads.get(id)!
      Object.assign(head.current, head.target)
    }
  }

  function animate(people: Participant[], dt: number, reduced: boolean) {
    let moving = false
    for (const person of people) {
      const { current, target } = heads.get(person.userId)!
      const dx = target.yaw - current.yaw, dy = target.pitch - current.pitch
      if (!reduced && Math.max(Math.abs(dx), Math.abs(dy)) > .001) {
        const amount = 1 - Math.exp(-dt / (person.userId === id ? 68 : 95))
        current.yaw += dx * amount
        current.pitch += dy * amount
        moving = true
      } else {
        current.yaw = target.yaw
        current.pitch = target.pitch
      }
      const i = person.seat * 4
      values[i] = Math.cos(current.yaw)
      values[i + 1] = Math.sin(current.yaw)
      values[i + 2] = Math.cos(current.pitch)
      values[i + 3] = Math.sin(current.pitch)
    }
    return moving
  }

  const curve = (v: number) => v * (.43 + .57 * v * v)
  host.addEventListener('pointerdown', e => {
    if (!enabled || !e.isPrimary || e.pointerType === 'mouse') return
    drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, h: horizontal, v: vertical, moved: false }
  })
  host.addEventListener('pointermove', e => {
    if (!enabled || !e.isPrimary) return
    if (e.pointerType === 'mouse') {
      if (e.buttons || drag) return
      const rect = host.getBoundingClientRect()
      move(curve(2 * (e.clientX - rect.left) / rect.width - 1), curve(1 - 2 * (e.clientY - rect.top) / rect.height))
    } else if (drag?.pointer === e.pointerId) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      if (!drag.moved) {
        // A tap on the screen opens the slides. A swipe starting there still turns the head.
        if (Math.hypot(dx, dy) < 6) return
        host.setPointerCapture(e.pointerId)
        drag.moved = true
      }
      move(drag.h + dx * 1.9 / host.clientWidth, drag.v - dy * 2.5 / host.clientHeight)
    }
  })
  function end(e: PointerEvent) {
    if (drag?.pointer === e.pointerId) drag = undefined
  }
  host.addEventListener('pointerup', end)
  host.addEventListener('pointercancel', end)
  host.addEventListener('lostpointercapture', e => { if (e.target === host) end(e) })
  host.addEventListener('pointerleave', e => {
    if (enabled && e.pointerType === 'mouse' && !document.querySelector('dialog[open]')) move(0, 0)
  })
  window.addEventListener('blur', () => { drag = undefined })

  return {
    values, update, animate, setTarget,
    get self() { return heads.get(id)!.current },
    get seat() { return seat },
    enable(value: boolean) {
      enabled = value
      drag = undefined
      host.classList.toggle('first-person', value)
    },
    center() { move(0, 0) },
  }
}
