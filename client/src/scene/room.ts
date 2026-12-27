import { SCENE } from '../static/scene'
import { ROOM_LIMITS } from '../../../server/static/room'
import { Camera, Geometry, Mesh, Renderer, Transform } from 'ogl'
import type { Participant } from '../types'
import { attendee, desk, office } from './office'
import { Parts, primitive, type Shape } from './primitives'
import { nameplates } from './labels'
import { monitor, positionScreen } from './monitor'
import { layout } from './layout'
import { lighting } from './lighting'
import { headMotion, sit, type PublishLook } from './viewpoint'

export function mountRoom(host: HTMLElement, screenButton: HTMLButtonElement,
  controls: (live: boolean, inside: boolean) => void) {
  const canvas = document.createElement('canvas')
  // Low-DPI screens need multisampling on the narrow window bars and desk edges.
  const antialias = window.devicePixelRatio < SCENE.dpr.max
  if (!canvas.getContext('webgl2', { alpha: true, antialias, premultipliedAlpha: false })) {
    host.append('WebGL 2 is unavailable. Enable hardware acceleration to view the room.')
    return
  }
  const renderer = new Renderer({ canvas, alpha: true, antialias, webgl: 2 })
  const gl = renderer.gl
  const scene = new Transform()
  const camera = new Camera(gl, { near: .1, far: 120 })
  // OGL checks Array.isArray to resolve GLSL uniform arrays.
  const seats = new Array<number>(ROOM_LIMITS.seats * 4).fill(0)
  const from = new Float32Array(seats.length)
  const to = new Float32Array(seats.length)
  const dimensions = [4.7, 8]
  const stretch = [1, 1]
  const screen = monitor(gl, requestDraw)
  const labels = nameplates(gl, seats)
  labels.mesh.setParent(scene)
  const heads = headMotion(host, requestDraw)
  const { solid, footprints } = lighting(gl, seats, heads.values, stretch, dimensions, screen.uniform)
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', 'Meeting room with a conference table and wall display')
  host.append(canvas)

  // A geometry per unit shape. Grow its instance buffers only when capacity runs out.
  const batches = new Map<Shape, { mesh: Mesh; rows: Float32Array[] }>()
  function batch(parts: Parts) {
    for (const [shape, { mesh }] of batches) mesh.visible = parts.shapes.has(shape)
    for (const [shape, entries] of parts.shapes) {
      const count = entries.length / 16
      const names = ['rowX', 'rowY', 'rowZ', 'tint']
      let item = batches.get(shape)
      if (!item || item.rows[0]!.length < count * 4) {
        item?.mesh.geometry.remove()
        item?.mesh.setParent(null)
        const capacity = 2 ** Math.ceil(Math.log2(count))
        const rows = names.map(() => new Float32Array(capacity * 4))
        const attributes = Object.fromEntries(names.map((key, i) => [key, { size: 4, data: rows[i]!, instanced: 1 }]))
        const geometry = new Geometry(gl, { ...primitive(shape), ...attributes })
        const program = shape === 'contact' ? footprints : solid
        const mesh = new Mesh(gl, { geometry, program, frustumCulled: false })
        mesh.setParent(scene)
        batches.set(shape, item = { mesh, rows })
      }
      const { rows, mesh } = item
      entries.forEach((value, i) => rows[(i >> 2) % 4]![4 * (i >> 4) + i % 4] = value)
      for (const key of names) mesh.geometry.attributes[key]!.needsUpdate = true
      mesh.geometry.setInstancedCount(count)
    }
  }

  let zoom: number = SCENE.zoom.initial, maxDpr: number = SCENE.dpr.max, frame = 0
  let inside = false, live = false, self = '', project = true
  let previous = '', length = 4.7, width = 8, oldLength = length, oldWidth = width
  let start = 0, people: Participant[] = []
  let lastFrame = 0, sampleTime = 0, frames = 0, fps = 0
  let benchmark: (() => void) | undefined
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const levels = new Map<string, number>()

  function requestDraw() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw)
  }

  function draw(now: number) {
    frame = 0
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h || gl.isContextLost()) return
    const t = start && !reduceMotion.matches ? Math.min(1, Math.max(0, (now - start) / SCENE.layoutMs)) : 1
    const mix = t * t * (3 - 2 * t)
    dimensions[0] = oldLength + (length - oldLength) * mix
    dimensions[1] = oldWidth + (width - oldWidth) * mix
    stretch[0] = dimensions[0] / length
    stretch[1] = dimensions[1] / width
    for (const person of people) {
      const i = person.seat * 4
      seats[i] = from[i]! + (to[i]! - from[i]!) * mix
      seats[i + 1] = from[i + 1]! + (to[i + 1]! - from[i + 1]!) * mix
      seats[i + 2] = to[i + 2]!
      seats[i + 3] = (levels.get(person.userId) || 0) * (.88 + .12 * Math.sin(now / 115))
    }

    const yaw = heads.self.yaw, pitch = heads.self.pitch
    const moving = heads.animate(people, Math.max(1, Math.min(34, now - lastFrame)), reduceMotion.matches)
    const dpr = Math.min(window.devicePixelRatio, maxDpr, Math.sqrt(3_000_000 / (w * h)))
    if (renderer.width !== w || renderer.height !== h || dpr !== renderer.dpr) {
      project = true
      renderer.dpr = dpr
      renderer.setSize(w, h)
    }
    let fontScale = 1
    if (inside) {
      sit(camera, seats, heads.seat, heads.self, w / h, zoom)
      if (yaw !== heads.self.yaw || pitch !== heads.self.pitch) project = true
    } else {
      const roomWidth = dimensions[1]
      const scale = Math.max((.895 * roomWidth + 3.4) / w, (6.22 + .195 * roomWidth) / h) / (2 * zoom)
      camera.orthographic({ left: -w * scale, right: w * scale, top: h * scale, bottom: -h * scale })
      fontScale = Math.max(.65, Math.min(1, .0105 / scale))
    }
    labels.pixels[0] = fontScale / w
    labels.pixels[1] = fontScale / h
    renderer.render({ scene, camera })
    if (!screenButton.hidden && project) {
      positionScreen(screenButton, camera, w, h, inside ? -seats[heads.seat * 4 + 2]! : 1)
      project = t < 1
    }

    // A screen cast may request only 12 draws per second even on a fast GPU.
    const animate = moving || t < 1 || levels.size || benchmark
    if (!animate || now - lastFrame > 250 || !sampleTime) {
      sampleTime = now
      frames = 0
    } else if (now - sampleTime >= 1000) {
      fps = ++frames * 1000 / (now - sampleTime)
      if (fps < SCENE.dpr.targetFps && maxDpr > SCENE.dpr.min) maxDpr = Math.max(SCENE.dpr.min, Math.min(maxDpr, dpr) - SCENE.dpr.step)
      sampleTime = now
      frames = 0
    } else frames++
    lastFrame = now
    benchmark?.()
    if (animate) requestDraw()
  }

  new ResizeObserver(requestDraw).observe(host)
  host.addEventListener('wheel', event => {
    event.preventDefault()
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1)
    zoom = Math.max(SCENE.zoom.min, Math.min(SCENE.zoom.max, zoom * Math.exp(-delta * .0015)))
    project = true
    requestDraw()
  }, { passive: false })
  canvas.addEventListener('webglcontextlost', event => event.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => location.reload())
  document.addEventListener('visibilitychange', requestDraw)

  function mode(firstPerson: boolean) {
    inside = firstPerson
    zoom = SCENE.zoom.initial
    if (!inside) {
      camera.position.set(16, 18.98, 32)
      camera.lookAt([0, 1.68, 0])
    }
    heads.enable(inside)
    controls(live, inside)
  }

  function update(next: Participant[], selfId: string, publish?: PublishLook) {
    if (!next.length) return
    const key = JSON.stringify(next.map(p => [p.userId, p.name, p.seat, p.profile]))
    if (previous === key) return
    previous = key
    if (selfId !== self) {
      self = selfId
      live = !!publish
      mode(live)
    }
    heads.update(next, selfId, publish)
    const count = next.length
    const positions = new Map(people.map(p => [p.userId, p.seat * 4]))
    const shared = next.some(p => positions.has(p.userId))
    if (people.length !== count || !shared) {
      oldLength = dimensions[0]!
      oldWidth = dimensions[1]!
      start = shared ? performance.now() : 0
      for (const { userId, seat } of next) {
        const pose = layout(count, seat)
        const i = seat * 4
        const prior = positions.get(userId)
        from[i] = prior === undefined ? pose.x : seats[prior]!
        from[i + 1] = prior === undefined ? pose.z - .34 * pose.side : seats[prior + 1]!
        to.set([pose.x, pose.z, pose.side], i)
      }
    }
    people = next
    for (const id of levels.keys()) if (!people.some(p => p.userId === id)) levels.delete(id)
    length = layout(count, 0).length
    width = Math.max(8, length + 3.3)
    rebuild()
  }

  function rebuild() {
    const parts = new Parts()
    office(parts, width, inside)
    desk(parts, length)
    for (const person of people) attendee(parts, person.profile, person.seat, inside && person.userId === self)
    batch(parts)
    labels.write(people, self, inside)
    canvas.dataset.seats = String(people.length)
    canvas.dataset.length = length.toFixed(1)
    project = true
    requestDraw()
  }

  return {
    update,
    look: heads.setTarget,
    changeView() {
      if (!live) return
      mode(!inside)
      rebuild()
    },
    recenter() {
      zoom = SCENE.zoom.initial
      project = true
      heads.center()
    },
    display(image?: HTMLImageElement | HTMLVideoElement, fileId?: string) {
      project = true
      screenButton.hidden = !image
      screen.display(image, fileId)
      requestDraw()
    },
    speak(id: string, level: number) {
      if (level > 0) levels.set(id, level)
      else levels.delete(id)
      requestDraw()
    },
    benchmark(callback: () => void) { benchmark = callback; requestDraw() },
    get fps() { return fps },
    get dpr() { return renderer.dpr },
  }
}
