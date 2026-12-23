import assert from 'node:assert/strict'
import test from 'node:test'
import { layout } from '../src/scene/layout.ts'
import { aim, sit } from '../src/scene/viewpoint.ts'
import { attendee } from '../src/scene/office.ts'
import { HEAD, MATERIAL_STRIDE, Parts } from '../src/scene/primitives.ts'

test('eye height and direction follow the current seat on both sides', () => {
  let eye, target, fov
  const camera = {
    perspective(options) { fov = options.fov },
    position: { set(...xyz) { eye = xyz } },
    lookAt(xyz) { target = xyz },
  }
  for (const n of [1, 2, 3, 5, 8, 15, 64]) {
    for (let seat = 0; seat < n; seat++) {
      const { x, z, side } = layout(n, seat)
      const seats = []
      seats[seat * 4] = x
      seats[seat * 4 + 1] = z
      seats[seat * 4 + 2] = side
      for (const aspect of [.5, 1.6, 3]) {
        const home = aim(x, side, 0, 0)
        sit(camera, seats, seat, home, aspect, 1)
        assert.deepEqual(eye, [x, 1.53, z + .07 * side])
        assert.ok((target[2] - z) * side > 0)
        assert.ok(Math.abs(target[0]) <= Math.abs(x))
        const normal = fov
        sit(camera, seats, seat, aim(x, side, 2, 2), aspect, 1.5)
        assert.ok((target[0] - x) * side < 0 && target[1] > eye[1])
        assert.ok(fov < normal)
        sit(camera, seats, seat, aim(x, side, -2, -2), aspect, .7)
        assert.ok((target[0] - x) * side > 0 && target[1] < eye[1])
        assert.ok(fov > normal && fov < 120)
      }
    }
  }
})

test('all hairstyles rotate as a group and stay out of the local camera', () => {
  function groups(hair, local) {
    const p = new Parts()
    attendee(p, { hair, skin: 1, jacket: 2 }, 63, local)
    const ids = []
    for (const row of p.shapes.values()) {
      for (let i = 15; i < row.length; i += 16) ids.push(Math.floor(row[i] / MATERIAL_STRIDE))
    }
    return ids
  }
  for (const hair of ['short','long','bald']) {
    const all = groups(hair, false), local = groups(hair, true)
    assert.ok(all.includes(HEAD + 63))
    assert.ok(local.length > 0 && local.every(id => id === 63))
    assert.equal(local.length, all.filter(id => id === 63).length - 1) // neck
  }
})
