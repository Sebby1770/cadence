import { describe, expect, it } from 'vitest'
import { DEMO_REFERENCE } from '@/data/mock'
import {
  builderIndex,
  defaultPatterns,
  expandWeek,
  patternIssue,
  rosterPattern,
  suggestWeek,
  weekIssue,
  weekTotals,
  type Pattern,
  type WeekInput,
} from './weekBuilder'

const base = DEMO_REFERENCE.employees[0]
const role = { ...DEMO_REFERENCE.positions[0], rate: 21.5 }
const person = {
  ...base,
  id: 'a',
  positionId: role.id,
  departmentId: role.departmentId,
  availability: { ...base.availability, windows: {}, unavailableDates: [], max: 8 },
}
const data: WeekInput = {
  monday: '2030-04-01',
  locationId: person.homeLocationId,
  employees: [person],
  positions: [role],
  shifts: [],
  leaves: [],
  now: new Date(2030, 2, 31),
}
const pattern: Pattern = { positionId: role.id, start: 480, end: 750, breakMin: 30, counts: [2, 1, 0, 0, 0, 0, 0] }
const rows = expandWeek(data, [pattern]).rows

describe('weekly draft builder', () => {
  it('validates saved patterns and rejects duplicate role/time combinations even with different breaks', () => {
    expect(patternIssue(defaultPatterns(DEMO_REFERENCE.positions), DEMO_REFERENCE.positions)).toBeNull()
    expect(patternIssue([pattern, { ...pattern, breakMin: 0 }], [role])).toMatch(/already/)
    for (const change of [
      { counts: [1] },
      { counts: [13, 0, 0, 0, 0, 0, 0] },
      { end: 1920 },
      { breakMin: 270 },
      { positionId: 'unknown' },
    ]) {
      expect(patternIssue([{ ...pattern, ...change }], [role])).toBeTruthy()
    }
  })

  it('tops up only matching slots at the requested site, skipping shifts already started', () => {
    const shifts = [
      { ...rows[0], status: 'open' as const },
      { ...rows[0], locationId: 'away' },
      { ...rows[0], start: 479 },
    ]
    const sample = { ...data, shifts }
    const next = expandWeek(sample, [pattern])
    expect(next.existing).toBe(1)
    expect(next.rows.map((r) => r.ordinal)).toEqual([2, 1])
    expect(weekIssue(sample, next.rows)).toBeNull()
    expect(weekIssue(sample, rows)).toMatch(/changed/)
    expect(expandWeek({ ...sample, shifts: shifts.concat(next.rows) }, [pattern]).rows).toHaveLength(0)
    expect(expandWeek({ ...sample, now: new Date(2030, 3, 1, 8) }, [pattern])).toMatchObject({ existing: 1, past: 1 })
  })

  it('includes open drafts in pay and never reserves someone twice for the same time', () => {
    const proposed = suggestWeek(data, rows, 'fit')
    expect(proposed.map((r) => r.employeeId)).toEqual(['a', null, 'a'])
    expect(weekTotals(proposed)).toEqual({ assigned: 2, hours: 12, cost: 258 })
    expect(weekIssue(data, proposed)).toBeNull()
    expect(
      weekIssue(
        data,
        proposed.map((r) => ({ ...r, employeeId: 'a' })),
      ),
    ).toBeTruthy()
    expect(weekIssue({ ...data, positions: [{ ...role, rate: 23 }] }, proposed)).toBeTruthy()
    expect(weekIssue(data, [rows[0], rows[0]])).toBeTruthy()
  })

  it('reserves the only Tuesday candidate first and excludes other roles in the department', () => {
    const a = { ...person, availability: { ...person.availability, max: 4 } }
    const b = { ...a, id: 'b', availability: { ...a.availability, windows: { 2: null } } }
    const c = { ...person, id: 'c', positionId: 'different' }
    const result = suggestWeek({ ...data, employees: [a, b, c] }, rows, 'hours')
    expect(result.map((r) => r.employeeId)).toEqual(['b', null, 'a'])
  })

  it('counts other sites toward weekly limits and explains conflicts', () => {
    const booking = { ...rows[0], id: 'other', locationId: 'elsewhere', employeeId: 'a', end: 751 }
    const index = builderIndex({ ...data, shifts: [booking] })
    expect(index.options(rows[0], 'fit').blocked.get('Already booked')).toBe(1)
    expect(index.options(rows[2], 'fit').blocked.get('Weekly limit')).toBe(1)
  })

  it('checks both days of an overnight shift across a week boundary', () => {
    const night = { ...rows[0], date: '2030-04-07', start: 1320, end: 1530, employeeId: 'a' }
    const day = '2030-04-08'
    expect(weekIssue(data, [night])).toBeNull()
    for (const status of ['pending', 'approved'] as const) {
      const leave = {
        id: 'l',
        employeeId: 'a',
        type: 'annual' as const,
        status,
        days: 1,
        start: day,
        end: day,
        createdAt: '',
        reason: '',
      }
      expect(weekIssue({ ...data, leaves: [leave] }, [night])).toBeTruthy()
    }
    const away = { ...person, availability: { ...person.availability, windows: { 1: null } } }
    expect(weekIssue({ ...data, employees: [away] }, [night])).toBeTruthy()
    const next = { ...rows[0], date: day, employeeId: 'a', start: 89, locationId: 'other' }
    expect(weekIssue({ ...data, shifts: [next] }, [night])).toBeTruthy()
    expect(weekIssue({ ...data, shifts: [{ ...next, start: 90 }] }, [night])).toBeNull()
  })
})

