import { isMatch } from 'date-fns'
import type { AppNotification, AuditEntry, Employee, LeaveRequest, Shift, SwapRequest } from '@/data/types'
import { parseISO, weekDates } from './dates'
import { coverageIndex } from './coverage'
import { hasShiftStarted } from './pickup'
import { isScheduled } from '@/data/selectors'

export type LeaveInput = Pick<LeaveRequest, 'type' | 'start' | 'end' | 'reason'>
export interface Release { shift: Shift; cover: string | null }
export type LeaveDecision = { action: 'approve' | 'decline' | 'withdraw'; request: LeaveRequest; releases: Release[] }
export type LeaveCommand = { action: 'request'; input: LeaveInput } | LeaveDecision
export interface LeaveReceipt {
  request: LeaveRequest
  shifts: Shift[]
  swaps: SwapRequest[]
  audit: AuditEntry[]
  notifications: AppNotification[]
}
export const leaveTitles = { request: 'Leave requested', approve: 'Leave approved', decline: 'Leave declined', withdraw: 'Request withdrawn' }
export const changed = 'The request or roster changed. Reopen the request to review the latest shifts.'
export const calendarDays = (start: string, end: string) => Math.max(0, (Date.parse(end) - Date.parse(start)) / 86400000 + 1) || 0
export const activeLeave = (l: LeaveRequest) => l.status === 'pending' || l.status === 'approved'
export const includesDay = (l: Pick<LeaveInput, 'start' | 'end'>, date: string) => l.start <= date && date <= l.end

export function leaveIssue(input: LeaveInput, employee: string, leaves: LeaveRequest[], today: string) {
  if (![input.start, input.end].every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && isMatch(day, 'yyyy-MM-dd'))) return 'Choose valid start and end dates.'
  if (input.start < today) return 'Start today or later.'
  if (input.end < input.start) return 'End the request on or after the start date.'
  if (!['annual','sick','personal','study','other'].includes(input.type)) return 'Select a leave type.'
  if (input.reason.length > 500) return 'Keep the note to 500 characters.'
  if (leaves.some((l) => l.employeeId === employee && activeLeave(l) && input.start <= l.end && input.end >= l.start)) {
    return 'These dates overlap a pending or approved request.'
  }
  return null
}

export function affectedShifts(request: Pick<LeaveRequest, 'employeeId' | 'start' | 'end'>, shifts: Shift[], now: Date) {
  const start = Date.parse(request.start)
  return shifts.filter((s) => s.employeeId === request.employeeId && s.date <= request.end &&
    Date.parse(s.date) + s.end * 60000 > start && !hasShiftStarted(s, now))
    .sort((a,b) => a.date.localeCompare(b.date) || a.start - b.start || a.id.localeCompare(b.id))
}

// Reserve bookings across all sites and keep each week's paid-hour cap separate.
export function coverOptions(request: LeaveRequest, employees: Employee[], shifts: Shift[], leaves: LeaveRequest[]) {
  const indices = new Map<string, ReturnType<typeof coverageIndex>>()
  const available = employees.filter((e) => e.id !== request.employeeId)
  const protectedDays = leaves.filter(activeLeave).map((l) => ({ ...l, status: 'approved' as const }))
  const mondayOf = (s: Shift) => weekDates(parseISO(s.date))[0]
  return (shift: Shift, releases: Release[]) => {
    if (!isScheduled(shift)) return []
    const monday = mondayOf(shift)
    let index = indices.get(monday)
    if (!index) {
      index = coverageIndex({ monday, employees: available, leaves: protectedDays, shifts })
      indices.set(monday, index)
    }
    const plan = releases.flatMap((r) => r.cover ? [{ shift: r.shift, employeeId: r.cover }] : [])
    return index.options(shift, 'fit', plan).people
  }
}

export function suggestCover(releases: Release[], options: ReturnType<typeof coverOptions>) {
  const next = releases.map(({ shift }) => ({ shift, cover: null } as Release))
  const order = next.map((row) => ({ row, count: options(row.shift, []).length })).sort((a,b) => a.count - b.count)
  for (const { row, count } of order) if (count) row.cover = options(row.shift, next)[0]?.employee.id ?? null
  return next
}

export function decisionIssue(command: LeaveDecision, actor: string, manager: boolean, employees: Employee[], shifts: Shift[], leaves: LeaveRequest[], now: Date) {
  const { action, request, releases } = command
  const current = leaves.find((l) => l.id === request.id)
  if (!current || current.status !== 'pending' || current.employeeId !== request.employeeId || current.start !== request.start ||
    current.end !== request.end || current.type !== request.type || current.reason !== request.reason) return changed
  if (action === 'withdraw') return actor === current.employeeId ? null : 'Only the requester can withdraw this request.'
  if (actor === current.employeeId || !manager) return 'Another manager must review this request.'
  if (action === 'decline') return null
  if (leaves.some((l) => l.employeeId === current.employeeId && l.status === 'approved' && l.start <= current.end && l.end >= current.start)) return changed
  const affected = affectedShifts(current, shifts, now)
  if (affected.length !== releases.length || new Set(releases.map((r) => r.shift.id)).size !== affected.length) return changed
  const options = coverOptions(current, employees, shifts, leaves)
  for (const s of affected) {
    const r = releases.find((item) => item.shift.id === s.id)
    if (!r || r.shift.updatedAt !== s.updatedAt || r.shift.status !== s.status || r.shift.date !== s.date ||
      r.shift.start !== s.start || r.shift.end !== s.end || r.shift.locationId !== s.locationId || r.shift.positionId !== s.positionId) return changed
    if (r.cover !== null && !options(s, releases).some((p) => p.employee.id === r.cover)) return changed
  }
  return null
}

export function demoLeave(command: LeaveCommand, companyId: string, actorId: string, swaps: SwapRequest[], uid: (prefix: string) => string): LeaveReceipt {
  const createdAt = new Date().toISOString()
  const request: LeaveRequest = command.action === 'request'
    ? { ...command.input, reason: command.input.reason.trim(), employeeId: actorId, id: uid('lr'), createdAt, status: 'pending', days: calendarDays(command.input.start, command.input.end) }
    : { ...command.request, status: command.action === 'approve' ? 'approved' : command.action === 'withdraw' ? 'withdrawn' : 'declined' }
  const shifts: Shift[] = command.action === 'approve' ? command.releases.map(({ shift, cover }) => ({
    ...shift, employeeId: cover, status: shift.status === 'draft' ? 'draft' : cover ? 'published' : 'open', updatedAt: uid('revision'),
  })) : []
  const closed = swaps.filter((s) => s.status === 'pending' && shifts.some((shift) => shift.id === s.shiftId))
    .map((s) => ({ ...s, status: 'declined' as const }))
  const title = leaveTitles[command.action]
  const summary = title + ' · ' + request.start + ' – ' + request.end + (shifts.length ? ' · ' + shifts.length + (shifts.length === 1 ? ' roster change' : ' roster changes') : '')
  return {
    request, shifts, swaps: closed,
    audit: [{ id: uid('au'), actorId, companyId, entity: 'leave', entityId: request.id, createdAt, summary,
      action: command.action === 'request' ? 'leave.request' : 'leave.resolve' }],
    notifications: [{ id: uid('n'), actorId, title, body: summary, createdAt, kind: 'leave', read: false }],
  }
}
