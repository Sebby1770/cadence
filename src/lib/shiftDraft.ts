import { isMatch } from 'date-fns'
import type { Employee, LeaveRequest, Shift } from '@/data/types'
import { addDays, iso, parseISO, weekDates } from './dates'
import { shiftHours, shiftsOverlap } from './staffing'
import { formatHours } from './utils'

export function draftIssue(shift: Shift, shifts: Shift[], leaves: LeaveRequest[]) {
  const { date, start, end, breakMin = 0, employeeId } = shift
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isMatch(date, 'yyyy-MM-dd')) return 'Choose a valid shift date.'
  if (![start, end].every(Number.isInteger) || start < 0 || start >= 1440 || end <= start || end - start >= 1440) {
    return 'Enter different start and end times less than 24 hours apart.'
  }
  if (!Number.isInteger(breakMin) || breakMin < 0 || breakMin >= end - start) return 'The unpaid break must be shorter than the shift.'
  if ((shift.note?.length ?? 0) > 500) return 'Keep the note within 500 characters.'
  if (!employeeId) return null
  if (shifts.some((s) => shiftsOverlap(s, shift))) return 'Already booked during this shift.'
  const last = end > 1440 ? iso(addDays(parseISO(date), 1)) : date
  if (leaves.some((l) => l.employeeId === employeeId && l.status === 'approved' && l.start <= last && l.end >= date)) {
    return 'On approved leave during this shift.'
  }
  return null
}

/** Availability is a preference. Only overlapping bookings and approved leave block assignments. */
export function assignmentOptions(shift: Shift, employees: Employee[], shifts: Shift[], leaves: LeaveRequest[]) {
  if (draftIssue({ ...shift, employeeId: null }, [], [])) return []
  const date = parseISO(shift.date)
  const week = weekDates(date)
  const hours = new Map<string, number>()
  const byEmployee = new Map<string, Shift[]>()
  for (const s of shifts) {
    if (!s.employeeId || shift.id === s.id) continue
    if (week.includes(s.date)) hours.set(s.employeeId, (hours.get(s.employeeId) ?? 0) + shiftHours(s))
    const list = byEmployee.get(s.employeeId) ?? []
    list.push(s)
    byEmployee.set(s.employeeId, list)
  }
  return employees.map((employee) => {
    const { id, availability } = employee
    const issue = draftIssue({ ...shift, employeeId: id }, byEmployee.get(id) ?? [], leaves)
    const projected = (hours.get(id) ?? 0) + shiftHours(shift)
    const warnings: string[] = []
    const outside = (day: Date, start: number, end: number) => {
      const span = availability.windows[day.getDay()]
      return availability.unavailableDates.includes(iso(day)) || span === null || (span && (start < span[0] || end > span[1]))
    }
    if (availability.vacationMode || outside(date, shift.start, Math.min(1440, shift.end))
      || (shift.end > 1440 && outside(addDays(date, 1), 0, shift.end - 1440))) warnings.push('Outside availability')
    if (projected > availability.max) warnings.push(`${formatHours(projected - availability.max)} above weekly limit`)
    const rank = (issue ? 16 : 0) + (warnings.length ? 8 : 0) + (employee.positionId === shift.positionId ? 0 : 4)
      + (employee.homeLocationId === shift.locationId ? 0 : 2) + (projected > availability.preferred ? 1 : 0)
    return { employee, issue, warnings, projected, rank }
  }).sort((a, b) => a.rank - b.rank || a.projected - b.projected || a.employee.name.localeCompare(b.employee.name))
}
