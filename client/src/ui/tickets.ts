import {
  canManageTicket, canUpdateTicket, TICKET_EVENT, TICKET_LIMITS, TICKET_STATUS,
  type Ticket, type TicketServerEvent,
} from '../../../server/static/tickets'
import { TICKET_LABELS } from '../static/tickets'
import type { Participant } from '../types'
import { button, byId } from './panels'

export function setupTickets(send: (event: object) => void) {
  const dialog = byId<HTMLDialogElement>('tickets')
  const form = byId<HTMLFormElement>('ticket-form')
  const list = byId('ticket-list')
  const title = byId<HTMLInputElement>('ticket-title')
  const description = byId<HTMLTextAreaElement>('ticket-description')
  const assignee = byId<HTMLSelectElement>('ticket-assignee')
  const status = byId<HTMLSelectElement>('ticket-status')
  const notice = byId('ticket-notice')
  const save = button('ticket-save')
  const remove = button('ticket-delete')
  const newTicket = button('ticket-new')
  const tickets = new Map<number, Ticket>()
  let people: Participant[] = []
  let self = ''
  let editing: Ticket | undefined
  let pending = false, dirty = false

  title.maxLength = TICKET_LIMITS.title
  description.maxLength = TICKET_LIMITS.description
  status.replaceChildren(...Object.entries(TICKET_LABELS).map(([value, label]) => new Option(label, value)))
  const actor = () => people.find(person => person.userId === self)

  function refreshAssignees(value = assignee.value) {
    const options = [new Option('Unassigned', ''), ...people.map(p => new Option(p.name, p.userId))]
    const gone = editing?.assignee
    if (gone && !people.some(p => p.userId === gone.userId)) options.push(new Option(gone.name + ' (left)', gone.userId))
    assignee.replaceChildren(...options)
    assignee.value = options.some(option => option.value === value) ? value : ''
  }

  function controls() {
    const manage = !editing || canManageTicket(actor(), editing)
    const writable = !editing || canUpdateTicket(actor(), editing)
    title.readOnly = description.readOnly = !manage || pending
    assignee.disabled = !manage || pending
    status.disabled = !editing || !writable || pending
    save.hidden = !writable
    save.disabled = pending || (!editing && tickets.size >= TICKET_LIMITS.count)
    remove.hidden = !editing || !manage
    remove.disabled = newTicket.disabled = pending
  }

  function renderList() {
    const openCount = [...tickets.values()].filter(t => t.status !== TICKET_STATUS.done).length
    byId('ticket-count').textContent = String(openCount)
    const rows = [...tickets.values()].reverse().map(ticket => {
      const row = document.createElement('li')
      const choice = document.createElement('button')
      choice.type = 'button'
      const summary = document.createElement('strong')
      const metadata = document.createElement('small')
      summary.textContent = '#' + ticket.id + ' ' + ticket.title
      metadata.textContent = TICKET_LABELS[ticket.status] + ' · ' + (ticket.assignee?.name ?? 'Unassigned')
      choice.append(summary, metadata)
      choice.onclick = () => { if (!pending) select(ticket) }
      row.append(choice)
      return row
    })
    list.replaceChildren(...rows)
    byId('ticket-empty').hidden = rows.length > 0
    controls()
  }

  function select(ticket?: Ticket) {
    editing = ticket
    form.reset()
    notice.textContent = ''
    dirty = false
    byId('ticket-heading').textContent = ticket ? 'Ticket #' + ticket.id : 'New ticket'
    byId('ticket-author').textContent = ticket ? 'Created by ' + ticket.author.name : ''
    title.value = ticket?.title ?? ''
    description.value = ticket?.description ?? ''
    status.value = ticket?.status ?? TICKET_STATUS.open
    refreshAssignees(ticket?.assignee?.userId ?? '')
    save.textContent = ticket ? 'Save' : 'Create'
    controls()
  }

  form.oninput = () => { dirty = true }
  form.onsubmit = event => {
    event.preventDefault()
    const person = actor()
    if (pending || !person || (editing && !canUpdateTicket(person, editing))) return
    pending = true
    notice.textContent = 'Saving…'
    controls()
    send(editing ? {
      type: TICKET_EVENT.update, id: editing.id, revision: editing.revision,
      status: status.value, title: title.value, description: description.value, assigneeId: assignee.value || null,
    } : {
      type: TICKET_EVENT.create, title: title.value, description: description.value, assigneeId: assignee.value || null,
    })
  }
  remove.onclick = () => {
    if (!editing || pending || !canManageTicket(actor(), editing) || !window.confirm('Delete this ticket?')) return
    pending = true
    notice.textContent = 'Deleting…'
    controls()
    send({ type: TICKET_EVENT.delete, id: editing.id, revision: editing.revision })
  }
  newTicket.onclick = () => { select(); title.focus() }
  button('tickets-open').onclick = () => dialog.showModal()
  button('tickets-close').onclick = () => dialog.close()

  return {
    join(id: string, initial: Ticket[]) {
      self = id
      tickets.clear()
      for (const ticket of initial) tickets.set(ticket.id, ticket)
      select()
      renderList()
    },
    roster(members: Participant[]) {
      const changed = people.length !== members.length || members.some((person, i) =>
        person.userId !== people[i]?.userId || person.role !== people[i]?.role)
      people = members
      if (changed) refreshAssignees()
      controls()
    },
    receive(event: TicketServerEvent) {
      if (event.type === TICKET_EVENT.error) {
        pending = false
        notice.textContent = event.message
        if (!dialog.open) dialog.showModal()
        controls()
        return
      }
      if (event.type === TICKET_EVENT.saved) tickets.set(event.ticket.id, event.ticket)
      else tickets.delete(event.id)
      if (event.actorId === self) {
        pending = false
        select(event.type === TICKET_EVENT.saved ? event.ticket : undefined)
      } else if (event.type === TICKET_EVENT.saved && editing?.id === event.ticket.id) {
        if (dirty || pending) notice.textContent = 'This ticket changed. Reopen it to load the latest version.'
        else select(event.ticket)
      } else if (event.type === TICKET_EVENT.removed && editing?.id === event.id) {
        select()
        notice.textContent = 'This ticket was deleted.'
      }
      renderList()
    },
    close() { dialog.close() },
  }
}
