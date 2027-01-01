import type { Position, Shift } from '@/data/types'
import { coverageIndex, type Assignment, type PlanningData, type Priority } from './coverage'
import { parseISO, weekDates } from './dates'
import { hasShiftStarted } from './pickup'
import { isRosterMonday } from './rosterWeek'
import { shiftHours } from './staffing'

export interface Pattern {
  positionId: string
  start: number
  end: number
  breakMin: number
  requiredSkills?: string[]
  counts: number[]
}
export interface WeekInput extends PlanningData {
  positions: Position[]
  locationId: string
}
export interface ProposedShift extends Shift {
  ordinal: number
  rate: number
}
export interface WeekBatch {
  monday: string
  locationId: string
  rows: ProposedShift[]
}

export const refreshWeek = 'The roster or availability changed. Return to the pattern and review the new suggestions.'
export const maxDrafts = 140
export const maxPatterns = 20

export function defaultPatterns(positions: Position[]): Pattern[] {
  const pick = (name: string, i: number) => positions.find((p) => p.name === name) ?? positions[i]
  const roles = [pick('Barista', 0), pick('Server', 1), pick('Shift Lead', 2), pick('Host', 3)]
  const times = [
    [420, 900],
    [600, 1080],
    [840, 1320],
    [540, 840],
  ]
  return roles.flatMap((p, i) =>
    p
      ? [
          {
            positionId: p.id,
            start: times[i][0],
            end: times[i][1],
            breakMin: i === 3 ? 0 : 30,
            counts: i === 3 ? [0, 0, 0, 0, 1, 1, 1] : [1, 1, 1, 1, 1, 1, 1],
          },
        ]
      : [],
  )
}

function timeIssue(start: number, end: number, breakMin: number) {
  if (
    ![start, end, breakMin].every(Number.isInteger) ||
    start < 0 ||
    start >= 1440 ||
    end <= start ||
    end - start >= 1440
  )
    return 'Enter a shift shorter than 24 hours with different start and end times.'
  if (breakMin < 0 || breakMin >= end - start) return 'Breaks must be shorter than the shift.'
  return null
}

function validSkills(skills: string[]) {
  return Array.isArray(skills) && skills.every((skill) => typeof skill === 'string' && skill.trim().length > 0)
}

export function patternIssue(rows: Pattern[], positions: Position[]) {
  if (!Array.isArray(rows) || !rows.length || rows.length > maxPatterns) return 'Use 1 to 20 shift patterns.'
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row || !positions.some((p) => p.id === row.positionId)) return 'Choose a role for each shift.'
    const { start, end, breakMin, counts } = row
    if (row.requiredSkills !== undefined && !validSkills(row.requiredSkills)) return 'Check the required skills.'
    const issue = timeIssue(start, end, breakMin)
    if (issue) return issue
    if (!Array.isArray(counts) || counts.length !== 7 || counts.some((n) => !Number.isInteger(n) || n < 0 || n > 12))
      return 'Use 0 to 12 people per shift.'
    const key = JSON.stringify([row.positionId, start, end])
    if (seen.has(key)) return 'This time and role already exist. Increase the daily count on the existing row.'
    seen.add(key)
  }
  return null
}

// Read staffing demand only. A single row cannot represent different breaks for the same role and time.
export function rosterPattern(shifts: Shift[], positions: Position[], monday: string, locationId: string) {
  const dates = weekDates(parseISO(monday))
  const groups = new Map<string, Pattern>()
  let count = 0
  let mixedBreaks = false
  let skilled = 0
  for (const s of shifts) {
    const day = dates.indexOf(s.date)
    if (s.locationId !== locationId || day < 0) continue
    const { positionId, start, end, breakMin = 0 } = s
    const key = JSON.stringify([positionId, start, end])
    const row: Pattern = groups.get(key) ?? { positionId, start, end, breakMin, counts: [0, 0, 0, 0, 0, 0, 0] }
    if (breakMin !== row.breakMin) mixedBreaks = true
    if (s.requiredSkills.length) {
      skilled++
      row.requiredSkills = Array.from(new Set([...(row.requiredSkills ?? []), ...s.requiredSkills])).sort()
    }
    row.counts[day]++
    count++
    groups.set(key, row)
  }
  const rows = Array.from(groups.values()).sort(
    (a, b) => a.start - b.start || a.end - b.end || a.positionId.localeCompare(b.positionId),
  )
  const issue = !count
    ? 'No shifts for this week at this location.'
    : mixedBreaks
      ? 'Some shifts have the same role and hours but different breaks. Choose another week or enter the pattern manually.'
      : patternIssue(rows, positions)
  return { rows, count, skilled, issue }
}

