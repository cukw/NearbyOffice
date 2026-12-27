import { MONITOR } from '../../../server/static/presentation'
import { Texture, Vec3, type Camera, type OGLRenderingContext } from 'ogl'
import { SCREEN } from './office'

// Project all four corners, clipping before the perspective divide so turning
// past a screen edge never leaves an invisible button across the whole room.
export function positionScreen(button: HTMLButtonElement, camera: Camera, w: number, h: number, side: number) {
  const { x, y, z, width } = SCREEN
  const corner = (dx: number, dy: number) =>
    new Vec3((x + dx * width / 2) * side, y + dy * width * 9 / 32, z * side).applyMatrix4(camera.viewMatrix)
  const corners = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)]
  const polygon: Vec3[] = []
  let prev = corners[3]!
  for (const v of corners) {
    if ((v.z < -camera.near) !== (prev.z < -camera.near)) {
      polygon.push(prev.clone().lerp(v, (-camera.near - prev.z) / (v.z - prev.z)))
    }
    if (v.z < -camera.near) polygon.push(v)
    prev = v
  }
  let left = w, right = 0, top = h, bottom = 0
  for (const v of polygon) {
    v.applyMatrix4(camera.projectionMatrix)
    v.x = (1 + v.x) * w / 2
    v.y = (1 - v.y) * h / 2
    left = Math.min(left, Math.max(0, v.x))
    top = Math.min(top, Math.max(0, v.y))
    right = Math.max(right, Math.min(w, v.x))
    bottom = Math.max(bottom, Math.min(h, v.y))
  }
  if (right <= left || bottom <= top) {
    button.style.visibility = 'hidden'
    return
  }
  button.style.visibility = ''
  button.style.width = right - left + 'px'
  button.style.height = bottom - top + 'px'
  button.style.transform = `translate(${left}px,${top}px)`
  button.style.clipPath = 'polygon(' + polygon.map(v => `${v.x - left}px ${v.y - top}px`).join(',') + ')'
}

// The idle screen is drawn once. Slides keep their original aspect ratio.
const WALLPAPER_WIDTH = 1280
const WALLPAPER_HEIGHT = 720

function wallpaper(c: CanvasRenderingContext2D) {
  const sky = c.createLinearGradient(0, 0, 0, 510)
  sky.addColorStop(0, '#50689d')
  sky.addColorStop(.54, '#e28f86')
  sky.addColorStop(1, '#ffd49b')
  c.fillStyle = sky
  c.fillRect(0, 0, WALLPAPER_WIDTH, WALLPAPER_HEIGHT)
  c.fillStyle = '#ffe1a7'
  c.beginPath()
  c.arc(790, 305, 119, 0, 2 * Math.PI)
  c.fill()
  function ridge(color: string, points: number[]) {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(0, WALLPAPER_HEIGHT)
    for (let i = 0; i < points.length; i++) c.lineTo(i * WALLPAPER_WIDTH / (points.length - 1), points[i]!)
    c.lineTo(WALLPAPER_WIDTH, WALLPAPER_HEIGHT)
    c.fill()
  }
  ridge('#a37584', [265, 287, 225, 251, 330, 366, 302, 340, 390, 365, 338, 302, 275, 312, 214, 255])
  ridge('#675e80', [285, 326, 273, 344, 395, 352, 412, 443, 402, 365, 412, 309, 293, 320])
  ridge('#344965', [356, 370, 412, 404, 466, 513, 465, 446, 482, 460, 405, 382, 336])
  c.fillStyle = '#f1a08b'
  c.fillRect(0, 496, WALLPAPER_WIDTH, 224)
  for (let i = 0; i < 16; i++) {
    c.fillStyle = i % 2 ? '#ffd394' : '#ffdcb1'
    c.fillRect(690 + 65 * Math.sin(i * 11), 501 + i * 10, 108 + Math.sin(i) * 45, 5)
  }
  ridge('#244055', [425, 452, 523, 540, 589, 636, 676, 642, 571, 551, 510, 411])
  ridge('#132f42', [508, 526, 611, 660, 715, 752, 690, 637, 590, 516])
  c.fillStyle = '#132f42'
  for (let i = 0; i < 65; i++) {
    const x = i * 20, y = 518 + Math.min(x, WALLPAPER_WIDTH - x) * .4
    const h = 14 + Math.abs(Math.sin(83 * i)) * 105
    c.beginPath()
    c.moveTo(x - h * .2, y + 10)
    c.lineTo(x, y - h)
    c.lineTo(x + h * .2, y + 10)
    c.fill()
  }
}

export function monitor(gl: OGLRenderingContext, requestDraw: () => void) {
  const surface = document.createElement('canvas')
  surface.width = MONITOR.width
  surface.height = MONITOR.height
  const ctx = surface.getContext('2d', { alpha: false })!
  ctx.scale(surface.width / WALLPAPER_WIDTH, surface.height / WALLPAPER_HEIGHT)
  wallpaper(ctx)
  const idle = new Texture(gl, { image: surface })
  const uniform = { value: idle }
  let active = ''
  let cancelFrame: (() => void) | undefined
  function display(image?: HTMLImageElement | HTMLVideoElement, fileId = '') {
    cancelFrame?.()
    cancelFrame = undefined
    if (active !== fileId) {
      if (uniform.value !== idle) gl.deleteTexture(uniform.value.texture)
      active = fileId
      uniform.value = !active ? idle : image instanceof HTMLVideoElement
        ? new Texture(gl, { image, generateMipmaps: false, minFilter: gl.LINEAR })
        : new Texture(gl, { image: document.createElement('canvas') })
    }
    if (!image || !active) return
    if (image instanceof HTMLVideoElement) {
      const texture = uniform.value
      texture.image = image
      const update = () => {
        if (image.readyState < 2) return
        texture.needsUpdate = true
        requestDraw()
      }
      if (typeof image.requestVideoFrameCallback === 'function') {
        const tick = () => {
          update()
          frame = image.requestVideoFrameCallback(tick)
        }
        let frame = image.requestVideoFrameCallback(tick)
        cancelFrame = () => image.cancelVideoFrameCallback(frame)
      } else {
        const timer = window.setInterval(update, 100)
        cancelFrame = () => clearInterval(timer)
      }
      return
    }
    const page = uniform.value.image as HTMLCanvasElement
    page.width = MONITOR.width
    page.height = MONITOR.height
    const c = page.getContext('2d', { alpha: false })!
    c.fillStyle = '#101a28'
    c.fillRect(0, 0, MONITOR.width, MONITOR.height)
    const fit = Math.min(MONITOR.width / image.naturalWidth, MONITOR.height / image.naturalHeight)
    const w = image.naturalWidth * fit, h = image.naturalHeight * fit
    c.drawImage(image, (MONITOR.width - w) / 2, (MONITOR.height - h) / 2, w, h)
    uniform.value.needsUpdate = true
  }
  return { uniform, display }
}
