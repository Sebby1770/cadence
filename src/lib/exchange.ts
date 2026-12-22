import type { AppNotification, AuditEntry, Employee, LeaveRequest, Shift, SwapRequest } from '@/data/types'
import { isScheduled, shiftDuration } from '@/data/selectors'
import { parseISO, weekDates } from './dates'
import { coverageIndex } from './coverage'
import { hasShiftStarted } from './pickup'

export interface ExchangeData {
  shifts: Shift[]
  employees: Employee[]
  leaves: LeaveRequest[]
  swaps: SwapRequest[]
  now: Date
}
export type ExchangeAction = 'send' | 'accept' | 'decline' | 'withdraw'
export interface ExchangeCommand { action: ExchangeAction; offer: SwapRequest; actor: string }
export interface ExchangeReceipt { shifts: Shift[]; swaps: SwapRequest[]; audit: AuditEntry; notification: AppNotification }
export const staleOffer = 'This offer has changed or expired. Check the latest roster.'
export const exchangeTitles = { send: 'Offer sent', accept: 'Roster updated', decline: 'Offer declined', withdraw: 'Offer withdrawn' }

export function upcoming(s: Shift, now: Date) {
  return isScheduled(s) && !hasShiftStarted(s, now)
}

export function liveOffer(offer: SwapRequest, shifts: Shift[], now: Date) {
  const valid = (id: string, owner: string | null, version?: string) => {
    const shift = shifts.find((s) => s.id === id)
    return shift && shift.employeeId === owner && upcoming(shift,now) && version === shift.updatedAt
  }
  if (!offer.toEmployeeId && offer.kind !== 'offer-all') return false
  return !!(offer.status === 'pending' && valid(offer.shiftId, offer.fromEmployeeId, offer.offeredVersion) &&
    (!offer.returnShiftId || valid(offer.returnShiftId, offer.toEmployeeId, offer.returnVersion)))
}

export function incomingCount(swaps: SwapRequest[], shifts: Shift[], me: string, now: Date) {
  return swaps.filter((o) => o.toEmployeeId === me && liveOffer(o, shifts, now)).length
}

// Evaluate the roster after both people give up their shifts. This allows a
// genuine trade even when accepting either shift alone would exceed the cap.
export function exchangePlanner({ shifts, leaves, employees, now }: ExchangeData) {
  const protectedDays = leaves.filter((l) => ['approved','pending'].includes(l.status))
    .map((l) => ({ ...l, status: 'approved' as const }))
  const people = new Map(employees.map((e) => [e.id,e]))
  const bookings = new Map<string, Shift[]>()
  for (const shift of shifts) if (shift.employeeId) {
    const rows = bookings.get(shift.employeeId) ?? []
    rows.push(shift)
    bookings.set(shift.employeeId,rows)
  }
  function fit(shift: Shift, id: string, releasing?: Shift) {
    const person = people.get(id)
    if (!person || !upcoming(shift, now) || shift.employeeId === id ||
      (person.departmentId !== shift.departmentId && person.positionId !== shift.positionId)) return undefined
    const index = coverageIndex({ monday: weekDates(parseISO(shift.date))[0], employees: [person],
      shifts: (bookings.get(id) ?? []).filter((s) => s.id !== releasing?.id), leaves: protectedDays })
    return index.options(shift, 'fit').people[0]
  }
  function trade(give: Shift, take: Shift) {
    if (!give.employeeId || !take.employeeId) return
    const mine = fit(take, give.employeeId, give)
    const theirs = mine && fit(give, take.employeeId, take)
    if (mine && theirs) return { shift: take, employee: theirs.employee, after: mine.after, theirHours: theirs.after }
  }
  function matches(give: Shift) {
    const difference = (s: Shift) => Math.abs(shiftDuration(s) - shiftDuration(give))
    return shifts.flatMap((s) => {
      const pair = trade(give,s)
      return pair ? [pair] : []
    }).sort((a,b) => difference(a.shift) - difference(b.shift) || byTime(a.shift,b.shift))
  }
  return { fit, trade, matches }
}

