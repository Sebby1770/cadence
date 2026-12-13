import { describe, expect, it } from 'vitest'
import { clockFrom, duration, sheetCsv, tickEntry, totals, weekSheet, type TimeEntry } from './timeClock'

const minute = 60_000
const monday = new Date(2026, 11, 14)
const entry: TimeEntry = {
  id: 'first', employeeId: 'north', locationId: 'cafe', start: +monday - 60 * minute,
  end: null, breaks: [], version: 1,
}

describe('time clock', () => {
  it('freezes worked time during breaks and closes the last break with the shift', () => {
    const paused = tickEntry(entry, 'pause', entry.start + 15 * minute)
    expect(totals(paused, +monday).worked).toBe(15 * minute)
    const resumed = tickEntry(paused, 'resume', entry.start + 30 * minute)
    const next = tickEntry(resumed, 'pause', entry.start + 50 * minute)
    expect(clockFrom(next)).toMatchObject({ onBreak: true, breakTotal: 15 * minute })
    const done = tickEntry(next, 'out', +monday)
    expect(done.version).toBe(5)
    expect(done.breaks[1].end).toBe(+monday)
    expect(next.breaks[1].end).toBeNull()
    expect(totals(done, +monday + minute)).toMatchObject({ worked: 35 * minute, rest: 25 * minute })
  })

  it('refuses invalid transitions, including device time moving backwards', () => {
    expect(() => tickEntry(entry, 'resume', +monday)).toThrow()
    const paused = tickEntry(entry, 'pause', +monday)
    expect(() => tickEntry(paused, 'pause', +monday)).toThrow()
    expect(() => tickEntry(paused, 'out', entry.start)).toThrow()
    expect(() => tickEntry(tickEntry(entry, 'out', +monday), 'pause', +monday)).toThrow()
  })

  it('splits an overnight break and work between weeks without double counting midnight', () => {
    const overnight = { ...entry, end: +monday + 90 * minute, breaks: [{ start: +monday - 10 * minute, end: +monday + 20 * minute }] }
    const previous = weekSheet([overnight], new Date(entry.start), overnight.end)
    const current = weekSheet([overnight, { ...entry, end: +monday }], monday, overnight.end)
    expect(previous.days[6].worked).toBe(50 * minute)
    expect(current.rows).toHaveLength(1)
    expect(current.days[0].worked).toBe(70 * minute)
    expect(previous.rest + current.rest).toBe(30 * minute)
    expect(previous.worked + current.worked).toBe(totals(overnight, overnight.end).worked)
    expect(duration(143 * 3600000 + 59999)).toBe('143:00:59')
  })

  it('quotes fields, protects spreadsheet cells and exports only completed work within the week', () => {
    const rows = weekSheet([entry, { ...entry, id: 'done', end: +monday + 1234 }], monday, +monday + 1234).rows
    const csv = sheetCsv(rows, () => ' =2+3', () => 'Shop "A", North')
    expect(csv.split('\r\n')).toHaveLength(3)
    expect(csv).toContain(`"' =2+3","Shop ""A"", North"`)
    expect(csv).toContain('"0","1.234","done"')
    expect(csv).not.toContain('"first"')
  })
})
