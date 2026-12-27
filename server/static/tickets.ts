import { ROLES, type Role } from './room.js'

export const TICKET_LIMITS = { count: 100, title: 100, description: 1200 } as const
export const TICKET_STATUS = { open: 'open', active: 'in-progress', done: 'done' } as const
export type TicketStatus = typeof TICKET_STATUS[keyof typeof TICKET_STATUS]
export const TICKET_EVENT = {
  create: 'ticket:create',
  update: 'ticket:update',
  delete: 'ticket:delete',
  saved: 'ticket:saved',
  removed: 'ticket:removed',
  error: 'ticket:error',
} as const

export interface Ticket {
  id: number
  revision: number
  title: string
  description: string
  status: TicketStatus
  author: { userId: string; name: string }
  assignee: { userId: string; name: string } | null
}

export type TicketActor = { userId: string; name: string; role: Role }

export function canManageTicket(actor: TicketActor | undefined, ticket: Ticket) {
  return !!actor && (actor.role === ROLES.admin || actor.userId === ticket.author.userId)
}

export function canUpdateTicket(actor: TicketActor | undefined, ticket: Ticket) {
  return canManageTicket(actor, ticket) || (!!actor && actor.userId === ticket.assignee?.userId)
}

export type TicketServerEvent =
  | { type: typeof TICKET_EVENT.saved; ticket: Ticket; actorId: string }
  | { type: typeof TICKET_EVENT.removed; id: number; actorId: string }
  | { type: typeof TICKET_EVENT.error; message: string }
