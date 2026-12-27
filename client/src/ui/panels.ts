import { ROOM_LIMITS, ROOM_LINK, ROLES, ROUTES } from '../../../server/static/room'
import { UPLOAD } from '../../../server/static/presentation'
import type { Participant } from '../types'
import { portrait } from './avatar'
import { icon } from './icons'

export const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const button = (id: string) => byId<HTMLButtonElement>(id)
const dialog = byId<HTMLDialogElement>('dialog')
const body = byId('dialog-body')
const setup = byId('setup')
const people = byId('people')
const mobile = window.matchMedia('(max-width: 850px)')

function showDialog(title: string, content: string) {
  // Only static templates go through innerHTML. User-supplied names use textContent.
  byId('dialog-title').textContent = title
  body.innerHTML = content
  dialog.showModal()
}
button('dismiss').onclick = () => dialog.close()
button('help').onclick = () => showDialog('Room controls', `
  <p>Create a room and share its link with your team. Anyone with the link can join.</p>
  <p>Move your mouse over the room or drag with one finger to look around. Others can see your head turn. Use Center view to face the table or Overview to see the whole room.</p>
  <p>The first ${ROOM_LIMITS.voiceSeats} seats have voice chat. If microphone access is blocked, you can still listen.</p>
  <p>Admins can choose presenters from the participant list. Both can present Word, PowerPoint, Excel, OpenDocument, PDF, PNG or JPEG files up to ${UPLOAD.maxMiB} MB and ${UPLOAD.maxPages} pages.</p>
  <p>Use Share screen to show a tab, window or display without system audio. Stop sharing to return to the same slide.</p>
  <p>Click the wall screen, slide number or live label to enlarge the presentation. Zoom in and drag to read the details. Only your view changes.</p>
  <dl><dt>Push to talk</dt><dd>Hold Space</dd><dt>Change slide</dt><dd>← &nbsp; →</dd><dt>Zoom</dt><dd>Scroll</dd></dl>`)

export function cameraControls(live: boolean, firstPerson: boolean) {
  byId('camera-tools').hidden = !live
  button('recenter').hidden = !firstPerson
  const toggle = button('view-mode')
  toggle.title = firstPerson ? 'Room overview' : 'First person'
  toggle.setAttribute('aria-label', toggle.title)
  toggle.innerHTML = icon(firstPerson ? 'cube' : 'eye') + '<span>' + (firstPerson ? 'Overview' : 'First person') + '</span>'
}

let toastTimer = 0
export function toast(message: string) {
  const node = byId('toast')
  node.textContent = message
  node.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => node.hidden = true, 3500)
}