describe('using a roster as a pattern', () => {
  const read = (shifts: WeekInput['shifts']) => rosterPattern(shifts, data.positions, data.monday, data.locationId)
  it('uses headcounts from one site and week without exposing staff details', () => {
    const result = read([
      { ...rows[0], employeeId: 'a', note: 'Private', requiredSkills: ['Opening'] },
      { ...rows[1], status: 'open' },
      rows[2],
      { ...rows[0], locationId: 'elsewhere' },
      { ...rows[0], date: '2030-04-08' },
    ])
    expect(result).toEqual({ rows: [{ ...pattern, requiredSkills: ['Opening'] }], count: 3, skilled: 1, issue: null })
  })

  it('combines requirements across days, retains them on drafts and rejects unqualified bookings', () => {
    const { rows: patterns } = read([
      { ...rows[0], requiredSkills: ['POS'] },
      { ...rows[2], requiredSkills: ['Opening', 'POS'] },
    ])
    const expanded = expandWeek(data, patterns).rows
    expect(expanded[0].requiredSkills).toEqual(['Opening', 'POS'])
    const sample = { ...data, employees: [{ ...person, skills: ['POS'] }] }
    expect(suggestWeek(sample, expanded, 'fit').every((s) => !s.employeeId)).toBe(true)
    expect(weekIssue(sample, [{ ...expanded[0], employeeId: 'a' }])).toBeTruthy()
    expect(
      weekIssue({ ...data, employees: [{ ...person, skills: ['POS', 'Opening'] }] }, [
        { ...expanded[0], employeeId: 'a' },
      ]),
    ).toBeNull()
  })

  it('blocks lossy imports and leaves the source untouched', () => {
    expect(read([]).issue).toMatch(/No shifts/)
    expect(read([...rows, { ...rows[0], breakMin: 0 }]).issue).toMatch(/different breaks/)
    expect(read(Array(13).fill(rows[0])).issue).toMatch(/12 people/)
    expect(read(Array.from({ length: 21 }, (_, i) => ({ ...rows[0], start: 450 + i }))).issue).toMatch(
      /20 shift patterns/,
    )
    expect(rows[0].start).toBe(480)
  })
})
