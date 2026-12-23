import assert from 'node:assert/strict'
import test from 'node:test'
import { layout } from '../src/scene/layout.ts'

test('table lengths at the join milestones are in metres', () => {
  for (const [count, length] of [[1, 1.9], [3, 3.3], [5, 4.7], [8, 6.8], [15, 11.7]]) {
    assert.ok(Math.abs(layout(count, 0).length - length) < 1e-6)
  }
})

test('every seat is distinct, evenly spaced and faces the table', () => {
  for (let count = 1; count <= 64; count++) {
    const seats = Array.from({ length: count }, (_, i) => layout(count, i))
    for (const side of [1, -1]) {
      const line = seats.filter(p => p.side === side).sort((a, b) => a.x - b.x)
      assert.ok(Math.abs(line.length - count / 2) <= .5)
      for (const [i, seat] of line.entries()) {
        assert.ok(Math.abs(seat.x) + .36 < seat.length / 2)
        assert.ok((.15 - seat.z) * seat.side > 1)
        if (i) assert.ok(seat.x - line[i - 1].x > .8)
        if (i > 1) assert.ok(Math.abs(seat.x - 2 * line[i - 1].x + line[i - 2].x) < 1e-6)
      }
    }
  }
})
