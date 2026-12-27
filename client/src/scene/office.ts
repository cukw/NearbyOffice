import type { Profile } from '../types'
import { JACKETS, SKINS } from '../../../server/static/avatar'
import { DISPLAY, EMISSIVE, FIXED, FLOOR, HEAD, Parts, SHELL, Surface, TABLE } from './primitives'

export const DEPTH = 5.8, HEIGHT = 3.5
export const SCREEN = { x: 0.25, y: 2.16, z: -DEPTH / 2 + 0.188, width: 3.42 }
const iron = '#1f2d39', trim = '#354853', oak = '#b37746', maple = '#dca46b'
const books = ['#df7953', '#e6c292', '#7bbcb3', '#4c6b78', '#e1a334', '#d7ded7']

function plant(p: Parts, x: number, y: number, z: number, size: number, ceramic: string) {
  const s = size
  const previous = p.material
  p.material = Surface.Matte
  p.contact(x + s * .045, y, z, .72 * s, .64 * s, .62)
  if (s > 1) p.contact(x + .21, y, z + .04, 1.28, 1.04, .28)
  p.add('pot', ceramic, x, y + s * .19, z, s * .44, s * .38, s * .44)
  p.add('tube', ceramic, x, y + s * .375, z, s * .47, s * .07, s * .47)
  p.add('tube', '#533e35', x, y + s * .415, z, s * .4, s * .015, s * .4)
  p.material = Surface.Leaf
  const greens = ['#297457', '#7ba564', '#527e46', '#85b352', '#266344']
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4
    const h = (.28 + i * .046) * s, r = (.32 - i * .019) * s
    const dx = r * Math.sin(a), dz = r * Math.cos(a)
    p.add('tube', '#386b47', x + dx / 2, y + s * .4 + h / 2, z + dz / 2,
      .018 * s, Math.hypot(h, r), .018 * s, a, Math.atan2(r, h))
    p.add('ball', greens[i % greens.length]!, x + dx, y + .43 * s + h, z + dz,
      .205 * s, .44 * s, .077 * s, a, 1.25 - i * .078, .2 * Math.sin(i))
  }
  p.material = previous
}

function windows(p: Parts, x: number) {
  // Skyline is built in shallow relief behind the window frames.
  p.parent = EMISSIVE
  p.material = Surface.Glass
  p.box('#c0e6ed', x + .012, 2.13, -.15, .02, 2.14, 4.53)
  p.material = Surface.Matte
  for (let i = 0; i < 17; i++) {
    const h = .29 + .68 * (.5 + .5 * Math.sin(17 * i))
    const z = -.15 + (i - 8) * .26
    p.box(i % 2 ? '#7398ad' : '#90a9bf', x + .03, 1.06 + h / 2, z, .018, h, .26)
    if (i % 3 === 0) p.box('#91a5ad', x + .03, 1.1 + h, z, .016, .092, .11)
    const near = .13 + .36 * (.5 + .5 * Math.cos(13 * i))
    p.box(i % 3 ? '#60819a' : '#7697a8', x + .052, 1.06 + near / 2, z, .022, near, .26)
  }
  p.parent = SHELL
  p.material = Surface.Metal
  for (let i = 0; i <= 4; i++) p.box(trim, x + .07, 2.13, -.15 + (i - 2) * 1.13, .115, 2.22, .065)
  for (const y of [1.06, 2.72, 3.2]) p.box(trim, x + .07, y, -.15, .115, .062, 4.58)
  p.material = Surface.Oak
  p.box(maple, x + .12, 1.04, -.15, .28, .075, 4.81)
  p.box('#dec6a3', x + .12, 3.23, -.15, .2, .11, 4.73)
  for (let i = 0; i < 5; i++) p.add('box', '#f6dcb3', x + .114, 3.13 - .069 * i, -.15, .12, .018, 4.58, 0, 0, .34)
  plant(p, x + .15, 1.078, 1.48, .33, '#e78451')
  plant(p, x + .15, 1.078, 1.03, .215, '#f2e2d2')
  p.material = Surface.Matte
}

