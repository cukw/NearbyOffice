import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { ScreenTransport } from '../src/net/screen.ts'
import { screenSharing } from '../src/net/sharing.ts'

const share = { userId: 'owner', streamId: 'one' }
const members = [{ userId: 'owner' }, { userId: 'viewer', seat: 7 }]

function setup(t) {
  const peers = [], sent = [], received = [], errors = []
  const { RTCPeerConnection, MediaStream } = globalThis
  globalThis.RTCPeerConnection = class {
    signalingState = 'stable'
    candidates = []
    constructor() { peers.push(this) }
    addTransceiver(track, init) {
      this.outgoing = { track, ...init }
      this.onnegotiationneeded()
    }
    async setLocalDescription() {
      const type = this.outgoing ? 'offer' : 'answer'
      this.localDescription = { type, toJSON: () => ({ type }) }
    }
    async setRemoteDescription(description) { this.remoteDescription = description }
    async addIceCandidate(candidate) {
      if (!this.remoteDescription) throw Error('Missing remote description')
      this.candidates.push(candidate)
    }
    close() { this.signalingState = 'closed' }
  }
  globalThis.MediaStream = class { constructor(tracks) { this.tracks = tracks } }
  const transport = new ScreenTransport(e => sent.push(e), s => received.push(s), e => errors.push(e))
  t.after(() => {
    transport.destroy()
    Object.assign(globalThis, { RTCPeerConnection, MediaStream })
    assert.deepEqual(errors, [])
  })
  return { transport, peers, sent, received }
}

test('screen owner offers one-way video to each viewer, including late arrivals outside the audio mesh', async t => {
  const { transport, peers, sent } = setup(t)
  const track = { kind: 'video', readyState: 'live' }
  const local = { getVideoTracks: () => [track] }
  transport.update(share, members, 'owner', local)
  transport.update(share, [...members, { userId: 'late' }], 'owner', local)
  await setImmediate()
  assert.deepEqual(sent.map(e => [e.type, e.to]), [['screen:offer', 'viewer'], ['screen:offer', 'late']])
  assert.equal(peers[0].outgoing.direction, 'sendonly')
  assert.equal(peers[0].outgoing.track, track)
  transport.update(share, members, 'owner', local)
  assert.equal(peers[1].signalingState, 'closed')
  peers[0].onnegotiationneeded()
  transport.update(null, members, 'owner')
  await setImmediate()
  assert.equal(peers[0].signalingState, 'closed')
  assert.equal(sent.length, 2)
})

test('viewer buffers early ICE, ignores unrelated signals and stops receiving after a switch', async t => {
  const { transport, peers, sent, received } = setup(t)
  transport.update(share, members, 'viewer')
  const offer = { type: 'screen:offer', streamId: 'one', from: 'owner', description: { type: 'offer' } }
  transport.signal({ ...offer, from: 'someone' })
  transport.signal({ ...offer, streamId: 'old' })
  transport.signal({ ...offer, type: 'screen:answer', description: { type: 'answer' } })
  const candidate = { candidate: 'early' }
  transport.signal({ type: 'screen:ice', streamId: 'one', from: 'owner', candidate })
  await setImmediate()
  assert.equal(peers[0].remoteDescription, undefined)
  transport.signal(offer)
  await setImmediate()
  assert.deepEqual(peers[0].candidates, [candidate])
  assert.deepEqual(sent, [{ type: 'screen:answer', streamId: 'one', to: 'owner', description: { type: 'answer' } }])
  const track = { kind: 'video' }
  peers[0].ontrack({ track: { kind: 'audio' } })
  peers[0].ontrack({ track })
  transport.update({ ...share, streamId: 'two' }, members, 'viewer')
  peers[0].ontrack({ track })
  assert.equal(received.length, 1)
  assert.deepEqual(received[0].tracks, [track])
  transport.destroy()
  assert.equal(peers[1].signalingState, 'closed')
})

test('capture waits for approval and stops on denial, late permission, browser stop and disconnect', async t => {
  const { peers, sent, received } = setup(t)
  let grant
  const prompt = options => {
    assert.equal(options.audio, false)
    return new Promise(resolve => { grant = resolve })
  }
  const env = { navigator: { mediaDevices: { getDisplayMedia: prompt } }, window: globalThis, isSecureContext: true }
  for (const [key, value] of Object.entries(env)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else delete globalThis[key]
    })
  }
  const warnings = []
  const sharing = screenSharing(event => sent.push(event), () => {}, media => received.push(media), msg => warnings.push(msg))
  t.after(() => sharing.destroy())
  sharing.join('owner')
  const track = { readyState: 'live', stop() { this.readyState = 'ended' } }
  const stream = { getVideoTracks: () => [track], getTracks: () => [track] }
  async function capture(revoked = false) {
    track.readyState = 'live'
    sharing.update(members, true)
    const pending = sharing.start()
    if (revoked) sharing.update(members, false)
    grant(stream)
    await pending
  }
  await capture(true)
  assert.equal(track.readyState, 'ended')
  assert.equal(sent.length, 0)
  await capture()
  assert.deepEqual(sent, [{ type: 'screen:start' }])
  assert.equal(peers.length, 0)
  sharing.denied('Busy')
  assert.deepEqual(warnings, ['Busy'])
  assert.equal(track.readyState, 'ended')
  await capture()
  sharing.set(share)
  assert.equal(received[0], stream)
  assert.equal(peers.length, 1)
  track.onended()
  assert.deepEqual(sent.at(-1), { type: 'screen:stop', streamId: 'one' })
  assert.equal(peers[0].signalingState, 'closed')
  sharing.set(null)
  await capture()
  sharing.set({ ...share, streamId: 'two' })
  sharing.destroy()
  assert.equal(peers[1].signalingState, 'closed')
  assert.equal(track.readyState, 'ended')
})
