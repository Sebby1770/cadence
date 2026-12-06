import { addDays, formatISO, isMonday, isValid, parseISO } from 'date-fns'
import type { AppNotification, AuditEntry, Shift } from '@/data/types'
import { overlapMinutes } from './staffing'

export type RosterAction = 'copy' | 'publish'

export interface RosterChanges {
  shifts: Shift[]
  audit?: AuditEntry
  notification?: AppNotification
}

export function isRosterMonday(date: string) {
  const monday = parseISO(date)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && isValid(monday) && isMonday(monday)
}

const offsetDate = (date: string, days: number) =>
  formatISO(addDays(parseISO(date), days), { representation: 'date' })

function slot(shift: Shift) {
  return JSON.stringify([shift.date, shift.start, shift.end, shift.positionId, shift.departmentId, shift.locationId])
}

/** Mirror manage_roster_week: retain target staffing, add only uncovered positions. */
export function changeDemoWeek(shifts: Shift[], monday: string, action: RosterAction, newId: () => string): Shift[] {
  const next = offsetDate(monday, 7)
  const targets = shifts.filter((s) => s.date >= monday && s.date < next)
  if (action === 'publish') {
    return targets.filter((s) => s.status === 'draft').map((s) => ({
      ...s, status: s.employeeId ? 'published' : 'open',
    }))
  }

  const prior = offsetDate(monday, -7)
  const copyKeys = new Set(shifts.map((s) => s.copyKey))
  const drafts = shifts.filter((s) => s.date >= prior && s.date < monday).map((source) => ({
    ...source, copyKey: monday + ':' + source.id, date: offsetDate(source.date, 7),
    employeeId: source.status === 'pending' ? null : source.employeeId, status: 'draft' as const,
  }))
  const originSlots = new Map(drafts.map((draft) => [draft.copyKey, slot(draft)]))
  const occupied = new Map<string, Shift[]>()
  for (const shift of targets) {
    const key = slot(shift)
    // Each known copy already accounts for its own source. A copy moved into
    // another slot still counts toward that new slot's headcount.
    if (shift.copyKey && originSlots.get(shift.copyKey) === key) continue
    const entries = occupied.get(key)
    if (entries) entries.push(shift)
    else occupied.set(key, [shift])
  }
  const candidates = drafts.filter((draft) => !copyKeys.has(draft.copyKey)).map((draft) => {
    const key = slot(draft)
    const matched = occupied.get(key)?.some((s) => s.employeeId === draft.employeeId)
    return { draft, key, matched }
  })
  candidates.sort((a, b) => Number(!!b.matched) - Number(!!a.matched) || a.draft.id.localeCompare(b.draft.id))
  const seen = new Map<string, number>()
  const missing = candidates.filter(({ key }) => {
    const rank = (seen.get(key) ?? 0) + 1
    seen.set(key, rank)
    return rank > (occupied.get(key)?.length ?? 0)
  })
  missing.sort((a, b) => a.draft.id.localeCompare(b.draft.id))
  const added: Shift[] = []
  for (const { draft } of missing) {
    const overlaps = (s: Shift) => s.employeeId === draft.employeeId && overlapMinutes(s, draft) > 0
    if (draft.employeeId && (shifts.some(overlaps) || added.some(overlaps))) draft.employeeId = null
    added.push({ ...draft, id: newId() })
  }
  return added
}
