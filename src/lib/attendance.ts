import { iso, shiftTime } from './dates'
import { isScheduled } from '@/data/selectors'
import type { Shift } from '@/data/types'
import type { TimeEntry } from './timeClock'

export function attendance(shifts: Shift[], entries: TimeEntry[], now: Date, location = '') {
  const scheduled = shifts.filter((s) => isScheduled(s) && (!location || s.locationId === location)
    && shiftTime(s, s.start) <= +now && shiftTime(s, s.end) > +now)
  const active = entries.filter((e) => e.end === null && (!location || e.locationId === location))
  const matches = (e: TimeEntry, s: Shift) => e.employeeId === s.employeeId && e.locationId === s.locationId
  const paused = active.filter((e) => e.breaks[e.breaks.length - 1]?.end === null)
  const missing = scheduled.filter((s) => !active.some((e) => matches(e, s)))
  const extra = active.filter((e) => !scheduled.some((s) => matches(e, s)))
  return { active, scheduled, paused, missing, extra, working: active.filter((e) => !paused.includes(e)) }
}

// Use calendar minutes to preserve the same horizontal scale on DST days.
export function daySpan(shift: Shift, date: string) {
  const offset = (Date.parse(shift.date) - Date.parse(date)) / 60000
  const start = Math.max(0, shift.start + offset)
  const end = Math.min(1440, shift.end + offset)
  return { start, end, left: start / 14.4 + '%', width: Math.max(0, end - start) / 14.4 + '%' }
}

export function dayState(shift: Shift, now: Date, date: string, entries: TimeEntry[]) {
  if (shiftTime(shift, shift.start) > +now) return 'Scheduled'
  if (shiftTime(shift, shift.end) <= +now) return 'Ended'
  if (date !== iso(now)) return 'Scheduled'
  const entry = entries.find((e) => e.employeeId === shift.employeeId && e.locationId === shift.locationId && e.end === null)
  if (!entry) return 'No active clock'
  return entry.breaks[entry.breaks.length - 1]?.end === null ? 'On break' : 'Working'
}