function shelf(p: Parts, x: number, z: number) {
  p.contact(x, .009, z + .1, 2.07, 1.24, .58, true)
  p.box('#283544', x, 1.36, z - .16, 1.28, 2.54, .08)
  p.material = Surface.Oak
  for (const sign of [-1, 1]) p.box(oak, x + sign * .625, 1.36, z, .069, 2.59, .42)
  for (let row = 0; row < 6; row++) {
    const y = .14 + row * .493
    p.material = Surface.Oak
    p.box(maple, x, y, z, 1.31, .074, .44)
    p.material = Surface.Matte
    if (row === 5) {
      plant(p, x - .24, y + .04, z, .425, '#ede1d6')
    } else if (row === 0) {
      for (const side of [-1, 1]) {
        p.box('#b5b4a7', x + side * .28, y + .21, z + .02, .5, .35, .36)
        p.box(iron, x + side * .28, y + .275, z + .21, .13, .04, .017)
      }
    } else {
      const count = row === 3 ? 5 : 8
      for (let i = 0; i < count; i++) {
        const height = .265 + .06 * ((i * row + 1) % 3)
        const bx = x + (row % 2 ? 1 : -1) * (i * .102 - .5)
        p.box(books[(i + row * 2) % books.length]!, bx, y + .04 + height / 2, z + .04, .091, height, .28)
        p.box('#f0d5af', bx, y + .125, z + .184, .075, .021, .012)
        if (i % 3) p.box('#d7cdab', bx, y + height, z + .184, .075, .009, .012)
      }
      if (row === 3) plant(p, x + .25, y + .04, z, .28, '#eca567')
    }
  }
}

export function office(p: Parts, width: number, inside = false) {
  const x = width / 2, z = DEPTH / 2
  p.box(iron, 0, -.16, 0, width + .32, .25, DEPTH + .32)
  p.box('#9b664a', 0, -.045, 0, width + .035, .073, DEPTH + .035)
  const plank = ['#af7952', '#bf895f', '#b6825a', '#c6946a', '#b77e56', '#b78156']
  p.parent = FLOOR
  p.material = Surface.Oak
  for (let i = 0; i < 20; i++) {
    const sz = DEPTH / 20
    const seam = width * ((i * .381966 % .7) - .35)
    for (const side of [-1, 1]) {
      const w = x - seam * side
      p.box(plank[(i * 7 + side + 1) % plank.length]!, seam + side * w / 2, -.007,
        -z + (i + .5) * sz, w - .008, .03, sz - .01)
    }
  }

  p.parent = SHELL
  p.material = Surface.Plaster
  p.box('#567c80', 0, HEIGHT / 2, -z - .08, width + .32, HEIGHT, .16)
  p.box('#788f99', -x - .08, HEIGHT / 2, 0, .16, HEIGHT, DEPTH)
  p.material = Surface.Metal
  p.box(trim, 0, HEIGHT, -z - .08, width + .33, .07, .18)
  p.box(trim, -x - .08, HEIGHT, 0, .18, .07, DEPTH + .08)
  p.box(iron, -x - .08, HEIGHT / 2, z, .165, HEIGHT, .085)
  p.box(iron, x + .08, HEIGHT / 2, -z - .08, .158, HEIGHT, .175)
  // Low cutaway edge on the camera side of the room.
  p.box(trim, x + .08, .106, 0, .158, .22, DEPTH)
  p.box(maple, x + .08, .227, 0, .17, .033, DEPTH)
  p.box('#476273', 0, .078, -z + .035, width, .15, .08)
  p.box('#476273', -x + .035, .078, 0, .08, .15, DEPTH)
  windows(p, -x)
  displayWall(p, x, z, !inside)
  if (!inside) return

  // Close the two cutaway sides for the seated view. Both rows see the
  // same presentation, using one shared texture and one set of controls.
  p.opposite = true
  p.parent = SHELL
  p.material = Surface.Plaster
  p.box('#567c80', 0, HEIGHT / 2, -z - .08, width + .32, HEIGHT, .16)
  p.box('#788f99', -x - .08, HEIGHT / 2, 0, .16, HEIGHT, DEPTH)
  p.material = Surface.Matte
  p.box('#476273', 0, .078, -z + .035, width, .15, .08)
  p.box('#476273', -x + .035, .078, 0, .08, .15, DEPTH)
  p.box('#d7dbd4', 0, HEIGHT + .06, 0, width + .16, .12, DEPTH + .16)
  for (const side of [-1, 1]) {
    p.box(trim, 0, HEIGHT - .035, 1.24 * side, width - 1.3, .07, .17)
    p.box('#fffce3', 0, HEIGHT - .076, 1.24 * side, width - 1.4, .013, .12)
  }
  windows(p, -x)
  displayWall(p, x, z)
  p.opposite = false
}

