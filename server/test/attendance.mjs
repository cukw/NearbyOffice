// For local, disposable benchmark rooms only. No microphone or WebRTC peers.
import WebSocket from 'ws'
import { once } from 'node:events'

const input = process.argv[2] ?? ''
if (!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/room\/[a-f0-9-]+$/.test(input)) {
  throw new Error('Pass a local room URL, e.g. npm run bench:room -- http://127.0.0.1:5173/room/<roomId>')
}
const url = new URL(input)
const roomId = url.pathname.split('/').pop()
const endpoint = new URL('/ws', url)
endpoint.protocol = 'ws:'
const lookup = await fetch(new URL('/api/rooms/' + roomId, url), { redirect: 'error' })
if (!lookup.ok || (await lookup.json()).count !== 1) throw new Error('Start a room with just one local user.')

const names = ['Leo', 'Noah', 'Amira', 'Mason', 'Alice', 'Dani', 'Charlotte', 'Kira', 'Annie', 'Pavel', 'Ann', 'Elise', 'Jin', 'Will']
const peers = []
for (const [i, name] of names.entries()) {
  const peer = new WebSocket(endpoint, { origin: url.origin })
  peers.push(peer)
  await once(peer, 'open')
  peer.send(JSON.stringify({
    type: 'join', roomId, name, profile: { jacket: (i + 2) % 8, skin: i % 5, hair: ['bald', 'short', 'long'][i % 3] },
  }))
  const [response] = await once(peer, 'message')
  if (JSON.parse(response).type !== 'joined') throw new Error('Could not join test room.')
}
const talker = peers[2]
talker.send(JSON.stringify({ type: 'mic', mic: true, observer: false }))
const timer = setInterval(() => {
  if (talker.readyState === WebSocket.OPEN) {
    talker.send(JSON.stringify({ type: 'speak', level: .5 + .3 * Math.sin(performance.now() / 250) }))
  }
}, 150)
function stop() {
  clearInterval(timer)
  for (const peer of peers) peer.close()
}
talker.once('close', stop)
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
console.log('14 test seats connected. Press Ctrl+C to remove them.')
