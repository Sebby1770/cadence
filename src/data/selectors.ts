import { format } from 'date-fns'
import { shiftTime } from '@/lib/dates'
import { EMPLOYEES, refDepartment, refEmployee, refLocation, refPosition } from './mock'
import type { Employee, Shift, WorkStatus } from './types'

export const getEmployee = (id: string | null | undefined) => refEmployee(id)
export const getPosition = (id: string) => refPosition(id)
export const getDepartment = (id: string) => refDepartment(id)
export const getLocation = (id: string) => refLocation(id)

export const positionName = (id: string) => refPosition(id)?.name ?? 'Team member'
export const locationName = (id: string) => refLocation(id)?.name ?? 'Unknown'
export const locationShort = (id: string) => refLocation(id)?.short ?? '—'
export const departmentName = (id: string) => refDepartment(id)?.name ?? 'Team'

export const departmentKey = (id: string) => refDepartment(id)?.key ?? 'floor'

/** Minutes of paid time in a shift (net of unpaid break). */
export function shiftDuration(shift: Shift) {
  return shift.end - shift.start - (shift.breakMin ?? 0)
}

export function shiftHours(shift: Shift) {
  return shiftDuration(shift) / 60
}

/** Drafts and pickup requests do not count towards assigned hours or pay. */
export function isScheduled(shift: Shift) {
  return !!shift.employeeId && (shift.status === 'published' || shift.status === 'confirmed' || shift.status === 'swap')
}

/** Estimated gross pay for a shift, at the position rate. */
export function shiftPay(shift: Shift) {
  const rate = refPosition(shift.positionId)?.rate ?? 18
  return shiftHours(shift) * rate
}

export type TimeBlock = 'morning' | 'afternoon' | 'evening' | 'night'

export function timeBlock(shift: Shift): TimeBlock {
  const h = Math.floor(shift.start / 60) % 24
  if (h >= 5 && h < 12) return 'morning'
  if (h >= 12 && h < 17) return 'afternoon'
  if (h >= 17 && h < 22) return 'evening'
  return 'night'
}

export const isoOf = (d: Date) => format(d, 'yyyy-MM-dd')

export function shiftsOn(shifts: Shift[], dateStr: string) {
  return shifts.filter((s) => s.date === dateStr)
}

export function shiftsForEmployee(shifts: Shift[], employeeId: string) {
  return shifts
    .filter((s) => s.employeeId === employeeId && isScheduled(s))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)
}

export function openShifts(shifts: Shift[], now = new Date()) {
  return shifts.filter((s) => s.status === 'open' && !s.employeeId && shiftTime(s, s.start) > now.getTime())
}

/** Includes a shift in progress, even when it started the previous day. */
export function nextShift(shifts: Shift[], employeeId: string, now = new Date()) {
  return upcomingShifts(shifts, employeeId, now, 1)[0]
}

export function upcomingShifts(shifts: Shift[], employeeId: string, now = new Date(), limit = 6) {
  return shiftsForEmployee(shifts, employeeId)
    .filter((s) => shiftTime(s, s.end) > now.getTime())
    .slice(0, limit)
}

export function pastShifts(shifts: Shift[], employeeId: string, now = new Date()) {
  return shiftsForEmployee(shifts, employeeId).filter((s) => shiftTime(s, s.end) <= now.getTime())
}

/** Sum of this-ISO-week scheduled hours for an employee. */
export function weeklyHours(shifts: Shift[], employeeId: string, weekDates: string[]) {
  return shifts
    .filter((s) => s.employeeId === employeeId && isScheduled(s) && weekDates.includes(s.date))
    .reduce((acc, s) => acc + shiftHours(s), 0)
}

/** An overnight shift belongs to both days, except when it ends exactly at midnight. */
export function scheduledOn(shifts: Shift[], date: string) {
  const midnight = shiftTime({ date }, 0)
  const tomorrow = shiftTime({ date }, 1440)
  return shifts.filter((s) => isScheduled(s) && shiftTime(s, s.start) < tomorrow && shiftTime(s, s.end) > midnight)
}

export function liveStatus(shifts: Shift[], employee: Employee, now = new Date()): WorkStatus {
  const today = scheduledOn(shifts.filter((s) => s.employeeId === employee.id), isoOf(now))
  const time = now.getTime()
  if (today.some((s) => shiftTime(s, s.start) <= time && time < shiftTime(s, s.end))) return 'working'
  if (today.some((s) => shiftTime(s, s.start) > time)) return 'scheduled'
  return today.length ? 'finished' : 'off'
}

export function employeesWorkingOn(shifts: Shift[], dateStr: string) {
  const ids = new Set(scheduledOn(shifts, dateStr).map((s) => s.employeeId))
  return EMPLOYEES.filter((e) => ids.has(e.id))
}

export function workingNow(shifts: Shift[], now = new Date()) {
  const time = now.getTime()
  const active = shifts.filter((s) => isScheduled(s) && shiftTime(s, s.start) <= time && time < shiftTime(s, s.end))
  return active
    .map((s) => ({ shift: s, employee: refEmployee(s.employeeId!) }))
    .filter((x): x is { shift: Shift; employee: Employee } => Boolean(x.employee))
}

/** Total labour cost for a set of shifts. */
export function laborCost(shifts: Shift[]) {
  return shifts.reduce((acc, s) => acc + shiftPay(s), 0)
}

/** Coverage ratio (0-1+) for a location on a date vs its headcount target. */
export function coverage(shifts: Shift[], locationId: string, dateStr: string) {
  const loc = refLocation(locationId)
  if (!loc) return 1
  const scheduled = shiftsOn(shifts, dateStr).filter(
    (s) => s.locationId === locationId && isScheduled(s),
  ).length
  return scheduled / loc.headcountTarget
}
