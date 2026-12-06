import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Shift } from '@/data/types'
import { findDoubleBooks } from '@/lib/staffing'
import { hasShiftStarted, pickupIssue, pickupMessages } from '@/lib/pickup'
import * as remote from '@/data/remote'
import type { useStore as schedulingStore } from './useStore'

const morning: Shift = {
  id: 'morning', date: '2030-04-04', start: 280, end: 480, employeeId: null,
  positionId: 'p-lead', departmentId: 'd-mgmt', locationId: 'l-flagship', status: 'open', requiredSkills: [],
}
const night: Shift = {
  ...morning, id: 'night', date: '2030-04-03', start: 1320, end: 1740, employeeId: 'e1', status: 'pending',
}

describe('pickup timing', () => {
  it('stops accepting requests at the first scheduled minute in local time', () => {
    expect(hasShiftStarted(morning, new Date(2030, 3, 4, 4, 39, 59))).toBe(false)
    expect(hasShiftStarted(morning, new Date(2030, 3, 4, 4, 40))).toBe(true)
    expect(hasShiftStarted(morning, new Date(2030, 3, 5))).toBe(true)
  })

  it('checks pending overnight shifts across calendar days with an exclusive end', () => {
    const now = new Date(2030, 3, 2)
    expect(pickupIssue(morning, [night], 'e1', now)).toBe(pickupMessages.conflict)
    expect(pickupIssue({ ...morning, start: 300 }, [night], 'e1', now)).toBeNull()
    expect(pickupIssue(morning, [night], 'e4', now)).toBeNull()
    expect(findDoubleBooks([night, { ...morning, employeeId: 'e1' }])[0]?.overlapMin).toBe(20)
  })
})

describe('pickup workflow', () => {
  let store: typeof schedulingStore

  beforeAll(async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    store = (await import('./useStore')).useStore
  })

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2030, 3, 2))
    store.setState({ ...store.getInitialState(), shifts: [morning], notifications: [], audit: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('records one request on retry and confirms the same employee after manager review', async () => {
    const { pickUpShift, decidePickup } = store.getState()
    expect(await pickUpShift(morning.id)).toBe(true)
    expect(await pickUpShift(morning.id)).toBe(true)
    expect(store.getState().notifications).toHaveLength(1)
    expect(store.getState().audit).toHaveLength(1)
    expect(await decidePickup(morning.id, 'e4', true)).toBe(false)
    expect(await decidePickup(morning.id, 'e1', true)).toBe(true)
    expect(store.getState().shifts[0]).toMatchObject({ employeeId: 'e1', status: 'confirmed' })
    expect(await decidePickup(morning.id, 'e1', false)).toBe(false)
    expect(store.getState().audit).toHaveLength(2)
  })

  it('can decline after the shift starts and prevents an employee from reviewing', async () => {
    const { pickUpShift, setRole, decidePickup } = store.getState()
    await pickUpShift(morning.id)
    setRole('employee')
    expect(await decidePickup(morning.id, 'e1', true)).toBe(false)
    setRole('manager')
    vi.setSystemTime(new Date(2030, 3, 4, 12))
    expect(await decidePickup(morning.id, 'e1', true)).toBe(false)
    expect(await decidePickup(morning.id, 'e1', false)).toBe(true)
    expect(store.getState().shifts[0]).toMatchObject({ employeeId: null, status: 'open' })
  })

  it('keeps the local roster and audit intact when the server cannot confirm the write', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(remote, 'managePickup').mockRejectedValue(new Error('network unavailable'))
    store.setState({ backend: 'supabase' })
    expect(await store.getState().pickUpShift(morning.id)).toBe(false)
    expect(store.getState().shifts[0]).toEqual(morning)
    expect(store.getState().audit).toHaveLength(0)
    expect(store.getState().toasts).toEqual([expect.objectContaining({ kind: 'error' })])
  })

  it('discards a completed response after switching companies', async () => {
    vi.spyOn(remote, 'managePickup').mockResolvedValue({ shift: { ...morning, employeeId: 'e1', status: 'pending' } })
    store.setState({ backend: 'supabase' })
    const pending = store.getState().pickUpShift(morning.id)
    store.setState({ activeCompanyId: 'other', shifts: [] })
    expect(await pending).toBe(false)
    expect(store.getState().shifts).toEqual([])
    expect(store.getState().toasts).toHaveLength(0)
  })
})
