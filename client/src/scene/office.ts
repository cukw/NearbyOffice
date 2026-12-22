import type { Profile } from '../types'
import { JACKETS, SKINS } from '../types'
import { EMISSIVE, FIXED, FLOOR, Parts, SHELL, TABLE } from './primitives'

export const DEPTH = 5.8, HEIGHT = 3.5
export const SCREEN = { x: 0.25, y: 2.16, z: -DEPTH / 2 + 0.188, width: 3.42 }
const iron = '#253746', trim = '#385064', oak = '#ca8853', maple = '#e5ad76'
const books = ['#df7953', '#e6c292', '#7bbcb3', '#4c6b78', '#e1a334', '#d7ded7']

function plant(p: Parts, x: number, y: number, z: number, size: number, ceramic: string) {
  const s = size
  p.add('pot', ceramic, x, y + s * .19, z, s * .44, s * .38, s * .44)
  p.add('tube', ceramic, x, y + s * .375, z, s * .47, s * .07, s * .47)
  p.add('tube', '#533e35', x, y + s * .415, z, s * .4, s * .015, s * .4)
  const greens = ['#41947c', '#72b76b', '#579c60', '#8ac876', '#257966']
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4
    const h = (.28 + i * .046) * s, r = (.32 - i * .019) * s
    const dx = r * Math.sin(a), dz = r * Math.cos(a)
    p.add('tube', '#386b47', x + dx / 2, y + s * .4 + h / 2, z + dz / 2,
      .018 * s, Math.hypot(h, r), .018 * s, a, Math.atan2(r, h))
    p.add('ball', greens[i % greens.length]!, x + dx, y + .43 * s + h, z + dz,
      .205 * s, .44 * s, .077 * s, a, 1.25 - i * .078, .2 * Math.sin(i))
  }
}

function windows(p: Parts, x: number) {
  // Skyline is built in shallow relief behind the window frames.
  p.parent = EMISSIVE
  p.box('#c0e6ed', x + .012, 2.13, -.15, .02, 2.14, 4.53)
  for (let i = 0; i < 17; i++) {
    const h = .24 + .69 * (.5 + .5 * Math.sin(17 * i))
    const z = -.15 + (i - 8) * .26
    p.box(i % 2 ? '#93bdcf' : '#a9cddb', x + .03, 1.06 + h / 2, z, .018, h, .26)
    if (i % 3 === 0) p.box('#f6e4bb', x + .05, 1 + h, z, .016, .062, .115)
  }
  p.parent = SHELL
  for (let i = 0; i <= 4; i++) p.box(trim, x + .07, 2.13, -.15 + (i - 2) * 1.13, .115, 2.22, .065)
  for (const y of [1.06, 2.72, 3.2]) p.box(trim, x + .07, y, -.15, .115, .062, 4.58)
  p.box(maple, x + .12, 1.04, -.15, .28, .075, 4.81)
  p.box('#dec6a3', x + .12, 3.23, -.15, .2, .11, 4.73)
  for (let i = 0; i < 3; i++) p.box('#f8deb4', x + .114, 3.13 - .071 * i, -.15, .12, .033, 4.58)
  plant(p, x + .15, 1.085, 1.48, .33, '#e78451')
  plant(p, x + .15, 1.085, 1.03, .215, '#f2e2d2')
}

function shelf(p: Parts, x: number, z: number) {
  p.box('#465462', x, 1.36, z - .16, 1.28, 2.54, .08)
  for (const sign of [-1, 1]) p.box(oak, x + sign * .625, 1.36, z, .069, 2.59, .42)
  for (let row = 0; row < 6; row++) {
    const y = .14 + row * .493
    p.box(maple, x, y, z, 1.31, .074, .44)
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
      }
      if (row === 3) plant(p, x + .25, y + .04, z, .28, '#eca567')
    }
  }
}

export function office(p: Parts, width: number) {
  const x = width / 2, z = DEPTH / 2
  p.box(iron, 0, -.16, 0, width + .32, .25, DEPTH + .32)
  p.box('#9b664a', 0, -.045, 0, width + .035, .073, DEPTH + .035)
  const plank = ['#cc935f', '#d79f6d', '#d19965', '#daa474', '#d9a16d', '#d29a64']
  p.parent = FLOOR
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
  p.box('#678e9b', 0, HEIGHT / 2, -z - .08, width + .32, HEIGHT, .16)
  p.box('#799ea9', -x - .08, HEIGHT / 2, 0, .16, HEIGHT, DEPTH)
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
  shelf(p, -x + 1.13, -z + .28)
  plant(p, -x + .55, .01, z - .65, 1.3, '#f2d6b8')
  plant(p, x - .66, .01, -z + .76, 1.51, '#d57d55')
  // Narrow timber acoustic battens behind the plant.
  for (let i = 0; i < 10; i++) p.box(i % 2 ? maple : oak, x - .09 - i * .138, 1.76, -z + .035, .088, 3.41, .08)

  p.parent = FIXED
  const s = SCREEN, h = s.width * 9 / 16
  p.box('#42606c', s.x, s.y - .053, -z + .04, s.width + .23, h + .23, .067)
  p.box('#14232e', s.x, s.y, s.z - .066, s.width + .14, h + .14, .12)
  p.box('#172735', s.x, s.y - h / 2 - .17, s.z - .017, 1.22, .079, .095)
  p.box('#98e6ce', s.x + .55, s.y - h / 2 - .17, s.z + .034, .033, .019, .008)
  // Floating credenza below the display.
  for (const side of [-1, 1]) p.box(trim, s.x + side * 1.42, .18, -z + .32, .11, .34, .31)
  p.box('#80553f', s.x, .45, -z + .31, 3.46, .5, .52)
  p.box(maple, s.x, .72, -z + .31, 3.53, .062, .548)
  for (let i = 0; i < 4; i++) {
    const cx = s.x + (i - 1.5) * .851
    p.box('#cb8850', cx, .448, -z + .59, .834, .445, .06)
    p.box(iron, cx, .57, -z + .63, .17, .024, .026)
  }
  for (let i = 0; i < 3; i++) p.box(books[i]!, s.x - 1.23, .79 + i * .065, -z + .32, .464, .06, .28, i * .08)
  plant(p, s.x + 1.36, .756, -z + .32, .31, '#e9ded1')
}

