import { describe, expect, it } from 'vitest'
import { DEMO_REFERENCE } from '@/data/mock'
import type { Employee, LeaveRequest, Shift } from '@/data/types'
import { affectedShifts, calendarDays, changed, coverOptions, decisionIssue, leaveIssue, suggestCover } from './leave'
import { onLeave } from './pickup'
import { outlook } from './outlook'

const now = new Date(2030, 3, 1, 7)
const base = DEMO_REFERENCE.employees[0]
const cover: Employee = { ...base, id: 'cover', availability: { ...base.availability, windows: {}, max: 4 } }
const request: LeaveRequest = {
  id: 'request', employeeId: 'staff', status: 'pending', type: 'annual', start: '2030-04-02',
  end: '2030-04-02', reason: '', days: 1, createdAt: now.toISOString(),
}
const shift: Shift = {
  id: 'day', date: request.start, start: 540, end: 780, status: 'published', employeeId: request.employeeId,
  positionId: cover.positionId, departmentId: cover.departmentId, locationId: cover.homeLocationId, requiredSkills: [],
}
const night = { ...shift, date: '2030-04-01', id: 'night', start: 1320, end: 1500 }

describe('time off', () => {
  it('uses inclusive calendar days across timezone changes and validates real dates', () => {
    expect(calendarDays('2030-04-06','2030-04-08')).toBe(3)
    const validate = (start: string, status: LeaveRequest['status']) =>
      leaveIssue({ ...request, start }, request.employeeId, [{ ...request, status }], '2030-01-01')
    expect(validate('2030-02-30','withdrawn')).toBeTruthy()
    expect(validate('2030-04-03','withdrawn')).toBeTruthy()
    expect(validate('2030-04-01','pending')).toMatch(/overlap/)
    expect(validate(request.start,'approved')).toMatch(/overlap/)
    expect(validate(request.start,'withdrawn')).toBeNull()
  })

  it('includes future overnight shifts and drafts but excludes midnight endings and started shifts', () => {
    const draft = { ...shift, id: 'draft', status: 'draft' as const }
    const roster = [draft, night, { ...night, id: 'midnight', end: 1440 }, { ...shift, employeeId: 'other' }]
    expect(affectedShifts(request, roster, now)).toEqual([night, draft])
    expect(affectedShifts(request, roster, new Date(2030,3,1,23))).toEqual([draft])
  })

  it('blocks pickups on approved leave only when the shift overlaps', () => {
    const approved = [{ ...request, status: 'approved' as const }]
    expect(onLeave(night, 'staff', [request])).toBe(false)
    expect(onLeave(night, 'staff', approved)).toBe(true)
    expect(onLeave({ ...night, end: 1440 }, 'staff', approved)).toBe(false)
  })

  it('checks the actual manager, requester and complete roster version', () => {
    const decision = { action: 'approve' as const, request, releases: [{ shift, cover: null }] }
    const check = (actor: string, manager: boolean, roster: Shift[]) =>
      decisionIssue(decision, actor, manager, [], roster, [request], now)
    expect(check('boss',true,[shift])).toBeNull()
    expect(check('staff',true,[shift])).toBeTruthy()
    expect(check('staff2',false,[shift])).toBeTruthy()
    expect(check('boss',true,[shift,night])).toBe(changed)
    expect(check('boss',true,[{ ...shift, updatedAt: 'new' }])).toBe(changed)
  })

  it('respects pending absences and reserves hours separately across weeks', () => {
    const shifts = [shift, { ...shift, date: '2030-04-03', id: 'second' }, { ...shift, date: '2030-04-09', id: 'third' }]
    const suggest = (leaves: LeaveRequest[]) => suggestCover(shifts.map((shift) => ({ shift, cover: null })),
      coverOptions(request,[cover],shifts,leaves)).map((r) => r.cover)
    expect(suggest([])).toEqual(['cover',null,'cover'])
    expect(suggest([{ ...request, employeeId: 'cover' }])).toEqual([null,'cover','cover'])
  })

  it('counts one overnight risk across two days without changing real openings', () => {
    const leaves = [request, { ...request, id: 'before', start: night.date, end: night.date }]
    const roster = [night, { ...shift, status: 'open' as const, employeeId: null }]
    const preview = (enabled: boolean) => outlook([night.date,shift.date],roster,leaves,now,enabled)
      .map((d) => [d.gaps.length,d.affected])
    expect(preview(false)).toEqual([[0,0],[1,0]])
    expect(preview(true)).toEqual([[1,1],[1,0]])
    expect(preview(false)).toEqual([[0,0],[1,0]])
  })
})