function displayWall(p: Parts, x: number, z: number, cutaway = false) {
  shelf(p, -x + 1.13, -z + .28)
  if (cutaway) plant(p, -x + .55, .01, z - .65, 1.3, '#f2d6b8')
  plant(p, x - .66, .01, -z + .76, 1.51, '#d57d55')
  // Narrow timber acoustic battens behind the plant.
  p.box('#40322a', x - .735, 1.75, -z + .014, 1.44, 3.45, .026)
  p.material = Surface.Oak
  for (let i = 0; i < 12; i++) p.box(i % 3 ? '#cb905d' : oak, x - .08 - i * .12, 1.76, -z + .054, .076, 3.41, .078)

  p.parent = FIXED
  p.material = Surface.Metal
  const s = SCREEN, h = s.width * 9 / 16
  p.box('#42606c', s.x, s.y - .053, -z + .04, s.width + .23, h + .23, .067)
  p.box('#14232e', s.x, s.y, s.z - .066, s.width + .14, h + .14, .12)
  p.box('#172735', s.x, s.y - h / 2 - .17, s.z - .017, 1.22, .079, .095)
  p.box('#98e6ce', s.x + .55, s.y - h / 2 - .17, s.z + .034, .033, .019, .008)
  // Floating credenza below the display.
  p.contact(s.x, .009, -z + .4, 5.1, 1.28, .6, true)
  for (const side of [-1, 1]) p.box(trim, s.x + side * 1.42, .18, -z + .32, .11, .34, .31)
  p.material = Surface.Oak
  p.box('#613f31', s.x, .45, -z + .31, 3.46, .5, .52)
  p.box(maple, s.x, .72, -z + .31, 3.53, .062, .548)
  for (let i = 0; i < 4; i++) {
    const cx = s.x + (i - 1.5) * .851
    p.box('#b47b4e', cx, .448, -z + .59, .834, .445, .06)
    p.box(iron, cx, .57, -z + .63, .17, .024, .026)
  }
  p.material = Surface.Matte
  p.contact(s.x - 1.19, .754, -z + .345, .88, .48, .56, true)
  for (let i = 0; i < 3; i++) p.box(books[i]!, s.x - 1.23, .79 + i * .065, -z + .32, .464, .06, .28, i * .08)
  plant(p, s.x + 1.36, .756, -z + .32, .31, '#e9ded1')
  p.parent = DISPLAY
  p.box('#19344a', s.x, s.y, s.z, s.width, h, .008)
}

export function desk(p: Parts, length: number) {
  p.parent = TABLE
  p.material = Surface.Oak
  p.add('slab', '#694333', 0, .755, .15, length - .05, .11, 1.365)
  p.add('slab', '#d69c63', 0, .831, .15, length, .078, 1.4)
  p.material = Surface.Metal
  for (const side of [-1, 1]) {
    const x = side * (length / 2 - .4)
    p.contact(x + .04, .009, .17, .79, 1.69, .64, true)
    p.box(iron, x, .38, .15, .185, .7, 1)
    p.add('slab', trim, x, .06, .15, .31, .085, 1.13)
  }
  p.box('#40505a', 0, .53, .15, length - .68, .18, .11)
  p.parent = FIXED
  p.contact(.018, .87, .16, 1.08, .46, .6, true)
  p.add('slab', '#ae6b47', 0, .871, .15, .68, .012, .26)
  p.add('slab', iron, 0, .885, .15, .61, .035, .217)
  p.add('tube', '#607581', 0, .908, .15, .14, .022, .14)
  p.material = Surface.Matte
  p.add('tube', '#75e7c6', 0, .923, .15, .065, .012, .065)
}

export function attendee(p: Parts, profile: Profile, seat: number, localEyes = false) {
  p.parent = seat
  const skin = SKINS[profile.skin]!, coat = JACKETS[profile.jacket]!
  const hair = ['#423132', '#312b32', '#603b2e', '#94563a', '#312e34'][seat % 5]!
  // Chair and caster base, in the sitter's local space (+Z faces the table).
  p.material = Surface.Metal
  p.contact(0, .009, .08, 1.43, 1.41, .42)
  p.contact(0, .009, 0, .87, .87, .36)
  p.add('tube', iron, 0, .255, 0, .092, .392, .092)
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * .4, x = Math.sin(a), z = Math.cos(a)
    p.box(trim, .16 * x, .105, .16 * z, .052, .047, .335, a)
    p.add('ball', iron, .3 * x, .062, .3 * z, .084, .104, .084)
    p.contact(.3 * x, .009, .3 * z, .19, .19, .57)
  }
  p.material = Surface.Cloth
  p.add('slab', iron, 0, .485, 0, .65, .134, .628)
  p.add('slab', '#496273', 0, .553, 0, .636, .08, .602)
  p.add('slab', iron, 0, .85, -.302, .62, .686, .128, 0, -.124)
  p.add('slab', '#455e70', 0, .884, -.346, .561, .56, .098, 0, -.124)

  for (const side of [-1, 1]) {
    p.contact(side * .142, .009, .49, .34, .49, .58)
    p.add('tube', '#374552', side * .142, .62, .245, .207, .455, .205, 0, Math.PI / 2)
    p.add('tube', '#374552', side * .142, .36, .435, .18, .5, .175)
    p.add('slab', '#26323d', side * .142, .102, .49, .207, .145, .319)
    p.box('#cfcfbc', side * .142, .049, .5, .2, .039, .31)
    p.box(iron, side * .324, .69, .007, .054, .31, .06)
    p.add('slab', trim, side * .324, .81, .046, .086, .049, .342)
  }
  p.material = Surface.Jacket
  p.add('pot', coat, 0, .84, .011, .54, .48, .412)
  p.add('cap', coat, 0, 1.153, .011, .54, .146, .412)
  p.material = Surface.Cloth
  p.add('tube', '#f2ead9', 0, 1.21, .03, .209, .049, .218)
  for (const side of [-1, 1]) {
    p.add('ball', coat, side * .257, 1.008, .108, .193, .395, .208, 0, -.49, side * .12)
    p.add('tube', coat, side * .252, .917, .327, .153, .342, .156, -side * .22, Math.PI / 2)
    p.add('tube', '#f6f0e1', side * .222, .917, .475, .149, .038, .149, -side * .22, Math.PI / 2)
    p.contact(side * .2, .87, .582, .31, .35, .45)
  }
  p.material = Surface.Skin
  for (const side of [-1, 1]) {
    p.add('ball', skin, side * .202, .919, .528, .147, .123, .175)
  }
  if (!localEyes) {
    p.add('tube', skin, 0, 1.265, .03, .181, .138, .181)
    p.parent = HEAD + seat
    head(p, profile, skin, hair)
    p.parent = seat
  }
  equipment(p, seat)
}

