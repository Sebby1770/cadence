import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as remote from '@/data/remote'
import type { Shift } from '@/data/types'
import type { useStore as schedulingStore } from './useStore'

const monday = '2030-04-08'
const source: Shift = {
  id: 'a', date: '2030-04-01', start: 420, end: 720, employeeId: 'e1', positionId: 'p-lead',
  departmentId: 'd-mgmt', locationId: 'l-flagship', status: 'confirmed', requiredSkills: ['Opening'], breakMin: 20,
}

describe('weekly roster changes', () => {
  let store: typeof schedulingStore
  beforeAll(async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    store = (await import('./useStore')).useStore
  })
  beforeEach(() => {
    vi.useFakeTimers()
    store.setState({ ...store.getInitialState(), audit: [], notifications: [], shifts: [
      source, { ...source, id: 'b', employeeId: null, status: 'open' },
      { ...source, id: 'c', date: monday, status: 'published' },
      { ...source, id: 'd', date: '2030-04-15', status: 'draft' },
    ] })
  })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('fills uncovered slots, preserves edited drafts on retry, and publishes only the selected week', async () => {
    const { changeRosterWeek } = store.getState()
    expect(await changeRosterWeek(monday, 'copy')).toBe(1)
    const draft = store.getState().shifts.find((s) => s.copyKey)!
    expect(draft).toMatchObject({ date: monday, employeeId: null, status: 'draft', breakMin: 20, requiredSkills: ['Opening'] })
    store.setState({ shifts: store.getState().shifts.map((s) => s.id === draft.id ? { ...s, start: 430 } : s) })
    expect(await changeRosterWeek(monday, 'copy')).toBe(0)
    expect(await changeRosterWeek(monday, 'publish')).toBe(1)
    expect(await changeRosterWeek(monday, 'publish')).toBe(0)
    expect(store.getState().shifts.find((s) => s.id === draft.id)).toMatchObject({ start: 430, status: 'open' })
    expect(store.getState().shifts.find((s) => s.id === 'd')?.status).toBe('draft')
    expect(store.getState().audit).toHaveLength(2)
    expect(store.getState().notifications).toHaveLength(1)
  })

  it('requires a Monday and manager privileges', async () => {
    expect(await store.getState().changeRosterWeek('2030-04-09', 'copy')).toBeNull()
    store.getState().setRole('employee')
    expect(await store.getState().changeRosterWeek(monday, 'publish')).toBeNull()
    expect(store.getState().audit).toHaveLength(0)
  })

  it('discards a receipt that arrives after a workspace switch', async () => {
    const spy = vi.spyOn(remote, 'manageRosterWeek').mockResolvedValue({ shifts: [source] })
    store.setState({ backend: 'supabase' })
    const action = store.getState().changeRosterWeek(monday, 'copy')
    store.setState({ activeCompanyId: 'other', shifts: [] })
    expect(await action).toBeNull()
    expect(spy).toHaveBeenCalledWith('c-demo', 'e1', monday, 'copy')
    expect(store.getState().shifts).toEqual([])
  })
})
