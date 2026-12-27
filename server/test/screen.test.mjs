import assert from 'node:assert/strict'
import test from 'node:test'
import { Room } from '../dist/rooms.js'

function setup() {
  const room = new Room(() => {})
  function enter(adminKey) {
    const events = []
    const member = room.join({
      readyState: 1,
      bufferedAmount: 0,
      send: data => events.push(JSON.parse(data)),
      close: () => {},
    }, { name: 'Viewer', profile: { jacket: 0, skin: 1, hair: 'short' }, adminKey })
    const joined = events.shift()
    return {
      joined, member, events, id: joined.userId,
      send: (type, fields) => room.handle(member, { type, ...fields }),
      last: type => events.findLast(event => event.type === type),
      expectError(type, fields) {
        const previous = events.length
        this.send(type, fields)
        assert.equal(events[previous]?.type, 'error')
      },
    }
  }
  const admin = enter(room.adminKey)
  const presenter = enter()
  admin.send('role:assign', { userId: presenter.id, role: 'presenter' })
  return { room, admin, presenter, enter }
}

test('sharing is exclusive, blocks changes and restores the current document and page', () => {
  const { room, admin, presenter, enter } = setup()
  const guest = enter()
  assert.equal(guest.joined.screen, null)
  guest.send('screen:start', { userId: presenter.id, role: 'admin' })
  assert.equal(guest.events.at(-1).type, 'screen:denied')
  room.uploading = true
  presenter.send('screen:start')
  assert.equal(presenter.events.at(-1).type, 'screen:denied')
  room.uploading = false
  const file = { fileId: 'file', name: 'slides.pdf', pages: ['one', 'two'] }
  room.stage(file)
  admin.send('file:set', { fileId: file.fileId })
  admin.send('slide:change', { page: 2 })
  presenter.send('screen:start', { streamId: 'forged', userId: admin.id })
  const { screen } = admin.last('screen')
  assert.equal(screen.userId, presenter.id)
  assert.ok(screen.streamId && screen.streamId !== 'forged')
  assert.deepEqual(guest.last('screen').screen, screen)
  assert.deepEqual(presenter.last('screen').screen, screen)
  assert.deepEqual(enter().joined.screen, screen)
  admin.send('screen:start')
  assert.equal(admin.events.at(-1).type, 'screen:denied')
  assert.equal(room.mayUpload(admin.joined.token), false)
  admin.expectError('slide:change', { page: 1 })
  presenter.expectError('file:set', { fileId: null })
  guest.expectError('screen:stop', screen)
  presenter.expectError('screen:stop', { streamId: 'wrong' })
  assert.deepEqual(enter().joined.screen, screen)
  admin.send('screen:stop', screen)
  assert.equal(presenter.last('screen').screen, null)
  assert.equal(room.mayUpload(presenter.joined.token), true)
  const { joined } = enter()
  assert.deepEqual(joined.file, file)
  assert.equal(joined.page, 2)
  assert.equal(joined.screen, null)
})

test('screen signaling connects only the active sharer with current viewers, including seats beyond the audio mesh', () => {
  const { admin, presenter, enter } = setup()
  for (let n = 0; n < 4; n++) enter()
  const viewer = enter()
  const foreign = setup().admin
  admin.send('screen:start')
  const { streamId } = viewer.last('screen').screen
  const offer = { description: { type: 'offer', sdp: 'v=0' }, streamId }
  const answer = { description: { type: 'answer', sdp: 'v=0' }, streamId }
  const ice = { candidate: { candidate: 'candidate:123', sdpMLineIndex: 0, sdpMid: '0' }, streamId }
  for (const [source, target, type, fields] of [
    [admin, viewer, 'screen:offer', offer],
    [viewer, admin, 'screen:answer', answer],
    [admin, viewer, 'screen:ice', ice],
    [viewer, admin, 'screen:ice', ice],
  ]) {
    source.send(type, { ...fields, to: target.id, from: 'forged' })
    assert.deepEqual(target.events.at(-1), { ...fields, type, from: source.id })
  }
  viewer.expectError('rtc:offer', { ...offer, to: admin.id })
  viewer.expectError('screen:offer', { ...offer, to: admin.id })
  presenter.expectError('screen:ice', { ...ice, to: viewer.id })
  admin.expectError('screen:answer', { ...answer, to: viewer.id })
  admin.expectError('screen:offer', { ...answer, to: viewer.id })
  admin.expectError('screen:offer', { ...offer, to: foreign.id })
  admin.expectError('screen:offer', { ...offer, to: admin.id })
  admin.expectError('screen:ice', { ...ice, to: viewer.id, candidate: { candidate: 'x'.repeat(4097) } })
  admin.send('screen:stop', { streamId })
  assert.equal(viewer.last('screen').screen, null)
  admin.send('screen:start')
  assert.notEqual(admin.last('screen').screen.streamId, streamId)
  admin.expectError('screen:stop', { streamId })
  viewer.expectError('screen:ice', { ...ice, to: admin.id })
  admin.expectError('screen:offer', { ...offer, to: viewer.id })
})

test('revocation, kick, leave and disconnection all end a screen share', () => {
  for (const action of ['role:assign', 'kick', 'leave', 'disconnect']) {
    const { room, admin, presenter, enter } = setup()
    presenter.send('screen:start')
    const { streamId } = admin.last('screen').screen
    if (action === 'disconnect') room.leave(presenter.member)
    else if (action === 'leave') presenter.send('leave')
    else admin.send(action, { userId: presenter.id, role: 'participant' })
    assert.equal(admin.last('screen').screen, null)
    assert.equal(enter().joined.screen, null)
    admin.expectError('screen:ice', { streamId, to: presenter.id, candidate: { candidate: 'candidate' } })
    admin.send('screen:start')
    assert.equal(admin.last('screen').screen.userId, admin.id)
  }
})
