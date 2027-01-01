import type { Employee, LeaveRequest, Shift } from '@/data/types'
import { hasShiftStarted } from './pickup'
import { overlapMinutes } from './staffing'
import { isRosterMonday } from './rosterWeek'

export type Priority = 'fit' | 'hours'
export interface Assignment { shift: Shift; employeeId: string }
export interface PlanningData {
  employees: Employee[]
  shifts: Shift[]
  leaves: LeaveRequest[]
  monday: string
  now: Date
}
export const stalePlan = 'The roster changed. Rebuild the plan to review the latest openings.'
const paid = (s: Shift) => s.end - s.start - (s.breakMin ?? 0)
const byTime = (a: Shift, b: Shift) => a.date.localeCompare(b.date) || a.start - b.start || a.id.localeCompare(b.id)

export function openings(data: PlanningData, location = '') {
  const next = Date.parse(data.monday) + 7 * 86400000
  return data.shifts.filter((s) => s.status === 'open' && !s.employeeId && (!location || s.locationId === location)
    && s.date >= data.monday && Date.parse(s.date) < next && !hasShiftStarted(s, data.now)).sort(byTime)
}

function availabilityBlock(shift: Shift, employee: Employee) {
  const a = employee.availability
  if (a.vacationMode) return true
  for (let offset = 0; offset * 1440 < shift.end; offset++) {
    const day = new Date(Date.parse(shift.date) + offset * 86400000)
    const span = a.windows[day.getUTCDay()]
    if (a.unavailableDates.includes(day.toISOString().slice(0, 10)) || span === null ||
      (span && (Math.max(shift.start - offset * 1440, 0) < span[0] || Math.min(shift.end - offset * 1440, 1440) > span[1]))) return true
  }
  return false
}

// All sites count toward the cap. Existing drafts and pickup requests reserve time too.
export function coverageIndex(data: Omit<PlanningData, 'now'>) {
  const bookings = new Map<string, Shift[]>()
  const minutes = new Map<string, number>()
  const next = Date.parse(data.monday) + 7 * 86400000
  function reserve(shift: Shift, employeeId: string) {
    const list = bookings.get(employeeId) ?? []
    list.push(shift)
    bookings.set(employeeId, list)
    if (shift.date >= data.monday && Date.parse(shift.date) < next) {
      minutes.set(employeeId, (minutes.get(employeeId) ?? 0) + paid(shift))
    }
  }
  for (const shift of data.shifts) if (shift.employeeId) reserve(shift, shift.employeeId)

  function options(shift: Shift, priority: Priority, plan: Assignment[] = [], exactRole = false) {
    const last = new Date(Date.parse(shift.date) + (shift.end - 1) * 60000).toISOString().slice(0, 10)
    const blocked = new Map<string, number>()
    function reject(reason: string) {
      blocked.set(reason, (blocked.get(reason) ?? 0) + 1)
      return []
    }
    const people = data.employees.flatMap((employee) => {
      const { id, availability: a } = employee
      const sameRole = employee.positionId === shift.positionId
      if (!sameRole && (exactRole || employee.departmentId !== shift.departmentId)) return []
      if (!shift.requiredSkills.every((skill) => employee.skills.includes(skill))) return reject('Missing skills')
      if (data.leaves.some((l) => l.employeeId === id && l.status === 'approved' && l.start <= last && l.end >= shift.date)) return reject('On leave')
      if (availabilityBlock(shift, employee)) return reject('Unavailable')
      const other = plan.filter((p) => p.employeeId === id && p.shift.id !== shift.id)
      if (bookings.get(id)?.some((s) => overlapMinutes(s, shift)) || other.some((p) => overlapMinutes(p.shift, shift))) return reject('Already booked')
      const before = (minutes.get(id) ?? 0) + other.reduce((sum, p) =>
        sum + (p.shift.date >= data.monday && Date.parse(p.shift.date) < next ? paid(p.shift) : 0), 0)
      const after = before + paid(shift)
      if (after > a.max * 60) return reject('Weekly limit')
      const local = employee.homeLocationId === shift.locationId || a.preferredLocationIds.includes(shift.locationId)
      const fit = (sameRole ? 4 : 0) + (local ? 2 : 0) + (after <= a.preferred * 60 ? 1 : 0)
      return [{ employee, sameRole, local, fit, before: before / 60, after: after / 60 }]
    }).sort((a, b) => (priority === 'hours' ? a.before - b.before : 0) || b.fit - a.fit || a.before - b.before
      || a.employee.id.localeCompare(b.employee.id))
    return { people, blocked }
  }
  return { reserve, options }
}

// Consider the least flexible openings first, reserving each pick before the next.
export function suggestCoverage(data: PlanningData, location: string, priority: Priority) {
  const index = coverageIndex(data)
  const sorted = openings(data, location).map((shift) => ({ shift, count: index.options(shift, priority).people.length }))
    .filter((row) => row.count).sort((a, b) => a.count - b.count || byTime(a.shift, b.shift))
  const plan: Assignment[] = []
  for (const { shift } of sorted) {
    const best = index.options(shift, priority).people[0]
    if (!best) continue
    plan.push({ shift, employeeId: best.employee.id })
    index.reserve(shift, best.employee.id)
  }
  return plan.sort((a, b) => byTime(a.shift, b.shift))
}

export function coverageIssue(data: PlanningData, plan: Assignment[]) {
  if (!isRosterMonday(data.monday) || !plan.length || new Set(plan.map((p) => p.shift.id)).size !== plan.length) return 'Choose distinct openings in a single week.'
  const live = new Map(openings(data).map((s) => [s.id, s]))
  const index = coverageIndex(data)
  for (const { shift, employeeId } of plan) {
    const current = live.get(shift.id)
    if (!current || current.updatedAt !== shift.updatedAt || current.date !== shift.date || current.start !== shift.start
      || current.end !== shift.end || current.locationId !== shift.locationId || current.positionId !== shift.positionId
      || current.breakMin !== shift.breakMin || !index.options(current, 'fit').people.some((option) => option.employee.id === employeeId)) return stalePlan
    index.reserve(current, employeeId)
  }
  return null
}