export function desk(p: Parts, length: number) {
  p.parent = TABLE
  p.add('slab', '#714634', 0, .755, .15, length - .035, .11, 1.365)
  p.add('slab', '#eab179', 0, .831, .15, length, .078, 1.4)
  for (const side of [-1, 1]) {
    p.box(iron, side * (length / 2 - .4), .38, .15, .185, .7, 1)
    p.add('slab', trim, side * (length / 2 - .4), .06, .15, .31, .085, 1.13)
  }
  p.box('#40505a', 0, .53, .15, length - .68, .18, .11)
  p.parent = FIXED
  p.add('slab', '#ae6b47', 0, .871, .15, .68, .012, .26)
  p.add('slab', iron, 0, .885, .15, .61, .035, .217)
  p.add('tube', '#607581', 0, .908, .15, .14, .022, .14)
  p.add('tube', '#75e7c6', 0, .923, .15, .065, .012, .065)
}

export function attendee(p: Parts, profile: Profile, seat: number) {
  p.parent = seat
  const skin = SKINS[profile.skin]!, coat = JACKETS[profile.jacket]!
  const hair = ['#423132', '#312b32', '#603b2e', '#94563a', '#312e34'][seat % 5]!
  // Chair and caster base, in the sitter's local space (+Z faces the table).
  p.add('tube', iron, 0, .255, 0, .092, .392, .092)
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * .4, x = Math.sin(a), z = Math.cos(a)
    p.box(trim, .16 * x, .105, .16 * z, .052, .047, .335, a)
    p.add('ball', iron, .3 * x, .062, .3 * z, .084, .104, .084)
  }
  p.add('slab', iron, 0, .485, 0, .65, .134, .628)
  p.add('slab', '#496273', 0, .553, 0, .636, .08, .602)
  p.add('slab', iron, 0, .85, -.302, .62, .686, .128, 0, -.124)
  p.add('slab', '#455e70', 0, .884, -.346, .561, .56, .098, 0, -.124)

  for (const side of [-1, 1]) {
    p.add('tube', '#374552', side * .142, .62, .245, .207, .455, .205, 0, Math.PI / 2)
    p.add('tube', '#374552', side * .142, .36, .435, .18, .5, .175)
    p.add('slab', '#26323d', side * .142, .102, .49, .207, .145, .319)
    p.box('#cfcfbc', side * .142, .049, .5, .2, .039, .31)
    p.box(iron, side * .324, .69, .007, .054, .31, .06)
    p.add('slab', trim, side * .324, .81, .046, .086, .049, .342)
  }
  p.add('pot', coat, 0, .887, .004, .525, .561, .41)
  p.add('ball', coat, 0, 1.116, 0, .547, .245, .422)
  p.add('tube', '#f2ead9', 0, 1.211, .03, .239, .049, .229)
  p.add('tube', skin, 0, 1.265, .03, .181, .138, .181)
  p.add('ball', skin, 0, 1.516, .038, .561, .567, .531)
  for (const side of [-1, 1]) {
    p.add('ball', skin, side * .27, 1.481, .041, .094, .129, .088)
    p.add('ball', '#282431', side * .103, 1.528, .283, .047, .062, .034)
    p.add('ball', coat, side * .268, 1.002, .101, .187, .375, .199, 0, -.47, side * .073)
    p.add('tube', coat, side * .252, .917, .327, .153, .342, .156, -side * .22, Math.PI / 2)
    p.add('ball', skin, side * .202, .919, .528, .147, .123, .175)
  }
  if (profile.hair !== 'bald') {
    p.add('cap', hair, 0, 1.682, .019, .601, .289, .598, 0, -.224)
    p.add('ball', hair, -.105, 1.731, .178, .41, .171, .256, 0, -.125, .2)
    p.add('ball', hair, 0, 1.552, -.104, .565, .467, .374)
    if (profile.hair === 'long') {
      p.add('pot', hair, 0, 1.346, -.139, .604, .58, .381)
      for (const side of [-1, 1]) p.add('ball', hair, side * .253, 1.434, .016, .144, .591, .275)
    }
  }
  // A thin laptop and alternating cups add scale to the work surface.
  if (seat % 3 !== 0) {
    p.add('slab', '#bfcdd1', 0, .887, .67, .519, .025, .336)
    p.box('#536475', 0, .902, .692, .421, .009, .174)
    p.add('slab', '#8097a7', 0, 1.051, .855, .52, .321, .026, 0, .18)
    p.add('slab', '#273d55', 0, 1.052, .838, .485, .285, .01, 0, .18)
    p.add('ball', '#d7e4e7', 0, 1.051, .871, .068, .068, .01, 0, .18)
  } else {
    p.box('#faf0d7', .036, .881, .634, .396, .019, .285, -.14)
    p.box(iron, .037, .901, .668, .212, .016, .024, -.31)
    p.add('tube', '#f4eade', -.324, .961, .636, .143, .181, .143)
    p.add('tube', '#734b3b', -.324, 1.054, .636, .114, .009, .114)
  }
}