const slot = (s: Shift) => JSON.stringify([s.positionId, s.date, s.start, s.end])
function slotCounts(data: WeekInput) {
  const counts = new Map<string, number>()
  for (const s of data.shifts)
    if (s.locationId === data.locationId) counts.set(slot(s), (counts.get(slot(s)) ?? 0) + 1)
  return counts
}

// Count existing bookings of every status. Never edit or reassign a current booking.
export function expandWeek(data: WeekInput, patterns: Pattern[]) {
  const week = weekDates(parseISO(data.monday))
  const counts = slotCounts(data)
  const rows: ProposedShift[] = []
  let existing = 0
  let past = 0
  for (const [day, date] of week.entries()) {
    for (const pattern of patterns) {
      const { positionId, start, end, breakMin } = pattern
      const role = data.positions.find((p) => p.id === positionId)!
      const shift: Shift = {
        id: '',
        positionId,
        date,
        start,
        end,
        breakMin,
        locationId: data.locationId,
        departmentId: role.departmentId,
        status: 'draft',
        requiredSkills: pattern.requiredSkills ?? [],
        employeeId: null,
      }
      const requested = pattern.counts[day]
      const count = counts.get(slot(shift)) ?? 0
      existing += Math.min(requested, count)
      for (let ordinal = count + 1; ordinal <= requested; ordinal++) {
        if (hasShiftStarted(shift, data.now)) past++
        else rows.push({ ...shift, ordinal, rate: role.rate, id: 'preview-' + rows.length })
      }
    }
  }
  return { rows: rows.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start), existing, past }
}

export function builderIndex(data: WeekInput) {
  const protectedDays = data.leaves.map((l) => (l.status === 'pending' ? { ...l, status: 'approved' as const } : l))
  const index = coverageIndex({ ...data, leaves: protectedDays })
  function options(shift: Shift, priority: Priority, plan: Assignment[] = []) {
    return index.options(shift, priority, plan, true)
  }
  return { options, reserve: index.reserve }
}

export function suggestWeek(data: WeekInput, rows: ProposedShift[], priority: Priority) {
  const index = builderIndex(data)
  const order = rows
    .map((row) => ({ row, count: index.options(row, priority).people.length }))
    .sort((a, b) => a.count - b.count)
  const chosen = new Map<string, string>()
  for (const { row, count } of order) {
    if (!count) continue
    const best = index.options(row, priority).people[0]
    if (best) {
      index.reserve(row, best.employee.id)
      chosen.set(row.id, best.employee.id)
    }
  }
  return rows.map((row) => ({ ...row, employeeId: chosen.get(row.id) ?? null }))
}

export function weekIssue(data: WeekInput, rows: ProposedShift[]) {
  if (!isRosterMonday(data.monday) || !rows.length || rows.length > maxDrafts)
    return 'Review between 1 and 140 new shifts.'
  const dates = weekDates(parseISO(data.monday))
  const counts = slotCounts(data)
  const index = builderIndex(data)
  for (const row of rows) {
    const role = data.positions.find((p) => p.id === row.positionId)
    const key = slot(row)
    const expected = (counts.get(key) ?? 0) + 1
    if (
      !role ||
      role.departmentId !== row.departmentId ||
      role.rate !== row.rate ||
      row.status !== 'draft' ||
      !validSkills(row.requiredSkills) ||
      row.locationId !== data.locationId ||
      !dates.includes(row.date) ||
      expected !== row.ordinal ||
      expected > 12 ||
      hasShiftStarted(row, data.now) ||
      timeIssue(row.start, row.end, row.breakMin ?? 0)
    )
      return refreshWeek
    counts.set(key, expected)
    if (row.employeeId !== null) {
      if (!index.options(row, 'fit').people.some((p) => p.employee.id === row.employeeId)) return refreshWeek
      index.reserve(row, row.employeeId)
    }
  }
  return null
}

export function weekTotals(rows: ProposedShift[]) {
  const hours = rows.reduce((total, s) => total + shiftHours(s), 0)
  const cost = rows.reduce((total, s) => total + shiftHours(s) * s.rate, 0)
  return { hours, cost: Math.round(cost * 100) / 100, assigned: rows.filter((s) => s.employeeId).length }
}
