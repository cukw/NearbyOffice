import { TICKET_STATUS } from '../../../server/static/tickets'

export const TICKET_LABELS = {
  [TICKET_STATUS.open]: 'Open',
  [TICKET_STATUS.active]: 'In progress',
  [TICKET_STATUS.done]: 'Done',
} as const
