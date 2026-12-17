import { describe, expect, it } from 'vitest'
import { DEMO_REFERENCE } from '@/data/mock'
import type { Employee, Shift } from '@/data/types'
import { attendance, daySpan, dayState } from './attendance'
import { coverageIndex, coverageIssue, openings, suggestCoverage, type PlanningData } from './coverage'

const base = DEMO_REFERENCE.employees[0]
const person: Employee = { ...base, id: 'a', skills: ['POS'], availability: { ...base.availability, windows: {}, max: 8 } }
const other = { ...person, id: 'b', skills: [], positionId: 'other' }
const shift: Shift = {
  id: '1', date: '2030-04-01', start: 540, end: 780, status: 'open', employeeId: null,
  positionId: person.positionId, departmentId: person.departmentId, locationId: person.homeLocationId, requiredSkills: [],
}
const now = new Date(2030, 3, 1, 7)
const data: PlanningData = { monday: shift.date, employees: [person, other], shifts: [shift], leaves: [], now }
const pick = { shift, employeeId: person.id }

describe('coverage planner', () => {
  it('considers only upcoming openings for the selected week and location', () => {
    expect(openings({ ...data, shifts: [shift, { ...shift, date: '2030-04-08' }, { ...shift, employeeId: 'b' },
      { ...shift, status: 'draft' }, { ...shift, status: 'pending' }, { ...shift, locationId: 'other' }, { ...shift, start: 420 }] }, shift.locationId)).toEqual([shift])
  })

  it('reserves a scarce qualified person first and never books two overlapping shifts', () => {
    const scarce = { ...shift, id: '2', requiredSkills: ['POS'] }
    const sample = { ...data, shifts: [shift, scarce, { ...shift, id: '3' }] }
    const plan = suggestCoverage(sample, '', 'fit')
    expect(plan.map((p) => p.employeeId)).toEqual(['b','a'])
    expect(coverageIssue(sample, plan)).toBeNull()
    expect(coverageIssue(sample, [pick, { ...pick, shift: scarce }])).toBeTruthy()
    expect(coverageIndex(sample).options(shift, 'fit', plan).people.map((p) => p.employee.id)).toEqual(['b'])
  })

  it('can prioritise either role fit or the least booked teammate', () => {
    const sample = { ...data, shifts: [shift, { ...shift, id: '2', status: 'draft' as const, employeeId: 'a', start: 780, end: 840 }] }
    expect(suggestCoverage(sample, '', 'fit')[0].employeeId).toBe('a')
    expect(suggestCoverage(sample, '', 'hours')[0].employeeId).toBe('b')
  })

  it('respects breaks, adjacent times and weekly limits across locations', () => {
    const next = { ...shift, id: '2', start: 780, end: 1050, breakMin: 30, locationId: 'other', status: 'pending' as const, employeeId: 'a' }
    expect(coverageIssue({ ...data, shifts: [shift, next] }, [pick])).toBeNull()
    expect(coverageIssue({ ...data, shifts: [shift, { ...next, breakMin: 29 }] }, [pick])).toBeTruthy()
  })

  it('checks next-day windows, approved leave and overnight bookings', () => {
    const overnight = { ...shift, start: 1320, end: 1500 }
    const sample = { ...data, shifts: [overnight], employees: [person] }
    const choice = [{ ...pick, shift: overnight }]
    expect(coverageIssue(sample, choice)).toBeNull()
    for (const override of [{ windows: { 2: null } }, { unavailableDates: ['2030-04-02'] }, { vacationMode: true }]) {
      expect(coverageIssue({ ...sample, employees: [{ ...person, availability: { ...person.availability, ...override } }] }, choice)).toBeTruthy()
    }
    expect(coverageIssue({ ...sample, leaves: [{ id: 'leave', start: '2030-04-02', end: '2030-04-02',
      employeeId: 'a', type: 'annual', days: 1, status: 'approved', createdAt: '', reason: '' }] }, choice)).toBeTruthy()
    expect(coverageIssue({ ...sample, shifts: [overnight, { ...shift, id: '2', employeeId: 'a', date: '2030-04-02', start: 59 }] }, choice)).toBeTruthy()
  })

  it('rejects stale, repeated, unavailable and unqualified assignments', () => {
    expect(coverageIssue(data, [pick, pick])).toBeTruthy()
    for (const edit of [{ updatedAt: 'changed' }, { requiredSkills: ['Training'] }, { start: 480 }, { status: 'pending' as const }]) {
      expect(coverageIssue({ ...data, shifts: [{ ...shift, ...edit }] }, [pick])).toBeTruthy()
    }
    expect(coverageIssue({ ...data, employees: [{ ...person, departmentId: 'other', positionId: 'other' }] }, [pick])).toBeTruthy()
  })
})

describe('attendance', () => {
  const night = { ...shift, start: 1320, end: 1500, employeeId: 'a', status: 'published' as const }
  const morning = new Date(2030, 3, 2, 0, 30)
  const punch = { id: 'clock', employeeId: 'a', locationId: night.locationId, start: +morning - 60000, end: null, breaks: [], version: 1 }
  it('clips overnight shifts to each calendar day and excludes the finishing minute', () => {
    expect(daySpan(night, shift.date)).toMatchObject({ start: 1320, end: 1440 })
    expect(daySpan(night, '2030-04-02')).toMatchObject({ start: 0, end: 60 })
    expect(attendance([night], [], new Date(2030, 3, 2, 1)).scheduled).toHaveLength(0)
  })
  it('distinguishes a break from missing or off-site punches', () => {
    const paused = { ...punch, breaks: [{ start: +morning, end: null }] }
    expect(dayState(night, morning, '2030-04-02', [paused])).toBe('On break')
    expect(attendance([night], [paused], morning)).toMatchObject({ paused: [paused], working: [], missing: [], extra: [] })
    const away = { ...punch, locationId: 'other' }
    expect(attendance([night], [away], morning)).toMatchObject({ working: [away], missing: [night], extra: [away] })
    expect(attendance([night], [away], morning, night.locationId).active).toEqual([])
    expect(dayState(night, morning, '2030-04-02', [{ ...punch, end: +morning }])).toBe('No active clock')
  })
})
