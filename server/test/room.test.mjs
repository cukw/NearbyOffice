import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import WebSocket from 'ws'
import { createApp } from '../dist/app.js'

const profile = { jacket: 2, skin: 1, hair: 'short' }
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'co-op-room-'))
  const server = createApp({ uploadRoot: join(root, 'uploads'), clientRoot: root })
  const clients = []
  t.after(async () => {
    for (const client of clients) client.terminate()
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const http = (path, options) => fetch(origin + path, options)

  async function createRoom() {
    const response = await http('/api/rooms', { method: 'POST' })
    assert.equal(response.status, 201)
    return response.json()
  }
  const room = await createRoom()
  const api = '/api/rooms/' + room.roomId

  async function enter(options = {}) {
    const client = new WebSocket(origin.replace('http', 'ws') + '/ws', { origin })
    clients.push(client)
    const events = []
    client.on('message', raw => events.push(JSON.parse(raw.toString())))
    await once(client, 'open')
    const send = event => client.send(JSON.stringify(event))
    async function next(type, check = () => true) {
      const signal = AbortSignal.timeout(3500)
      while (true) {
        const index = events.findIndex(e => e.type === type && check(e))
        if (index !== -1) return events.splice(index, 1)[0]
        await once(client, 'message', { signal })
      }
    }
    send({ type: 'join', roomId: room.roomId, name: 'Guest', profile, ...options })
    return { client, send, next, joined: await next('joined') }
  }

  function upload(token, data = image, name = 'photo.png') {
    const body = new FormData()
    body.append('file', new Blob([data]), name)
    return http(api + '/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body })
  }
  return { root, room, api, http, enter, createRoom, upload }
}

test('static serving, compression, room lookup and link refresh', async t => {
  const { root, room, api, http } = await setup(t)
  assert.deepEqual(await (await http(api)).json(), { roomId: room.roomId, count: 0 })
  assert.equal((await http('/api/rooms/deadbeef')).status, 404)
  const page = '<h1>Test</h1>'
  await writeFile(join(root, 'index.html'), page)
  await writeFile(join(root, 'index.html.gz'), gzipSync(page))
  await writeFile(join(root, 'index.html.br'), brotliCompressSync(page))
  for (const encoding of ['gzip', 'br']) {
    const res = await http('/room/' + room.roomId, { headers: { 'accept-encoding': encoding } })
    assert.equal(res.headers.get('content-encoding'), encoding)
    assert.equal(await res.text(), page)
  }
  assert.equal((await http('/assets/..%2Findex.html')).status, 404)
  assert.equal((await http('/server/index.ts')).status, 404)
})

test('15 seats stay unique through join, leave, disconnect and kick', async t => {
  const { enter, room, api, http } = await setup(t)
  const admin = await enter({ adminKey: room.adminKey })
  assert.equal(admin.joined.participants[0].role, 'admin')
  const others = []
  for (let n = 2; n <= 15; n++) {
    const guest = await enter({ name: 'Guest ' + n, role: 'admin', adminKey: 'invalid' })
    others.push(guest)
    const roster = guest.joined.participants
    assert.deepEqual(roster.map(p => p.seat), Array.from({ length: n }, (_, i) => i))
    assert.equal(roster.at(-1).role, 'participant')
    assert.equal(JSON.stringify(roster).includes(admin.joined.token), false)
  }
  const roster = n => admin.next('participants', e => e.participants.length === n &&
    !e.participants.some(p => p.userId === others[0].joined.userId))
  others[0].send({ type: 'leave' })
  const after = await roster(14)
  assert.equal(after.participants[1].userId, others.at(-1).joined.userId)
  others[1].client.terminate()
  await roster(13)
  admin.send({ type: 'kick', userId: others[2].joined.userId })
  await others[2].next('kicked')
  await roster(12)
  assert.equal((await (await http(api)).json()).count, 12)
})

test('validated head turns reach peers and late arrivals without changing seats', async t => {
  const { enter } = await setup(t)
  const a = await enter()
  const b = await enter()
  const movement = { type: 'move', x: 2, z: 0, rotation: 0 }
  const look = { yaw: .93, pitch: -.28 }
  a.send({ ...movement, userId: b.joined.userId, seat: 1, look: { ...look, extra: true } })
  assert.deepEqual(await b.next('move'), { ...movement, userId: a.joined.userId, look })
  for (const bad of [null, { yaw: 2, pitch: 0 }, { yaw: 1, pitch: -.9 }, { yaw: 0 }, { yaw: '0', pitch: 0 }]) {
    a.send({ ...movement, look: bad })
    assert.equal((await a.next('error')).message, 'Invalid head orientation.')
  }
  const c = await enter()
  assert.deepEqual(c.joined.participants[0].look, look)
  assert.equal(c.joined.participants[0].userId, a.joined.userId)
  assert.equal(c.joined.participants[1].look, undefined)
})

test('signaling and speaking use authenticated sender and stay within the room and mesh', async t => {
  const { enter, createRoom } = await setup(t)
  const a = await enter()
  const b = await enter()
  const foreign = await enter({ roomId: (await createRoom()).roomId })
  a.send({ type: 'move', userId: 'forged', x: 1.2, z: 1.34, rotation: 0 })
  assert.deepEqual(await b.next('move'), { type: 'move', userId: a.joined.userId, x: 1.2, z: 1.34, rotation: 0 })
  a.send({ type: 'move', x: 0, z: null, rotation: 0 })
  await a.next('error')
  const offer = { type: 'rtc:offer', description: { type: 'offer', sdp: 'test' } }
  a.send({ ...offer, from: 'forged', to: b.joined.userId })
  assert.deepEqual(await b.next('rtc:offer'), { ...offer, from: a.joined.userId })
  a.send({ ...offer, to: foreign.joined.userId })
  await a.next('error')
  for (let i = 0; i < 4; i++) await enter()
  const seventh = await enter()
  seventh.send({ ...offer, to: a.joined.userId })
  await seventh.next('error')
  a.send({ type: 'mic', mic: true, observer: false })
  a.send({ type: 'speak', level: 0.7, userId: 'forged' })
  assert.deepEqual(await b.next('speak'), { type: 'speak', userId: a.joined.userId, level: 0.7 })
  a.client.send('{')
  await a.next('error')
  a.send({ type: 'profile', profile: { ...profile, skin: 25 } })
  await a.next('error')
  a.send({ type: 'profile', profile: { ...profile, hair: 'bald' } })
  await b.next('participants', e => e.participants[0].profile.hair === 'bald')
})

test('uploads reject mismatched types, oversized images and tokens from other rooms', async t => {
  const { room, enter, upload, createRoom } = await setup(t)
  const admin = await enter({ adminKey: room.adminKey })
  const other = await createRoom()
  const foreign = await enter({ roomId: other.roomId, adminKey: other.adminKey })
  assert.equal((await upload(foreign.joined.token)).status, 403)
  const token = admin.joined.token
  assert.equal((await upload(token, image, 'image.jpg')).status, 415)
  for (const ext of ['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'odp', 'ods', 'docm']) {
    assert.equal((await upload(token, Buffer.from('504b030400000000', 'hex'), 'invalid.' + ext)).status, 415)
  }
  const oversized = Buffer.from(image)
  oversized.writeUInt32BE(50001, 16)
  oversized.writeUInt32BE(1000, 20)
  assert.equal((await upload(token, oversized)).status, 413)
  const fakeJpeg = Buffer.from('ffd8ffe00004000000000000ffd9', 'hex')
  assert.equal((await upload(token, fakeJpeg, 'fake.jpeg')).status, 415)
  admin.send({ type: 'leave' })
  await once(admin.client, 'close')
  assert.equal((await upload(token)).status, 403)
})

test('Office uploads render pages, reject mismatched containers and remove originals', async t => {
  const { root, room, enter, http, upload } = await setup(t)
  // Generate fixtures in an isolated profile without a test-only package or binary blobs.
  await writeFile(join(root, 'notes.txt'), 'Meeting notes')
  await writeFile(join(root, 'slides.fodp'), `<?xml version="1.0" encoding="UTF-8"?>
    <office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
      office:mimetype="application/vnd.oasis.opendocument.presentation" office:version="1.2">
      <office:body><office:presentation><draw:page draw:name="A"/><draw:page draw:name="B"/>
      </office:presentation></office:body>
    </office:document>`)
  const { token } = (await enter({ adminKey: room.adminKey })).joined
  for (const [source, ext, count] of [['notes.txt', 'docx', 1], ['slides.fodp', 'pptx', 2]]) {
    try {
      await promisify(execFile)(process.env.SOFFICE_PATH || 'soffice', [
        '-env:UserInstallation=' + pathToFileURL(join(root, 'profile-' + ext)).href, '--headless',
        '--convert-to', ext, '--outdir', root, join(root, source),
      ], { timeout: 30_000 })
    } catch (error) {
      if (error.code === 'ENOENT' && !process.env.SOFFICE_PATH) return t.skip('Install soffice for Office integration tests.')
      throw error
    }
    const data = await readFile(join(root, source.split('.')[0] + '.' + ext))
    assert.equal((await upload(token, data, 'wrong.xlsx')).status, 415)
    const response = await upload(token, data, '../Review.' + ext.toUpperCase())
    const file = await response.json()
    assert.equal(response.status, 201, JSON.stringify(file))
    assert.equal(file.name, 'Review.' + ext.toUpperCase())
    assert.equal(file.pages.length, count)
    const files = await readdir(join(root, 'uploads', room.roomId, file.fileId))
    assert.deepEqual(files.sort(), file.pages.map(url => url.split('/').pop()))
    for (const page of file.pages) {
      const response = await http(page)
      assert.equal(response.headers.get('content-type'), 'image/png')
      assert.equal(Buffer.from(await response.arrayBuffer()).readUInt32BE(16), 1280)
    }
  }
})

// A self-contained two-page 16:9 PDF. Byte offsets are calculated from the ASCII objects.
function pdf() {
  let doc = '%PDF-1.4\n'
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>']
  for (const stream of [5, 6]) {
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 180] /Resources << >> /Contents ' + stream + ' 0 R >>')
  }
  for (const color of ['1 0 0', '0 0 1']) {
    const contents = color + ' rg 0 0 320 180 re f\n'
    objects.push('<< /Length ' + contents.length + ' >>\nstream\n' + contents + 'endstream')
  }
  const xref = ['0000000000 65535 f ']
  for (const object of objects) {
    xref.push(String(doc.length).padStart(10, '0') + ' 00000 n ')
    doc += (xref.length - 1) + ' 0 obj\n' + object + '\nendobj\n'
  }
  return doc + 'xref\n0 7\n' + xref.join('\n') + '\ntrailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + doc.length + '\n%%EOF\n'
}

test('presenter PDF upload, synchronized slides, forged events, revocation and clear', async t => {
  const { room, http, enter, upload } = await setup(t)
  const admin = await enter({ adminKey: room.adminKey })
  const guest = await enter()
  const { userId, token } = guest.joined
  assert.equal((await upload(token)).status, 403)
  assert.equal((await upload(admin.joined.token, 'wrong', 'fake.png')).status, 415)
  guest.send({ type: 'role:assign', userId, role: 'presenter' })
  await guest.next('error')
  admin.send({ type: 'role:assign', userId, role: 'presenter' })
  await guest.next('participants', e => e.participants[1].role === 'presenter')
  const response = await upload(token, pdf(), '../../slides.pdf')
  const file = await response.json()
  assert.equal(response.status, 201, JSON.stringify(file))
  assert.equal(file.name, 'slides.pdf')
  assert.equal(file.pages.length, 2)
  guest.send({ type: 'file:set', fileId: file.fileId })
  assert.deepEqual((await admin.next('monitor')).file, file)
  const pages = await Promise.all(file.pages.map(async url => {
    const res = await http(url)
    assert.equal(res.headers.get('content-type'), 'image/png')
    const bytes = Buffer.from(await res.arrayBuffer())
    assert.equal(bytes.readUInt32BE(16), 1280)
    return bytes
  }))
  assert.notDeepEqual(pages[0], pages[1])
  guest.send({ type: 'slide:change', page: 3 })
  await guest.next('error')
  guest.send({ type: 'slide:change', page: 2 })
  assert.equal((await admin.next('monitor')).page, 2)
  const late = await enter()
  assert.equal(late.joined.page, 2)
  assert.deepEqual(late.joined.file, file)
  admin.send({ type: 'role:assign', userId, role: 'participant' })
  await guest.next('participants', e => e.participants.length === 3 && e.participants[1].role === 'participant')
  assert.equal((await upload(token)).status, 403)
  guest.send({ type: 'slide:change', page: 1, role: 'presenter', adminKey: room.adminKey })
  await guest.next('error')
  guest.send({ type: 'file:set', fileId: null })
  await guest.next('error')
  const fresh = await enter()
  assert.equal(fresh.joined.page, 2)
  assert.deepEqual(fresh.joined.file, file)
  const picture = await (await upload(admin.joined.token)).json()
  admin.send({ type: 'file:set', fileId: picture.fileId })
  assert.equal((await admin.next('monitor')).page, 1)
  assert.equal((await http(file.pages[0])).status, 404)
  assert.deepEqual(Buffer.from(await (await http(picture.pages[0])).arrayBuffer()), image)
  admin.send({ type: 'file:set', fileId: null })
  assert.deepEqual(await admin.next('monitor'), { type: 'monitor', file: null, page: 1 })
  assert.equal((await http(picture.pages[0])).status, 404)
})

test('moderation requires admin and broadcasts role changes to everyone', async t => {
  const { enter, room } = await setup(t)
  const admin = await enter({ adminKey: room.adminKey })
  const guest = await enter()
  const userId = guest.joined.userId
  const target = admin.joined.userId
  admin.send({ type: 'kick', userId: target })
  assert.equal((await admin.next('error')).message, 'Invalid participant.')
  for (const role of ['presenter', 'participant']) {
    admin.send({ type: 'role:assign', userId, role })
    for (const client of [admin, guest]) {
      await client.next('participants', e => e.participants.some(p => p.userId === userId && p.role === role))
    }
    for (const type of ['kick', 'role:assign']) {
      guest.send({ type, userId: target, role: 'participant' })
      assert.equal((await guest.next('error')).message, 'Admin access required.')
    }
  }
})

test('room tickets sync, enforce permissions and reject stale edits', async t => {
  const { room, enter, createRoom } = await setup(t)
  const admin = await enter({ adminKey: room.adminKey })
  const author = await enter()
  const assignee = await enter()
  const other = await createRoom()
  const stranger = await enter({ roomId: other.roomId })

  author.send({ type: 'ticket:create', title: 'Discuss demo', description: '', assigneeId: stranger.joined.userId })
  await author.next('ticket:error')
  author.send({ type: 'ticket:create', title: 'Discuss demo', description: 'Prepare slides', assigneeId: assignee.joined.userId })
  const { ticket } = await admin.next('ticket:saved')
  assert.equal(ticket.author.userId, author.joined.userId)
  assert.equal(ticket.assignee.userId, assignee.joined.userId)
  assert.equal(ticket.status, 'open')
  const late = await enter()
  assert.deepEqual(late.joined.tickets, [ticket])
  assert.deepEqual(stranger.joined.tickets, [])
  stranger.send({ type: 'ticket:update', id: ticket.id, revision: ticket.revision, status: 'done' })
  await stranger.next('ticket:error')
  late.send({ type: 'ticket:update', id: ticket.id, revision: ticket.revision, status: 'done' })
  await late.next('ticket:error')

  assignee.send({ type: 'ticket:delete', id: ticket.id, revision: ticket.revision })
  await assignee.next('ticket:error')
  assignee.send({ type: 'ticket:update', id: ticket.id, revision: ticket.revision, status: 'in-progress', title: 'Changed' })
  const update = await admin.next('ticket:saved')
  assert.equal(update.ticket.status, 'in-progress')
  assert.equal(update.ticket.title, ticket.title)
  author.send({ type: 'ticket:delete', id: ticket.id, revision: ticket.revision })
  await author.next('ticket:error')
  admin.send({ type: 'ticket:delete', id: ticket.id, revision: update.ticket.revision })
  assert.equal((await assignee.next('ticket:removed')).id, ticket.id)
  assert.deepEqual((await enter()).joined.tickets, [])
})
