// Add each pair to opposite sides, placing later arrivals at alternating ends.
// Compact seat numbers come exclusively from the room server.
export function layout(count: number, seat: number) {
  const length = 1.2 + count * .7
  const row = Math.ceil((count - seat % 2) / 2)
  const i = Math.floor(seat / 2)
  const position = Math.ceil(i / 2) * (i % 2 ? -1 : 1) + (row % 2 ? 0 : .5)
  const side = seat % 2 ? -1 : 1
  return { length, x: position * (length - .22) / row, z: .15 - side * 1.19, side }
}
