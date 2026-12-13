import { describe, expect, it } from 'vitest'
import { DEMO_REFERENCE } from '@/data/mock'
import type { LeaveRequest, Shift } from '@/data/types'
import { assignmentOptions, draftIssue } from './shiftDraft'

const employee = DEMO_REFERENCE.employees[0]
const draft: Shift = {
  id: 'late', date: '2030-04-01', start: 1320, end: 1560, breakMin: 30, status: 'draft',
  employeeId: employee.id, positionId: employee.positionId, locationId: employee.homeLocationId,
  departmentId: employee.departmentId, requiredSkills: [],
}
const leave: LeaveRequest = {
  id: 'leave', start: '2030-04-02', end: '2030-04-03', employeeId: employee.id,
  type: 'annual', days: 2, status: 'approved', createdAt: '2030-03-10', reason: '',
}

describe('shift editor', () => {
  it('validates the date, duration and unpaid time', () => {
    for (const patch of [{ date: '2030-02-29' }, { start: -1 }, { end: 1320 }, { end: 2760 },
      { breakMin: -5 }, { breakMin: 240 }, { breakMin: NaN }, { breakMin: 0.5 }]) {
      expect(draftIssue({ ...draft, ...patch }, [], [])).toBeTruthy()
    }
  })

  it('checks the next day without blocking adjacent shifts or the same draft', () => {
    const next = { ...draft, id: 'next', date: '2030-04-02', start: 120, end: 480 }
    expect(draftIssue(draft, [draft, next], [])).toBeNull()
    expect(draftIssue(draft, [{ ...next, start: 119 }], [])).toMatch(/booked/)
    expect(draftIssue(draft, [], [leave])).toMatch(/leave/)
    expect(draftIssue({ ...draft, end: 1440 }, [], [leave])).toBeNull()
    expect(draftIssue(draft, [], [{ ...leave, status: 'pending' }])).toBeNull()
  })

  it('flags out-of-hours assignments and accounts for breaks without counting the previous version', () => {
    const person = { ...employee, availability: { ...employee.availability, windows: { 1: [1200, 1440] as [number,number], 2: null }, max: 3 } }
    const [pick] = assignmentOptions(draft, [person], [draft], [])
    expect(pick.issue).toBeNull()
    expect(pick.projected).toBe(3.5)
    expect(pick.warnings).toEqual(['Outside availability', '30m above weekly limit'])
  })
})