function head(p: Parts, profile: Profile, skin: string, hair: string) {
  p.add('ball', skin, 0, 1.516, .038, .561, .567, .531)
  p.add('ball', skin, 0, 1.476, .299, .044, .056, .049)
  for (const side of [-1, 1]) p.add('ball', skin, side * .27, 1.481, .041, .094, .129, .088)
  p.material = Surface.Matte
  for (const side of [-1, 1]) {
    p.add('ball', '#221a20', side * .103, 1.528, .283, .043, .058, .035)
    p.add('ball', '#fff7ee', side * .103 - .006, 1.539, .299, .011, .012, .009)
    p.add('ball', hair, side * .104, 1.582, .276, .078, .014, .018, side * .39, 0, -.08 * side)
    p.add('ball', '#7d3e34', side * .019, 1.421, .288, .046, .013, .012, side * .09, 0, side * .17)
  }
  p.material = Surface.Hair
  if (profile.hair !== 'bald') {
    p.add('cap', hair, 0, 1.69, .013, .61, .275, .599, 0, -.351)
    p.add('ball', hair, -.087, 1.718, .194, .421, .164, .236, 0, -.19, .278)
    p.add('ball', hair, .165, 1.683, .144, .243, .135, .214, -.2, 0, -.68)
    p.add('ball', hair, 0, 1.559, -.079, .579, .477, .456)
    if (profile.hair === 'long') {
      p.add('pot', hair, 0, 1.346, -.139, .604, .58, .381)
      for (const side of [-1, 1]) p.add('ball', hair, side * .253, 1.434, .016, .144, .591, .275)
    }
  }
}

function equipment(p: Parts, seat: number) {
  p.material = Surface.Metal
  p.contact(0, .87, .572, 1.24, 1.11, .22)
  if (seat % 3 !== 0) {
    p.contact(.018, .87, .689, .89, .62, .54, true)
    p.add('slab', '#bfcdd1', 0, .887, .67, .519, .025, .336)
    p.box('#536475', 0, .902, .692, .421, .009, .174)
    p.box('#99adb6', 0, .902, .553, .156, .008, .076)
    p.add('slab', '#8097a7', 0, 1.051, .855, .52, .321, .026, 0, .18)
    p.add('ball', '#d7e4e7', 0, 1.051, .871, .068, .068, .01, 0, .18)
    p.material = Surface.Glass
    p.add('slab', '#273d55', 0, 1.052, .838, .485, .285, .01, 0, .18)
  } else {
    p.material = Surface.Matte
    p.contact(.047, .87, .643, .63, .49, .44, true)
    p.contact(-.309, .87, .648, .35, .29, .62)
    p.box('#faf0d7', .036, .881, .634, .396, .019, .285, -.14)
    p.box(iron, .037, .901, .668, .212, .016, .024, -.31)
    p.add('tube', '#f4eade', -.324, .961, .636, .143, .181, .143)
    p.add('tube', '#f4eade', -.422, .966, .636, .018, .074, .021)
    for (const sign of [-1,1]) p.add('tube', '#f4eade', -.404, .966 + .038 * sign, .636, .018, .047, .021, 0, 0, Math.PI / 2)
    p.add('tube', '#734b3b', -.324, 1.054, .636, .114, .009, .114)
  }
  p.material = Surface.Matte
}
