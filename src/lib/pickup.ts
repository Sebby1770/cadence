import type { AppNotification, AuditEntry, LeaveRequest, Shift } from '@/data/types'
import { overlapMinutes } from './staffing'

export const pickupMessages = {
  unavailable: 'This shift is no longer open.',
  started: 'This shift has already started.',
  leave: 'This shift overlaps approved leave.',
  conflict: 'This employee is already scheduled during this shift.',
  employee: 'The employee profile is unavailable in this workspace.',
  stale: 'This request has already changed. Check its current status.',
  reviewer: 'A workspace manager or admin must review this request.',
} as const

export function hasShiftStarted(shift: Pick<Shift, 'date' | 'start'>, now = new Date()): boolean {
  // The schedule stores local calendar dates and wall-clock minutes. Comparing
  // those fields also keeps the browser consistent with the database on DST days.
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const minutesIntoDay = now.getHours() * 60 + now.getMinutes()
  return Date.parse(shift.date) + shift.start * 60_000 <= today + minutesIntoDay * 60_000
}

export function onLeave(shift: Shift, employeeId: string, leaves: LeaveRequest[]) {
  return leaves.some((l) => l.employeeId === employeeId && l.status === 'approved' && l.end >= shift.date
    && Date.parse(l.start) < Date.parse(shift.date) + shift.end * 60000)
}

function timingIssue(shift: Shift, shifts: Shift[], employeeId: string, now: Date, leaves: LeaveRequest[]): string | null {
  if (hasShiftStarted(shift, now)) return pickupMessages.started
  if (onLeave(shift, employeeId, leaves)) return pickupMessages.leave
  const conflict = shifts.some((other) =>
    other.id !== shift.id && other.employeeId === employeeId && overlapMinutes(shift, other) > 0,
  )
  return conflict ? pickupMessages.conflict : null
}

export function pickupIssue(shift: Shift | undefined, shifts: Shift[], employeeId: string, now = new Date(), leaves: LeaveRequest[] = []): string | null {
  if (!shift || shift.status !== 'open' || shift.employeeId !== null) return pickupMessages.unavailable
  return timingIssue(shift, shifts, employeeId, now, leaves)
}

export type PickupAction = 'request' | 'approve' | 'decline'

export function reviewIssue(shift: Shift | undefined, shifts: Shift[], employeeId: string, approve: boolean, now = new Date(), leaves: LeaveRequest[] = []): string | null {
  if (!shift || shift.status !== 'pending' || shift.employeeId !== employeeId) return pickupMessages.stale
  return approve ? timingIssue(shift, shifts, employeeId, now, leaves) : null
}

export interface PickupResult {
  shift?: Shift
  issue?: string
  notification?: AppNotification
  audit?: AuditEntry
}
