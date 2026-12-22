// A handful of flat-shaded unit meshes, shared by the entire office.
export type Shape = 'box' | 'slab' | 'tube' | 'pot' | 'ball' | 'cap'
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
    for (let i = 0; i < 3; i++) normals.push(nx / length, ny / length, nz / length)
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

  if (shape === 'ball' || shape === 'cap') {
    if (shape === 'cap') slice(-0.5, 0)
    for (let i = shape === 'cap' ? 0 : -4; i <= 4; i++) {
      const a = Math.PI * i / 8
      slice(shape === 'cap' ? Math.sin(a) - 0.5 : 0.5 * Math.sin(a), 0.5 * Math.cos(a))
    }
  } else {
    slice(-0.5, 0)
    slice(-0.5, shape === 'pot' ? 0.38 : 0.5)
    slice(0.5, 0.5)
    slice(0.5, 0)
  }

  return {
    position: { size: 3, data: new Float32Array(positions) },
    normal: { size: 3, data: new Float32Array(normals) },
  }
}

export const SHELL = -1, TABLE = -2, FLOOR = -3, FIXED = -4, EMISSIVE = -5

// Per instance we store three affine rows, sRGB and a parent index. This gives
// every seat a single animated pose, without a per-part transform tree.
export class Parts {
  parent = SHELL
  readonly shapes = new Map<Shape, number[]>()

  add(shape: Shape, color: string, x: number, y: number, z: number,
      width: number, height: number, depth: number, yaw = 0, pitch = 0, roll = 0) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw)
    const cx = Math.cos(pitch), sx = Math.sin(pitch)
    const cz = Math.cos(roll), sz = Math.sin(roll)
    const rgb = parseInt(color.slice(1), 16)
    let entries = this.shapes.get(shape)
    if (!entries) this.shapes.set(shape, entries = [])
    entries.push(
      (cy * cz + sy * sx * sz) * width, (sy * sx * cz - cy * sz) * height, sy * cx * depth, x,
      cx * sz * width, cx * cz * height, -sx * depth, y,
      (cy * sx * sz - sy * cz) * width, (cy * sx * cz + sy * sz) * height, cy * cx * depth, z,
      (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, this.parent,
    )
  }

  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    this.add('box', color, x, y, z, w, h, d, yaw)
  }
}