// Hours in the receiving week can change even on an equal-length trade.
export function weekImpact(shifts: Shift[], actor: string, give?: Shift, take?: Shift) {
  const weeks = new Set([give,take].flatMap((s) => s ? [weekDates(parseISO(s.date))[0]] : []))
  return [...weeks].sort().map((monday) => {
    const days = weekDates(parseISO(monday))
    const minutes = (s?: Shift) => s && days.includes(s.date) ? shiftDuration(s) : 0
    const before = shifts.reduce((sum,s) => sum + (s.employeeId === actor && isScheduled(s) ? minutes(s) : 0), 0)
    return { monday, before: before/60, after: (before-minutes(give)+minutes(take))/60 }
  })
}

export function byTime(a: Shift, b: Shift) {
  return a.date.localeCompare(b.date) || a.start - b.start || a.id.localeCompare(b.id)
}

export function exchangeIssue(data: ExchangeData, { actor, action, offer }: ExchangeCommand): string | null {
  const { swaps, shifts, now } = data
  const { shiftId, returnShiftId, fromEmployeeId: from, toEmployeeId: to } = offer
  if (!data.employees.some((e) => e.id === actor)) return staleOffer
  if (action === 'send') {
    if (from !== actor || to === actor || offer.status !== 'pending' || (offer.message?.length ?? 0) > 300 ||
      (returnShiftId ? offer.kind !== 'swap' || !to : offer.kind !== (to ? 'offer-selected' : 'offer-all'))) return staleOffer
    if (swaps.some((o) => o.shiftId === shiftId && liveOffer(o,shifts,now))) return 'Withdraw your current offer before sending another.'
  } else {
    const live = swaps.find((o) => o.id === offer.id)
    if (!live || live.status !== 'pending' || live.fromEmployeeId !== from || live.toEmployeeId !== to ||
      live.shiftId !== shiftId || live.returnShiftId !== returnShiftId || live.kind !== offer.kind ||
      live.offeredVersion !== offer.offeredVersion || live.returnVersion !== offer.returnVersion) return staleOffer
    if (action === 'withdraw') return actor === from ? null : 'Only the sender can withdraw.'
    if (from === actor || (to ? actor !== to : offer.kind !== 'offer-all')) return 'Only the intended recipient can respond.'
    if (action === 'decline') return to ? null : 'Team offers stay open until claimed.'
  }
  if (!liveOffer(offer,shifts,now)) return staleOffer
  if (!to && action === 'send') return null
  const give = shifts.find((s) => s.id === shiftId)!
  const planner = exchangePlanner(data)
  const eligible = returnShiftId ? planner.trade(give, shifts.find((s) => s.id === returnShiftId)!) : planner.fit(give, to ?? actor)
  return eligible ? null : 'No longer a match. Check skills, leave, availability, other bookings and weekly hours.'
}

export function demoExchange({ swaps, shifts }: ExchangeData, { actor, action, offer }: ExchangeCommand,
  companyId: string, uid: (prefix: string) => string): ExchangeReceipt {
  const createdAt = new Date().toISOString()
  const title = exchangeTitles[action]
  const saved: SwapRequest = action === 'send' ? { ...offer, id: uid('sw'), createdAt } : { ...offer,
    status: action === 'accept' ? 'approved' : action === 'withdraw' ? 'withdrawn' : 'declined',
    toEmployeeId: action === 'accept' ? actor : offer.toEmployeeId }
  const touched = new Set([offer.shiftId,offer.returnShiftId].filter(Boolean))
  const changed = action === 'accept' ? shifts.filter((s) => touched.has(s.id)).map((s) => ({
    ...s, status: 'confirmed' as const, employeeId: s.id === offer.shiftId ? actor : offer.fromEmployeeId, updatedAt: uid('revision'),
  })) : []
  const closed = action === 'accept' ? swaps.filter((o) => o.status === 'pending' && o.id !== saved.id &&
    (touched.has(o.shiftId) || touched.has(o.returnShiftId))).map((o) => ({ ...o, status: 'closed' as const })) : []
  const summary = [title, offer.returnShiftId ? 'Shift swap' : 'Shift cover', shifts.find((s) => s.id === offer.shiftId)?.date].join(' · ')
  return { shifts: changed, swaps: [saved,...closed],
    audit: { id: uid('au'), actorId: actor, companyId, entity: 'swap', entityId: saved.id, createdAt, summary,
      action: action === 'send' ? 'swap.offer' : 'swap.resolve' },
    notification: { id: uid('n'), kind: 'swap', actorId: actor, title, body: summary, createdAt, read: false } }
}
