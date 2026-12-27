import { ROOM_LIMITS } from '../../../server/static/room'
// Each unit mesh is shared by every instance in the office.
export type Shape = 'box' | 'slab' | 'tube' | 'pot' | 'ball' | 'cap' | 'contact'
export enum Surface { Matte, Oak, Plaster, Metal, Cloth, Skin, Hair, Leaf, Glass, Jacket }
type Point = [number, number, number]

export function primitive(shape: Shape) {
  const positions: number[] = []
  const normals: number[] = []
  function triangle(a: Point, b: Point, c: Point) {
    const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]
    const u = c[0] - a[0], v = c[1] - a[1], w = c[2] - a[2]
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u
    const length = Math.hypot(nx, ny, nz)
    if (length < 1e-7) return
    positions.push(...a, ...b, ...c)
    for (const [px, py, pz] of [a, b, c]) {
      // Smooth curved surfaces without subdividing the silhouettes or caps.
      if (shape === 'ball') normals.push(2 * px, 2 * py, 2 * pz)
      else if (shape === 'cap' && ny > 0) normals.push(2 * px, (py + .5) * .5, 2 * pz)
      else if ((shape === 'tube' || shape === 'pot') && Math.abs(ny / length) < .5) {
        const r = Math.hypot(px, pz)
        normals.push(px / r, shape === 'pot' ? -.12 : 0, pz / r)
      } else normals.push(nx / length, ny / length, nz / length)
    }
  }

  let ring: Point[] = []
  function slice(y: number, radius: number) {
    const next: Point[] = []
    if (shape === 'box' || shape === 'slab') {
      const cut = shape === 'slab' ? 0.082 : 0
      for (const [x, z] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
        const corner = x * z > 0
        next.push([x * radius * (corner ? 1 : 1 - cut), y, z * radius * (corner ? 1 - cut : 1)])
        if (cut) next.push([x * radius * (corner ? 1 - cut : 1), y, z * radius * (corner ? 1 : 1 - cut)])
      }
    } else {
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6
        next.push([Math.cos(a) * radius, y, Math.sin(a) * radius])
      }
    }
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length
      triangle(ring[i]!, next[i]!, ring[j]!)
      triangle(ring[j]!, next[i]!, next[j]!)
    }
    ring = next
  }

  if (shape === 'contact') {
    triangle([-.5, 0, -.5], [-.5, 0, .5], [.5, 0, .5])
    triangle([-.5, 0, -.5], [.5, 0, .5], [.5, 0, -.5])
  } else if (shape === 'ball' || shape === 'cap') {
    if (shape === 'cap') slice(-0.5, 0)
    for (let i = shape === 'cap' ? 0 : -4; i <= 4; i++) {
      const a = Math.PI * i / 8
      slice(shape === 'cap' ? Math.sin(a) - 0.5 : 0.5 * Math.sin(a), 0.5 * Math.cos(a))
    }
  } else {
    slice(-0.5, 0)
    if (shape === 'slab') {
      // Short chamfers catch the light on the table, chairs and laptops.
      slice(-.5, .494)
      slice(-.44, .5)
      slice(.44, .5)
      slice(.5, .494)
    } else {
      slice(-0.5, shape === 'pot' ? 0.38 : 0.5)
      slice(0.5, 0.5)
    }
    slice(0.5, 0)
  }

  return {
    position: { size: 3, data: new Float32Array(positions) },
    normal: { size: 3, data: new Float32Array(normals) },
  }
}

export const SHELL = -1, TABLE = -2, FLOOR = -3, FIXED = -4, EMISSIVE = -5, DISPLAY = -6
export const MATERIAL_STRIDE = 16
// Groups 0–63 are chair assemblies. 64–127 rotate with the sitter's head.
export const HEAD = ROOM_LIMITS.seats

// Three affine rows + sRGB + an exact integer combining parent and surface.
// Keep the existing four vec4 attributes, including for all 64 animated seats.
export class Parts {
  parent = SHELL
  material = Surface.Matte
  opposite = false
  readonly shapes = new Map<Shape, number[]>()

  add(shape: Shape, color: string | Point, x: number, y: number, z: number,
      width: number, height: number, depth: number, yaw = 0, pitch = 0, roll = 0) {
    if (this.opposite) {
      x = -x
      z = -z
      yaw += Math.PI
    }
    const cy = Math.cos(yaw), sy = Math.sin(yaw)
    const cx = Math.cos(pitch), sx = Math.sin(pitch)
    const cz = Math.cos(roll), sz = Math.sin(roll)
    const rgb = typeof color === 'string' ? parseInt(color.slice(1), 16) : 0
    let entries = this.shapes.get(shape)
    if (!entries) this.shapes.set(shape, entries = [])
    entries.push(
      (cy * cz + sy * sx * sz) * width, (sy * sx * cz - cy * sz) * height, sy * cx * depth, x,
      cx * sz * width, cx * cz * height, -sx * depth, y,
      (cy * sx * sz - sy * cz) * width, (cy * sx * cz + sy * sz) * height, cy * cx * depth, z,
    )
    if (typeof color === 'string') entries.push((rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255)
    else entries.push(...color)
    entries.push(this.parent * MATERIAL_STRIDE + this.material)
  }

  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    this.add('box', color, x, y, z, w, h, d, yaw)
  }

  // A soft, depth-tested footprint. It inherits its owner's animated transform.
  contact(x: number, y: number, z: number, w: number, d: number, opacity: number, square = false) {
    this.add('contact', [opacity, Number(square), 0], x, y + .002, z, w, 1, d)
  }
}
