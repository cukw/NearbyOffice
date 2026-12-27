import {
  canManageTicket, canUpdateTicket, TICKET_EVENT, TICKET_LIMITS, TICKET_STATUS,
  type Ticket, type TicketActor, type TicketServerEvent, type TicketStatus,
} from './static/tickets.js'

function readText(value: unknown, limit: number) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length <= limit ? trimmed : undefined
}

function statusOf(value: unknown): TicketStatus | undefined {
  return Object.values(TICKET_STATUS).find(status => status === value)
}

export class TicketBoard {
  private readonly tickets = new Map<number, Ticket>()
  private nextId = 1

  snapshot() { return [...this.tickets.values()] }

  apply(actor: TicketActor, message: Record<string, unknown>, member: (id: string) => TicketActor | undefined): TicketServerEvent {
    const fail = (message: string): TicketServerEvent => ({ type: TICKET_EVENT.error, message })
    const { id, type } = message
    const creating = type === TICKET_EVENT.create
    const current = typeof id === 'number' ? this.tickets.get(id) : undefined
    if (!creating) {
      if (!current) return fail('Ticket no longer exists.')
      if (!canUpdateTicket(actor, current)) return fail('You cannot edit this ticket.')
      if (type === TICKET_EVENT.delete && !canManageTicket(actor, current)) return fail('You cannot delete this ticket.')
      if (current.revision !== message.revision) return fail('This ticket changed. Reopen it before saving.')
      if (type === TICKET_EVENT.delete) {
        this.tickets.delete(current.id)
        return { type: TICKET_EVENT.removed, id: current.id, actorId: actor.userId }
      }
    } else if (this.tickets.size >= TICKET_LIMITS.count) return fail('This room has reached its ticket limit.')

    const status = creating ? TICKET_STATUS.open : statusOf(message.status)
    if (!status) return fail('Choose a valid status.')
    let ticket: Ticket
    if (!creating && current && !canManageTicket(actor, current)) {
      ticket = { ...current, revision: current.revision + 1, status }
    } else {
      const title = readText(message.title, TICKET_LIMITS.title)
      const description = readText(message.description, TICKET_LIMITS.description)
      if (!title || description === undefined) return fail('Check the ticket title and description length.')
      const { assigneeId } = message
      const assignee = typeof assigneeId === 'string' ? member(assigneeId) : undefined
      const unchanged = typeof assigneeId === 'string' && assigneeId === current?.assignee?.userId
      if (!assignee && assigneeId !== null && !unchanged) {
        return fail('Select a participant in this room.')
      }
      ticket = {
        id: current?.id ?? this.nextId++, revision: (current?.revision ?? 0) + 1, title, description, status,
        author: current?.author ?? { userId: actor.userId, name: actor.name },
        assignee: assignee ? { userId: assignee.userId, name: assignee.name }
          : assigneeId === null ? null : current?.assignee ?? null,
      }
    }
    this.tickets.set(ticket.id, ticket)
    return { type: TICKET_EVENT.saved, ticket, actorId: actor.userId }
  }
}
