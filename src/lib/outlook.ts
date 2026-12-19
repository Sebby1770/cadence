import type { LeaveRequest, Shift } from '@/data/types'
import { isScheduled } from '@/data/selectors'
import { affectedShifts } from './leave'
import { hasShiftStarted } from './pickup'

// Each shift counts once, on its start date, even when two requests touch an overnight shift.
export function outlook(days: string[], shifts: Shift[], leaves: LeaveRequest[], now: Date, simulate: boolean) {
  const risk = new Map<string, LeaveRequest>()
  if (simulate) {
    for (const request of leaves) {
      if (request.status !== 'pending') continue
      for (const s of affectedShifts(request, shifts, now)) if (isScheduled(s)) risk.set(s.id, request)
    }
  }
  return days.map((date) => {
    const items = shifts.filter((s) => s.date === date && !hasShiftStarted(s,now))
    const gaps = items.filter((s) => s.status === 'open' || s.status === 'pending' || risk.has(s.id))
      .sort((a,b) => a.start - b.start || a.id.localeCompare(b.id))
      .map((shift) => ({ shift, request: risk.get(shift.id) }))
    return { date, gaps, affected: gaps.filter((g) => g.request).length }
  })
}
