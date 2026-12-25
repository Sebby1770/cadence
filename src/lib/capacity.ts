import { isMatch } from 'date-fns'
import type { Location, Shift } from '@/data/types'
import { isScheduled, laborCost } from '@/data/selectors'
import { daySpan } from './attendance'
import { iso } from './dates'
import type { TimeEntry } from './timeClock'

export interface Window { start: number; end: number }
export interface CapacityPlan extends Window {
  locationId: string
  positionId: string
  date: string
  target: number
  rate: number
  drafts: Window[]
}

const includes = (w: Window, minute: number) => w.start <= minute && w.end > minute
const unique = (rows: Shift[]) => [...new Map(rows.map((s) => [s.employeeId,s])).values()]

function atSite(shifts: Shift[], locationId: string, date: string) {
  return shifts.filter((s) => s.locationId === locationId && s.date <= date)
    .map((shift) => ({ shift, ...daySpan(shift,date) }))
    .filter((s) => s.end > s.start)
    .sort((a,b) => a.start - b.start || a.end - b.end)
}

// Staff on a booking, available shifts, and actual clock records answer different questions.
export function siteDay(loc: Location, date: string, shifts: Shift[], manager: boolean) {
  const spans = atSite(shifts,loc.id,date).filter(({shift}) => manager || shift.status !== 'draft')
  const roster = spans.map((s) => s.shift)
  const scheduled = roster.filter(isScheduled)
  const open = roster.filter((s) => s.status === 'open' || s.status === 'pending')
  const drafts = roster.filter((s) => s.status === 'draft')
  const at = (minute: number) => {
    const rows = spans.filter((s) => includes(s,minute)).map((s) => s.shift)
    return {
      assigned: unique(rows.filter(isScheduled)),
      gaps: rows.filter((s) => s.status === 'open' || s.status === 'pending'),
    }
  }
  const hourly = Array.from({length:24},(_,i) => at(i*60))
  // Attribute the full paid shift cost to its start date, including overnight shifts.
  const cost = laborCost(scheduled.filter((s) => s.date === date))
  return { loc, roster, scheduled, open, drafts, hourly, at, cost }
}

export function clockSnapshot(entries: TimeEntry[], locationId: string, instant: number) {
  const onSite = entries.filter((e) => e.locationId === locationId && e.start <= instant && (e.end === null || instant < e.end))
  const paused = onSite.filter((e) => e.breaks.some((b) => b.start <= instant && (b.end === null || instant < b.end)))
  return { paused, working: onSite.filter((e) => !paused.includes(e)) }
}

export const staleCapacity = 'Staffing changed. Reopen the plan to review the current gaps.'

export function windowIssue(plan: Window & { date:string; target:number }, now: Date) {
  const { start,end,target,date } = plan
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isMatch(date,'yyyy-MM-dd')) return 'Choose a valid date.'
  if (![start,end,target].every(Number.isInteger) || target < 1 || target > 12) return 'Choose a target from 1 to 12 people.'
  if (start < 0 || end > 1440 || end - start < 30 || end - start > 720) return 'Choose a window of 30 minutes to 12 hours within one day.'
  if (date < iso(now) || (date === iso(now) && start <= now.getHours()*60 + now.getMinutes())) return 'Choose a future start time.'
  return null
}

// Walk exact start/end boundaries. Stack the uncovered positions by depth so
// adjacent stretches needing the same extra person produce one continuous draft.
export function capacity(shifts: Shift[], plan: Omit<CapacityPlan,'drafts' | 'positionId' | 'rate'>) {
  const { start,end,target,date,locationId } = plan
  const spans = atSite(shifts,locationId,date).filter((s) => s.end > start && s.start < end)
  const edges = [...new Set([start,end,...spans.flatMap((s) => [Math.max(start,s.start),Math.min(end,s.end)])])].sort((a,b) => a-b)
  const runs: Window[][] = Array.from({ length: target },() => [])
  const bands: (Window & { scheduled:number; reserved:number })[] = []
  let shortage = 0
  let existing = 0
  for (let i=0;i<edges.length-1;i++) {
    const a = edges[i], b = edges[i+1]
    const rows = spans.filter((s) => includes(s,a)).map((s) => s.shift)
    const need = Math.max(0,target-unique(rows.filter(isScheduled)).length)
    const reserved = Math.min(need,rows.filter((s) => !isScheduled(s)).length)
    bands.push({start:a,end:b,scheduled:target-need,reserved})
    shortage += (b-a)*need
    existing += (b-a)*reserved
    for (let level=0;level<need-reserved;level++) {
      const list = runs[level]
      const last = list[list.length-1]
      if (last?.end === a) last.end = b
      else list.push({ start:a,end:b })
    }
  }
  const drafts = runs.flat().filter((s) => s.end-s.start >= 30).sort((a,b) => a.start-b.start || a.end-b.end)
  const added = drafts.reduce((sum,s) => sum+s.end-s.start,0)
  return { bands, drafts, shortage, existing, added, skipped:shortage-existing-added }
}

export function capacityIssue(plan: CapacityPlan, shifts: Shift[], now: Date) {
  const issue = windowIssue(plan,now)
  if (issue) return issue
  const { drafts } = capacity(shifts,plan)
  if (!drafts.length || drafts.length !== plan.drafts.length || drafts.some((s,i) =>
    s.start !== plan.drafts[i].start || s.end !== plan.drafts[i].end)) return staleCapacity
  return null
}
