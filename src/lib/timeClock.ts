import { addDays, format, startOfWeek } from './dates'

export interface TimeEntry {
  id: string
  employeeId: string
  locationId: string
  start: number
  end: number | null
  breaks: { start: number; end: number | null }[]
  version: number
}

export interface ClockState {
  clockedIn: boolean
  onBreak: boolean
  since: number | null
  breakSince: number | null
  breakTotal: number
  locationId: string | null
}

export type ClockAction = 'in' | 'pause' | 'resume' | 'out'
export const clockLabels = { in: 'Clocked in', pause: 'Started break', resume: 'Ended break', out: 'Clocked out' }

export function activeEntry(entries: TimeEntry[], employeeId: string) {
  return entries.find((entry) => entry.employeeId === employeeId && entry.end === null)
}

export function clockFrom(entry?: TimeEntry): ClockState {
  const last = entry?.breaks[entry.breaks.length - 1]
  return {
    clockedIn: !!entry, onBreak: last?.end === null, since: entry?.start ?? null,
    breakSince: last?.end === null ? last.start : null, locationId: entry?.locationId ?? null,
    breakTotal: entry?.breaks.reduce((sum, b) => sum + (b.end === null ? 0 : b.end - b.start), 0) ?? 0,
  }
}

// Older demo clocks stored completed breaks as a duration only.
export function restoreClock(clock: ClockState, employeeId: string): TimeEntry[] {
  if (!clock.clockedIn || clock.since === null || !clock.locationId) return []
  const breaks: TimeEntry['breaks'] = []
  if (clock.breakTotal) breaks.push({ start: clock.since, end: clock.since + clock.breakTotal })
  if (clock.onBreak && clock.breakSince !== null) breaks.push({ start: clock.breakSince, end: null })
  return [{ id: 'legacy-' + clock.since, start: clock.since, end: null, employeeId, locationId: clock.locationId, breaks, version: 1 }]
}

export function tickEntry(entry: TimeEntry, action: Exclude<ClockAction, 'in'>, at: number): TimeEntry {
  const breaks = entry.breaks.map((b) => ({ ...b }))
  const last = breaks[breaks.length - 1]
  const paused = last?.end === null
  if (entry.end !== null || (action === 'pause' && paused) || (action === 'resume' && !paused)) {
    throw new Error('Clock changed. Check the current status.')
  }
  if (at < (last?.end ?? last?.start ?? entry.start)) throw new Error('Check your device time before continuing.')
  if (paused) last.end = at
  if (action === 'pause') breaks.push({ start: at, end: null })
  return { ...entry, breaks, end: action === 'out' ? at : null, version: entry.version + 1 }
}

export function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((v) => String(v).padStart(2, '0')).join(':')
}

export function totals(entry: TimeEntry, now: number, from = entry.start, to = Infinity) {
  const start = Math.max(from, entry.start)
  const end = Math.min(to, entry.end ?? Math.max(entry.start, now))
  const elapsed = Math.max(0, end - start)
  const rest = entry.breaks.reduce((sum, b) => sum + Math.max(0, Math.min(b.end ?? end, end) - Math.max(start, b.start)), 0)
  return { start, end, elapsed, rest, worked: elapsed - rest }
}

/** Use local calendar boundaries and real elapsed milliseconds, including DST changes. */
export function weekSheet(entries: TimeEntry[], date: Date, now: number) {
  const monday = startOfWeek(date, { weekStartsOn: 1 })
  const from = monday.getTime()
  const to = addDays(monday, 7).getTime()
  const rows = entries.filter((e) => e.start < to && ((e.end ?? now) > from || e.start >= from))
    .sort((a, b) => b.start - a.start)
    .map((entry) => ({ entry, ...totals(entry, now, from, to) }))
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i)
    const worked = rows.reduce((sum, { entry }) => sum + totals(entry, now, +day, +addDays(day, 1)).worked, 0)
    return { day, worked }
  })
  return {
    rows, days,
    worked: rows.reduce((sum, r) => sum + r.worked, 0),
    rest: rows.reduce((sum, r) => sum + r.rest, 0),
  }
}

function cell(value: string) {
  const safe = /^[\s]*[=+@-]/.test(value) ? "'" + value : value
  return '"' + safe.replace(/"/g, '""') + '"'
}

export function sheetCsv(rows: ReturnType<typeof weekSheet>['rows'], person: (id: string) => string, place: (id: string) => string) {
  const stamp = (ms: number) => format(ms, 'yyyy-MM-dd HH:mm:ss xxx')
  return [
    ['Employee', 'Location', 'Period start', 'Period end', 'Break seconds', 'Worked seconds', 'Entry ID'],
    ...rows.filter(({ entry }) => entry.end !== null).map(({ entry, start, end, rest, worked }) =>
      [person(entry.employeeId), place(entry.locationId), stamp(start), stamp(end), String(rest / 1000), String(worked / 1000), entry.id]),
  ].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