export function joinByLink() {
  showDialog('Join a room', `<form id="by-link"><label for="link">Room link</label>
    <input id="link" type="text" required placeholder="Paste a room link" autocomplete="off"/>
    <p role="alert" hidden></p><button class="primary">Continue ${icon('arrow')}</button></form>`)
  const field = byId<HTMLInputElement>('link')
  field.focus()
  byId('by-link').onsubmit = async event => {
    event.preventDefault()
    const error = body.querySelector('p')!
    const submit = body.querySelector('button')!
    submit.disabled = true
    try {
      const url = new URL(field.value.trim(), location.origin)
      const path = ROOM_LINK.exec(url.pathname)
      if (!path || url.origin !== location.origin) throw new Error('Paste a room link from this Co-op server.')
      const response = await fetch(ROUTES.rooms + '/' + path[1], { signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw new Error('This room no longer exists.')
      if (dialog.open && field.isConnected) location.assign(ROUTES.room + '/' + path[1])
    } catch (cause) {
      error.hidden = false
      error.textContent = cause instanceof Error ? cause.message : 'Check the link and try again.'
      submit.disabled = false
    }
  }
}

export async function copyLink() {
  const link = location.origin + location.pathname
  try {
    await navigator.clipboard.writeText(link)
    toast('Invite link copied')
  } catch {
    showDialog('Invite your team', '<label for="invite-link">Copy this room link</label><input id="invite-link" readonly />')
    const input = byId<HTMLInputElement>('invite-link')
    input.value = link
    input.select()
  }
}

function togglePeople(open: boolean) {
  people.hidden = !open
  button('people-toggle').setAttribute('aria-expanded', String(open))
  if (open && mobile.matches && document.body.classList.contains('live')) toggleSetup(false)
}
function toggleSetup(open: boolean) {
  setup.hidden = !open
  button('edit-avatar').setAttribute('aria-expanded', String(open))
  if (open && mobile.matches) togglePeople(false)
}

button('people-toggle').onclick = () => togglePeople(Boolean(people.hidden))
button('hide-people').onclick = () => togglePeople(false)
button('edit-avatar').onclick = () => toggleSetup(Boolean(setup.hidden))
button('close-setup').onclick = () => toggleSetup(false)

export function meetingMode(live: boolean) {
  document.body.classList.toggle('live', live)
  for (const id of ['meeting', 'tickets-open', 'status', 'edit-avatar', 'close-setup', 'people-toggle']) byId(id).hidden = !live
  for (const id of ['identity', 'enter-group', 'preview-caption']) byId(id).hidden = live
  setup.querySelector('h1')!.textContent = live ? 'Your avatar' : 'Take a seat'
  button('copy').querySelector('span')!.textContent = live ? 'Copy invite link' : 'Join with link'
  button('copy').setAttribute('aria-label', live ? 'Copy invite link' : 'Join with link')
  button('copy').onclick = live ? copyLink : joinByLink
  togglePeople(live && !mobile.matches)
  toggleSetup(!live)
  if (!live) {
    dialog.close()
    byId('audio-note').hidden = true
    byId('roster').replaceChildren()
  }
}

function manage(person: Participant, send: (event: object) => void) {
  const { name, userId, role } = person
  showDialog(name, `<button id="promote" class="secondary">${role === ROLES.presenter ? 'Revoke presenter' : 'Make presenter'}</button>
    <button id="kick" class="danger">Remove from room</button>`)
  button('promote').onclick = () => {
    send({ type: 'role:assign', userId, role: role === ROLES.presenter ? ROLES.participant : ROLES.presenter })
    dialog.close()
  }
  button('kick').onclick = () => {
    showDialog('Remove participant?', '<p></p><button id="confirm" class="danger">Remove</button>')
    body.querySelector('p')!.textContent = 'Remove ' + name + ' from this room?'
    button('confirm').onclick = () => { send({ type: 'kick', userId }); dialog.close() }
  }
}

export function roster(people: Participant[], self: string, send: (event: object) => void) {
  const list = byId('roster')
  const isAdmin = people.some(p => p.userId === self && p.role === ROLES.admin)
  byId('count').textContent = String(people.length)
  const focus = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.member : undefined
  list.replaceChildren(...people.map(person => {
    const item = document.createElement('li')
    const { userId, mic, role, seat, observer } = person
    item.id = 'member-' + userId
    const state = seat >= ROOM_LIMITS.voiceSeats ? 'No audio' : observer ? 'Listening' : mic ? 'Mic on' : 'Muted'
    item.innerHTML = `<div class="avatar">${portrait(person.profile)}</div><div class="person"><strong></strong><small>${role}${observer || seat >= ROOM_LIMITS.voiceSeats ? ' · ' + state : ''}</small></div>
      <span class="mic-state" aria-label="${state}" title="${state}">${icon(mic ? 'mic' : 'micOff')}</span>`
    item.querySelector('strong')!.textContent = person.name + (userId === self ? ' (you)' : '')
    if (isAdmin && userId !== self) {
      const actions = document.createElement('button')
      actions.className = 'icon-button'
      actions.innerHTML = icon('more')
      actions.dataset.member = userId
      actions.setAttribute('aria-label', 'Manage ' + person.name)
      actions.onclick = () => manage(person, send)
      item.append(actions)
    }
    return item
  }))
  if (focus) document.querySelector<HTMLElement>('[data-member="' + focus + '"]')?.focus()
}
