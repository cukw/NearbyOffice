import { Texture, Vec3, Camera, Geometry, Mesh, Program, Renderer, Transform } from 'ogl'
import type { Participant } from '../types'
import { attendee, desk, office, SCREEN } from './office'
import {EMISSIVE, FLOOR, Parts, primitive } from './primitives'

const DISPLAY = -6
const vertex = `#version 300 es
in vec3 position, normal;
in vec4 rowX, rowY, rowZ, tint;
uniform vec3 seats[64];
uniform mat4 projectionMatrix, modelViewMatrix;
out vec3 color;
out vec3 point;
flat out float groupId;
void main() {
  vec4 p = vec4(position, 1.);
  point = vec3(dot(rowX,p), dot(rowY,p), dot(rowZ,p));
  mat3 basis = transpose(mat3(rowX.xyz, rowY.xyz, rowZ.xyz));
  vec3 n = normalize(transpose(inverse(basis)) * normal);
  if (tint.w >= 0.) {
    vec3 seat = seats[int(tint.w)];
    point.xz = point.xz * seat.z + seat.xy;
    n.xz *= seat.z;
  }
  float sun = max(dot(n, normalize(vec3(-.55, .85, .45))), 0.);
  groupId = tint.w;
  color = tint.rgb * (groupId == ${EMISSIVE}.0 ? 1. : .74 + .35 * sun + .045 * n.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.);
}`

const fragment = `#version 300 es
precision highp float;
in vec3 color, point;
flat in float groupId;
uniform vec2 tableSize;
uniform sampler2D slide;
out vec4 result;
void main() {
  vec3 lit = color;
  if (groupId == ${FLOOR}.0) {
    vec2 d = abs(point.xz - vec2(.18,.22)) - tableSize;
    float shadow = 1. - smoothstep(-.24,.50,max(d.x,d.y));
    lit *= 1. - .24 * shadow;
  }
  if (groupId == ${DISPLAY}.0) {
    vec2 uv = (point.xy - vec2(${SCREEN.x}, ${SCREEN.y})) / vec2(${SCREEN.width}, ${SCREEN.width * 9 / 16}) + .5;
    lit = texture(slide, uv).rgb;
  }
  result = vec4(lit, 1.);
}`

export function mountRoom(host: HTMLElement) {
  const canvas = document.createElement('canvas')
  if (!canvas.getContext('webgl2', { alpha: true, antialias: true })) {
    host.textContent = 'WebGL 2 is unavailable. Enable hardware acceleration to view the room.'
    return
  }
  const renderer = new Renderer({ canvas, alpha: true, antialias: true })
  const gl = renderer.gl
  const scene = new Transform()
  const camera = new Camera(gl, { near: .1, far: 60 })
  camera.position.set(8, 10, 16)
  camera.lookAt([0, 1.35, 0])

  const seats = new Array<number>(64 * 3).fill(0)
  const tableSize = [0, .7]
  let roomWidth = 8
  const surface = document.createElement('canvas')
  surface.width = 1024
  surface.height = 576
  const ctx = surface.getContext('2d')!
  const slide = new Texture(gl, { image: surface })
  function display(image?: HTMLImageElement) {
    const { width, height } = surface
    ctx.fillStyle = '#19344a'
    ctx.fillRect(0, 0, width, height)
    if (image) {
      const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight)
      const w = image.naturalWidth * scale, h = image.naturalHeight * scale
      ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
    } else {
      ctx.fillStyle = '#75e7c6'
      for (let i = -2; i <= 2; i++) {
        const h = 150 - Math.abs(i) * 45
        ctx.fillRect(width / 2 + i * 34 - 10, (height - h) / 2, 20, h)
      }
    }
    slide.needsUpdate = true
    if (scene.children.length) draw()
  }
  display()
  const program = new Program(gl, {
    vertex, fragment, uniforms: { slide: { value: slide }, tableSize: { value: tableSize }, seats: { value: seats } },
  })
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', 'Meeting room with a conference table and wall display')
  host.append(canvas)
  const markers = new Map<number, HTMLElement>()
  function draw() {
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h || gl.isContextLost()) return
    renderer.dpr = Math.min(window.devicePixelRatio, 1.5, Math.sqrt(3000000 / (w * h)))
    renderer.setSize(w, h)
    const scale = Math.max((roomWidth + 3.5) / w, (8.8 + .2 * (roomWidth - 8)) / h) / 2
    camera.orthographic({ left: -w * scale, right: w * scale, top: h * scale, bottom: -h * scale })
    renderer.render({ scene, camera })
    for (const [seat, marker] of markers) {
      const point = new Vec3(seats[seat * 3]!, 1.95, seats[seat * 3 + 1]!)
      camera.project(point)
      marker.style.left = (1 + point.x) * 50 + '%'
      marker.style.top = (1 - point.y) * 50 + '%'
    }
  }
  new ResizeObserver(draw).observe(host)
  canvas.addEventListener('webglcontextlost', event => event.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => location.reload())

  let layout = ''
  function update(people: Pick<Participant, 'seat' | 'profile'>[]) {
    const next = JSON.stringify(people.map(p => [p.seat, p.profile]))
    if (layout === next) return
    layout = next
    for (const marker of markers.values()) marker.remove()
    markers.clear()
    for (const child of [...scene.children]) {
      if (child instanceof Mesh) child.geometry.remove()
      child.setParent(null)
    }
    const parts = new Parts()
    const spacing = 1.08
    const length = Math.max(4.8, Math.ceil(people.length / 2) * spacing + .2)
    roomWidth = length + 3.2
    tableSize[0] = length / 2
    office(parts, roomWidth)
    desk(parts, length)
    parts.parent = DISPLAY
    const { x, y, z, width } = SCREEN
    parts.box('#19344a', x, y, z, width, width * 9 / 16, .008)
    for (const { seat, profile } of people) {
      const side = seat % 2 ? -1 : 1
      const count = Math.ceil((people.length - seat % 2) / 2)
      const offset = Math.floor(seat / 2) - (count - 1) / 2
      seats[seat * 3] = offset * spacing
      seats[seat * 3 + 1] = .15 - side * 1.19
      seats[seat * 3 + 2] = side
      attendee(parts, profile, seat)
      const marker = document.createElement('span')
      marker.className = 'speaker'
      marker.hidden = true
      marker.dataset.seat = String(seat)
      markers.set(seat, marker)
      host.append(marker)
    }

    for (const [shape, entries] of parts.shapes) {
      // Split once at load time so OGL can derive the instance count per attribute.
      const rows = Array.from({ length: 4 }, () => new Float32Array(entries.length / 4))
      entries.forEach((value, i) => {
        rows[(i >> 2) % 4]![4 * (i >> 4) + i % 4] = value
      })
      const attribute = (index: number) => ({ size: 4, data: rows[index]!, instanced: 1 })
      const geometry = new Geometry(gl, {
        ...primitive(shape),
        rowX: attribute(0), rowY: attribute(1), rowZ: attribute(2), tint: attribute(3),
      })
      new Mesh(gl, { geometry, program, frustumCulled: false }).setParent(scene)
    }

    draw()
  }
  return Object.assign(update, { display })
}
