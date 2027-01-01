import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildStarter } from '@/data/starter'
import type { OperationalData } from '@/data/remote'

function memoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() { return values.size },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: (key) => { values.delete(key) },
    clear: () => values.clear(),
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2030, 3, 2, 9, 30))
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.doMock('@/lib/supabase', () => ({ getSupabase: () => null, isSupabaseEnabled: false }))
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('@/lib/supabase')
})

describe('demo workspace lifecycle', () => {
  it('restores the selected workspace, roster, edits and clock after switching and reloading', async () => {
    const { useStore } = await import('./useStore')
    const state = useStore.getState
    await state().hydrate()
    const originalId = state().activeCompanyId
    const originalRoster = state().shifts.map((s) => s.id)
    const originalUser = state().currentUserId
    const created = await state().createCompany('Elm Studio')
    expect(created).toBeTruthy()
    if (!created) throw new Error('Expected starter workspace')
    const locationId = state().shifts[0].locationId
    const starterUser = state().currentUserId
    state().clockIn(locationId)
    await state().requestLeave({ type: 'annual', start: '2030-04-12', end: '2030-04-12', reason: 'Elm leave' })
    const leave = state().leaves[0]
    expect(leave.employeeId).toBe(starterUser)

    await state().switchCompany(originalId)
    expect(state().currentUserId).toBe(originalUser)
    expect(state().shifts.map((s) => s.id)).toEqual(originalRoster)
    expect(state().leaves).not.toContainEqual(leave)
    expect(state().clock.clockedIn).toBe(false)

    await state().switchCompany(created.id)
    expect(state().leaves).toEqual([leave])
    expect(state().clock).toMatchObject({ clockedIn: true, locationId })

    // Reload the module tree with the same browser storage, just like a tab reload.
    vi.resetModules()
    const reloaded = (await import('./useStore')).useStore.getState
    await reloaded().hydrate()
    expect(reloaded().companies.map((c) => c.id)).toEqual([originalId, created.id])
    expect(reloaded().activeCompanyId).toBe(created.id)
    expect(reloaded().currentUserId).toBe(starterUser)
    expect(reloaded().clock).toMatchObject({ clockedIn: true, locationId })
    expect(reloaded().leaves).toEqual([leave])
    expect(reloaded().shifts.every((s) => s.locationId === locationId)).toBe(true)
    const { getEmployee } = await import('@/data/selectors')
    expect(getEmployee(starterUser)?.id).toBe(starterUser)
    expect(getEmployee(originalUser)).toBeUndefined()
  })

  it('keeps an ongoing demo clock when upgrading from the previous local settings', async () => {
    const clock = { clockedIn: true, onBreak: true, since: 100, breakSince: 200, breakTotal: 0, locationId: 'l-flagship' }
    localStorage.setItem('cadence-store', JSON.stringify({
      version: 5, state: { activeCompanyId: 'c-demo', role: 'manager', clock },
    }))
    const { useStore } = await import('./useStore')
    await useStore.getState().hydrate()
    expect(useStore.getState().clock).toEqual(clock)
  })
})

async function setupLiveWorkspaces() {
  vi.doMock('@/lib/supabase', () => ({ getSupabase: () => null, isSupabaseEnabled: true }))
  const remote = await import('@/data/remote')
  const workspaces = ['North', 'East', 'South'].map((name) =>
    buildStarter(name, name, name.toLowerCase(), name, '150 50% 28%', name + ' Owner', new Date()),
  )
  const companyData = (id: string) => {
    const workspace = workspaces.find((w) => w.company.id === id)
    if (!workspace) throw new Error('Unknown test workspace')
    return workspace
  }
  const operations = (id: string): OperationalData => ({
    timeEntries: [], shifts: companyData(id).shifts, notifications: [], swaps: [], leaves: [], threads: [], recognition: [], announcements: [],
  })
  vi.spyOn(remote, 'fetchCompanies').mockResolvedValue(workspaces.map((w) => w.company))
  vi.spyOn(remote, 'fetchReference').mockImplementation(async (id) => companyData(id).reference)
  const fetchOps = vi.spyOn(remote, 'fetchOperational').mockImplementation(async (id) => operations(id))
  vi.spyOn(remote, 'fetchAudit').mockResolvedValue([])
  const subscribe = vi.spyOn(remote, 'subscribeOperational').mockImplementation(() => vi.fn())
  const { useStore } = await import('./useStore')
  return { state: useStore.getState, companyData, operations, fetchOps, subscribe }
}

describe('connected workspace lifecycle', () => {
  it('keeps incomplete hydration out of the app and retries the same backend', async () => {
    const { state, companyData, operations, fetchOps, subscribe } = await setupLiveWorkspaces()
    fetchOps.mockRejectedValueOnce(new Error('Roster unavailable'))
    await state().hydrate()
    expect(state()).toMatchObject({ backend: 'supabase', hydrated: false, loadError: 'Roster unavailable' })
    expect(subscribe).not.toHaveBeenCalled()

    await state().hydrate()
    expect(state()).toMatchObject({
      backend: 'supabase', hydrated: true, loadError: null, activeCompanyId: 'North',
      currentUserId: companyData('North').company.ownerEmployeeId,
    })
    expect(state().shifts).toEqual(operations('North').shifts)
    expect(subscribe).toHaveBeenCalledTimes(1)
    expect(sessionStorage.length).toBe(0)
    expect(localStorage.getItem('cadence-store')).not.toContain('employees')
    expect(localStorage.getItem('cadence-store')).not.toContain('shifts')
  })

  it('discards a slower switch once a newer workspace has loaded', async () => {
    const { state, companyData, fetchOps, operations, subscribe } = await setupLiveWorkspaces()
    await state().hydrate()
    const late = deferred<OperationalData>()
    fetchOps.mockReturnValueOnce(late.promise)
    const switchingEast = state().switchCompany('East')
    await state().switchCompany('South')
    late.resolve(operations('East'))
    await switchingEast

    expect(state().activeCompanyId).toBe('South')
    expect(state().currentUserId).toBe(companyData('South').company.ownerEmployeeId)
    expect(state().shifts).toEqual(operations('South').shifts)
    expect(subscribe.mock.calls.map(([companyId]) => companyId)).toEqual(['North', 'South'])
    const { getEmployee } = await import('@/data/selectors')
    expect(getEmployee(companyData('East').company.ownerEmployeeId)).toBeUndefined()
  })

  it('ignores an old workspace’s realtime refresh that finishes after switching', async () => {
    const { state, fetchOps, operations, subscribe } = await setupLiveWorkspaces()
    await state().hydrate()
    const refreshNorth = subscribe.mock.calls[0][1]
    const stopNorth = subscribe.mock.results[0].value
    const late = deferred<OperationalData>()
    fetchOps.mockReturnValueOnce(late.promise)
    const refreshingNorth = refreshNorth()
    await state().switchCompany('East')
    expect(stopNorth).toHaveBeenCalledOnce()
    late.resolve(operations('North'))
    await refreshingNorth

    expect(state().activeCompanyId).toBe('East')
    expect(state().shifts).toEqual(operations('East').shifts)
  })
})

describe('employee availability', () => {
  it('updates staff selectors and restores the same preferences after workspace switches and a tab reload', async () => {
    const { useStore } = await import('./useStore')
    const state = useStore.getState
    const { getEmployee } = await import('@/data/selectors')
    const staff = await import('@/data/mock')
    await state().hydrate()
    const employeeId = state().currentUserId
    const originalCompany = state().activeCompanyId
    const previous = getEmployee(employeeId)!.availability
    const edited = {
      ...previous, vacationMode: true, preferred: 27, unavailableDates: ['2030-04-03'],
      windows: { ...previous.windows, 1: null }, preferredLocationIds: [staff.LOCATIONS[0].id],
    }
    expect(await state().saveAvailability(edited)).toBeNull()
    expect(staff.EMPLOYEES.find((e) => e.id === employeeId)?.availability).toEqual(edited)
    expect(getEmployee(employeeId)?.availability).toEqual(edited)
    await state().createCompany('Summer Coffee')
    expect(getEmployee(state().currentUserId)?.availability.vacationMode).toBe(false)
    await state().switchCompany(originalCompany)
    expect(getEmployee(employeeId)?.availability).toEqual(edited)
    vi.resetModules()
    const reloaded = (await import('./useStore')).useStore
    await reloaded.getState().hydrate()
    expect((await import('@/data/selectors')).getEmployee(employeeId)?.availability).toEqual(edited)
  })

  it('keeps the previous availability when browser storage rejects a demo save', async () => {
    const { useStore } = await import('./useStore')
    const state = useStore.getState
    const { getEmployee } = await import('@/data/selectors')
    await state().hydrate()
    const employeeId = state().currentUserId
    const previous = getEmployee(employeeId)!.availability
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('Storage full') })
    expect(await state().saveAvailability({ ...previous, preferred: 23 })).toMatch(/storage/)
    expect(getEmployee(employeeId)?.availability).toBe(previous)
    expect(state().availabilitySaving).toBe(false)
    expect(state().toasts).toHaveLength(0)
  })

  it('prevents invalid live writes and waits for a scoped confirmation before replacing the profile', async () => {
    const { state } = await setupLiveWorkspaces()
    await state().hydrate()
    const { getEmployee } = await import('@/data/selectors')
    const employeeId = state().currentUserId
    const previous = getEmployee(employeeId)!.availability
    const edited = { ...previous, preferred: 37 }
    const write = vi.spyOn(await import('@/data/remote'), 'updateAvailability')
    expect(await state().saveAvailability({ ...edited, preferred: 50 })).toBeTruthy()
    expect(await state().saveAvailability({ ...edited, min: Number.NaN })).toBeTruthy()
    expect(await state().saveAvailability({ ...edited, windows: { 0: [590, 550] } })).toBeTruthy()
    expect(await state().saveAvailability({ ...edited, unavailableDates: ['2030-06-31'] })).toBeTruthy()
    expect(await state().saveAvailability({ ...edited, unavailableDates: ['2030-04-01'] })).toBeTruthy()
    expect(await state().saveAvailability({ ...edited, preferredLocationIds: ['East-l-hq'] })).toBeTruthy()
    expect(write).not.toHaveBeenCalled()
    write.mockRejectedValueOnce(new Error('Offline'))
    expect(await state().saveAvailability(edited)).toMatch(/try again/)
    expect(getEmployee(employeeId)?.availability).toBe(previous)
    write.mockResolvedValueOnce(edited)
    expect(await state().saveAvailability(edited)).toBeNull()
    expect(write).toHaveBeenCalledWith('North', employeeId, edited)
    expect(getEmployee(employeeId)?.availability).toEqual(edited)
    expect(sessionStorage.length).toBe(0)
  })

  it('suppresses a duplicate save and ignores a late response in another workspace', async () => {
    const { state } = await setupLiveWorkspaces()
    await state().hydrate()
    const { getEmployee } = await import('@/data/selectors')
    const edited = { ...getEmployee(state().currentUserId)!.availability, preferred: 37 }
    const late = deferred<typeof edited>()
    const write = vi.spyOn(await import('@/data/remote'), 'updateAvailability').mockReturnValue(late.promise)
    const saving = state().saveAvailability(edited)
    expect(state().availabilitySaving).toBe(true)
    expect(await state().saveAvailability(edited)).toMatch(/already/)
    expect(write).toHaveBeenCalledTimes(1)
    await state().switchCompany('South')
    late.resolve(edited)
    await saving
    expect(state().availabilitySaving).toBe(false)
    expect(getEmployee(state().currentUserId)?.availability.preferred).toBe(30)
    expect(state().toasts.some((t) => t.title === 'Availability saved')).toBe(false)
  })
})

describe('manager shift drafts', () => {
  it('saves, edits, rejects stale updates and removes only current drafts', async () => {
    const { useStore } = await import('./useStore')
    const state = useStore.getState
    await state().hydrate()
    const input = { ...state().shifts[0], date: '2031-12-15', employeeId: null, note: 'New draft' }
    state().setRole('employee')
    expect(await state().saveDraft(input)).toMatch(/manager/)
    state().setRole('manager')
    expect(await state().saveDraft(input)).toBeNull()
    const original = state().shifts.find((s) => s.note === input.note)!
    expect(original.status).toBe('draft')
    expect(await state().saveDraft({ ...original, note: 'Updated' }, original)).toBeNull()
    expect(await state().saveDraft(input, original)).toMatch(/changed/)
    expect(await state().discardDraft(original)).toMatch(/changed/)
    const latest = state().shifts.find((s) => s.id === original.id)!
    expect(latest.note).toBe('Updated')
    expect(await state().discardDraft(latest)).toBeNull()
    expect(state().shifts.some((s) => s.id === original.id)).toBe(false)
    expect(state().audit.slice(0, 3).map((a) => a.action)).toEqual(['shift.discard', 'shift.draft', 'shift.draft'])
  })

  it('keeps the loaded schedule intact when storage rejects a write', async () => {
    const { useStore } = await import('./useStore')
    const state = useStore.getState
    await state().hydrate()
    const before = state().shifts
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded') })
    expect(await state().saveDraft({ ...before[0], employeeId: null })).toMatch(/storage/)
    expect(state().shifts).toBe(before)
  })
})

describe('recorded time', () => {
  it('restores completed demo time, breaks and activity after a reload', async () => {
    const state = (await import('./useStore')).useStore.getState
    await state().hydrate()
    const location = state().shifts[0].locationId
    const start = Date.now()
    expect(await state().clockIn('missing')).toBe(false)
    expect(await state().clockIn(location)).toBe(true)
    expect(await state().clockIn(location)).toBe(false)
    vi.setSystemTime(start + 5000)
    await state().toggleBreak()
    vi.setSystemTime(start + 8000)
    await state().toggleBreak()
    vi.setSystemTime(start + 11000)
    await state().toggleBreak()
    vi.setSystemTime(start + 12000)
    expect(await state().clockOut()).toBe(true)
    expect(await state().clockOut()).toBe(false)
    vi.resetModules()
    const restored = (await import('./useStore')).useStore.getState
    await restored().hydrate()
    expect(restored().clock.clockedIn).toBe(false)
    expect(restored().timeEntries).toHaveLength(1)
    expect(restored().timeEntries[0]).toMatchObject({
      start, end: start + 12000, locationId: location,
      breaks: [{ start: start + 5000, end: start + 8000 }, { start: start + 11000, end: start + 12000 }],
    })
    expect(restored().audit.map((a) => a.action).slice(0, 5)).toEqual([
      'clock.out', 'clock.pause', 'clock.resume', 'clock.pause', 'clock.in',
    ])
  })

  it('keeps the running clock and audit intact when browser storage fails', async () => {
    const state = (await import('./useStore')).useStore.getState
    await state().hydrate()
    await state().clockIn(state().shifts[0].locationId)
    const before = state()
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('Storage full') })
    expect(await state().clockOut()).toBe(false)
    expect(state().clock.clockedIn).toBe(true)
    expect(state().timeEntries).toBe(before.timeEntries)
    expect(state().audit).toBe(before.audit)
    expect(state().clockSaving).toBe(false)
  })

  it('blocks duplicate submissions and ignores late receipts after switching companies', async () => {
    const { state } = await setupLiveWorkspaces()
    await state().hydrate()
    const remote = await import('@/data/remote')
    const pending = deferred<Awaited<ReturnType<typeof remote.recordClockEvent>>>()
    const write = vi.spyOn(remote, 'recordClockEvent').mockReturnValueOnce(pending.promise)
    const locationId = state().shifts[0].locationId
    const employeeId = state().currentUserId
    const saving = state().clockIn(locationId)
    expect(state().clockSaving).toBe(true)
    expect(state().clock.clockedIn).toBe(false)
    expect(await state().clockIn(locationId)).toBe(false)
    expect(write).toHaveBeenCalledTimes(1)
    await state().switchCompany('East')
    pending.resolve({
      entry: { id: 'late', employeeId, locationId, start: Date.now(), end: null, breaks: [], version: 1 },
      audit: { id: 'late', companyId: 'North', actorId: employeeId, action: 'clock.in', entity: 'time_entry', entityId: 'late', summary: 'Started', createdAt: new Date().toISOString() },
    })
    expect(await saving).toBe(false)
    expect(state()).toMatchObject({ activeCompanyId: 'East', clockSaving: false, timeEntries: [], audit: [] })
  })

  it('refreshes an outdated connected clock without retrying the action on a new shift', async () => {
    const { state, operations, fetchOps } = await setupLiveWorkspaces()
    await state().hydrate()
    const current = { id: 'new', employeeId: state().currentUserId, locationId: state().shifts[0].locationId, start: Date.now(), end: null, breaks: [], version: 1 }
    fetchOps.mockResolvedValueOnce({ ...operations('North'), timeEntries: [current] })
    const write = vi.spyOn(await import('@/data/remote'), 'recordClockEvent').mockRejectedValueOnce({ code: '40001' })
    expect(await state().clockIn(current.locationId)).toBe(false)
    expect(write).toHaveBeenCalledTimes(1)
    expect(state().timeEntries).toEqual([current])
    expect(state().clock.clockedIn).toBe(true)
    expect(state().clockSaving).toBe(false)
    expect(localStorage.getItem('cadence-store')).not.toContain('clock')
  })
})

describe('coverage submissions', () => {
  it('requires manager view and saves the whole reviewed plan with one audit and notice', async () => {
    const state = (await import('./useStore')).useStore.getState
    await state().hydrate()
    const { EMPLOYEES } = await import('@/data/mock')
    const { suggestCoverage } = await import('@/lib/coverage')
    const monday = '2030-04-08'
    const plan = suggestCoverage({ ...state(), employees: EMPLOYEES, monday, now: new Date() }, '', 'fit')
    expect(plan.length).toBeGreaterThan(1)
    state().setRole('employee')
    expect(await state().applyCoverage(monday, plan)).toMatch(/Manager/)
    state().setRole('manager')
    const before = state()
    const storage = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('Full') })
    expect(await state().applyCoverage(monday, plan)).toMatch(/storage/)
    expect(state().shifts).toBe(before.shifts)
    expect(state().audit).toBe(before.audit)
    storage.mockRestore()
    expect(await state().applyCoverage(monday, plan)).toBeNull()
    expect(await state().applyCoverage(monday, plan)).toMatch(/changed/)
    vi.resetModules()
    const restored = (await import('./useStore')).useStore.getState
    await restored().hydrate()
    expect(restored().notifications).toHaveLength(before.notifications.length + 1)
    expect(restored().audit.filter((a) => a.action === 'shift.coverage')).toHaveLength(1)
    for (const p of plan) expect(restored().shifts.find((s) => s.id === p.shift.id)).toMatchObject({ employeeId: p.employeeId, status: 'published' })
  })

  it('ignores a delayed response from another company and guards duplicate clicks', async () => {
    const { state, operations, fetchOps, companyData } = await setupLiveWorkspaces()
    const actor = companyData('North').reference.employees[0]
    const monday = '2030-04-08'
    const shift = { ...companyData('North').shifts[0], date: monday, start: 600, end: 780,
      employeeId: null, status: 'open' as const, positionId: actor.positionId, requiredSkills: [] }
    fetchOps.mockResolvedValueOnce({ ...operations('North'), shifts: [shift] })
    await state().hydrate()
    const remote = await import('@/data/remote')
    const late = deferred<Awaited<ReturnType<typeof remote.commitCoverage>>>()
    const write = vi.spyOn(remote, 'commitCoverage').mockReturnValueOnce(late.promise)
    const plan = [{ shift, employeeId: actor.id }]
    const saving = state().applyCoverage(monday, plan)
    expect(await state().applyCoverage(monday, plan)).toMatch(/Already/)
    expect(write).toHaveBeenCalledTimes(1)
    await state().switchCompany('East')
    late.resolve({ shifts: [{ ...shift, status: 'published', employeeId: actor.id }], audit: companyAudit(), notification: {
      id: 'late', kind: 'roster', title: '', body: '', read: false, createdAt: '',
    } })
    expect(await saving).toMatch(/Workspace changed/)
    expect(state().shifts).toEqual(operations('East').shifts)
    expect(state().applyingCoverage).toBe(false)
    function companyAudit() {
      return { id: 'late', companyId: 'North', actorId: actor.id, action: 'shift.coverage', entity: 'roster', entityId: monday, summary: '', createdAt: '' }
    }
  })
})

describe('leave decisions', () => {
  it('persists leave and roster changes together and recovers from a failed save', async () => {
    const state = (await import('./useStore')).useStore.getState
    const { affectedShifts } = await import('@/lib/leave')
    await state().hydrate()
    const request = state().leaves.find((l) => l.id === 'lr1')!
    const before = state().shifts
    const releases = affectedShifts(request, before, new Date()).map((shift) => ({ shift, cover: null }))
    expect(releases.length).toBeGreaterThan(0)
    const approve = () => state().submitLeave({ action: 'approve', request, releases })
    const storage = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('Full') })
    expect(await approve()).toMatch(/storage/)
    expect(state().shifts).toEqual(before)
    expect(state().leaves).toContainEqual(request)
    storage.mockRestore()
    expect(await approve()).toBeNull()
    expect(await approve()).toBeTruthy()
    vi.resetModules()
    const reload = (await import('./useStore')).useStore.getState
    await reload().hydrate()
    expect(reload().leaves[0]).toMatchObject({ id: request.id, status: 'approved' })
    for (const { shift } of releases) {
      expect(reload().shifts.find((s) => s.id === shift.id)).toMatchObject({
        employeeId: null, status: shift.status === 'draft' ? 'draft' : 'open',
      })
    }
  })

  it('prevents duplicate submissions and ignores receipts from another workspace', async () => {
    const { state } = await setupLiveWorkspaces()
    await state().hydrate()
    const remote = await import('@/data/remote')
    const pending = deferred<Awaited<ReturnType<typeof remote.manageLeave>>>()
    const save = vi.spyOn(remote, 'manageLeave').mockReturnValue(pending.promise)
    const input = { type: 'annual' as const, start: '2030-04-15', end: '2030-04-15', reason: '' }
    const employeeId = state().currentUserId
    const submitted = state().requestLeave(input)
    expect(await state().requestLeave(input)).toMatch(/saving/)
    expect(save).toHaveBeenCalledTimes(1)
    await state().switchCompany('East')
    pending.resolve({
      request: { ...input, employeeId, id: 'north-only', status: 'pending', days: 1, createdAt: new Date().toISOString() },
      shifts: [], swaps: [], notifications: [], audit: [],
    })
    expect(await submitted).toMatch(/changed/)
    expect(state()).toMatchObject({ activeCompanyId: 'East', leaveSaving: false, leaves: [] })
  })
})

describe('swap persistence', () => {
  it('rolls back a failed save and restores both new assignments after reload', async () => {
    const state = (await import('./useStore')).useStore.getState
    const { exchangePlanner, upcoming } = await import('@/lib/exchange')
    const { EMPLOYEES } = await import('@/data/mock')
    await state().hydrate()
    const { shifts, leaves, swaps, currentUserId: actor } = state()
    const now = new Date()
    const give = shifts.find((s) => s.employeeId === actor && upcoming(s,now))!
    const { shift:take,employee } = exchangePlanner({ shifts,leaves,swaps,now,employees:EMPLOYEES }).matches(give)[0]
    const offer = { id:'',createdAt:'',kind:'swap' as const,status:'pending' as const,fromEmployeeId:actor,
      toEmployeeId:employee.id,shiftId:give.id,returnShiftId:take.id,offeredVersion:give.updatedAt,returnVersion:take.updatedAt }
    expect(await state().submitExchange({ action:'send',actor,offer })).toBeNull()
    const saved = state().swaps[0]
    const confirm = () => state().submitExchange({ action:'accept',actor:employee.id,offer:saved })
    const storage = vi.spyOn(sessionStorage,'setItem').mockImplementation(() => { throw new Error('Full') })
    expect(await confirm()).toMatch(/storage/)
    expect(state().shifts).toEqual(shifts)
    expect(state().swaps[0]).toEqual(saved)
    storage.mockRestore()
    expect(await confirm()).toBeNull()
    vi.resetModules()
    const reload = (await import('./useStore')).useStore.getState
    await reload().hydrate()
    expect(reload().swaps[0].status).toEqual('approved')
    expect(reload().shifts.find((s) => s.id === give.id)?.employeeId).toBe(employee.id)
    expect(reload().shifts.find((s) => s.id === take.id)?.employeeId).toBe(actor)
  })
})

describe('location staffing', () => {
  const window = { date:'2030-06-01',start:480,end:720,target:2,drafts:[{start:480,end:720},{start:480,end:720}] }

  it('guards manager access, storage failure, replay and persistence',async () => {
    const state = (await import('./useStore')).useStore.getState
    await state().hydrate()
    const { locations,positions } = (await import('@/data/mock')).getReferenceData()
    const plan = { ...window,locationId:locations[0].id,positionId:positions[0].id,rate:positions[0].rate }
    const before = state().shifts.length
    state().setRole('employee')
    expect(await state().createCapacity(plan)).toMatch(/Manager/)
    state().setRole('manager')
    const storage = vi.spyOn(sessionStorage,'setItem').mockImplementation(() => { throw new Error('Full') })
    expect(await state().createCapacity(plan)).toMatch(/storage/)
    expect(state().shifts).toHaveLength(before)
    storage.mockRestore()
    expect(await state().createCapacity(plan)).toBeNull()
    expect(await state().createCapacity(plan)).toMatch(/changed/)
    vi.resetModules()
    const reload = (await import('./useStore')).useStore.getState
    await reload().hydrate()
    expect(reload().shifts).toHaveLength(before+2)
    expect(reload().shifts.slice(-2).every((s) => !s.employeeId && s.status==='draft')).toBe(true)
    expect(reload().audit[0].entityId).toEqual(plan.locationId)
  })

  it('ignores a late capacity receipt after a workspace switch',async () => {
    const { state,companyData } = await setupLiveWorkspaces()
    await state().hydrate()
    const remote = await import('@/data/remote')
    const pending = deferred<Awaited<ReturnType<typeof remote.commitCapacity>>>()
    const request = vi.spyOn(remote,'commitCapacity').mockReturnValue(pending.promise)
    const { positions,locations } = companyData('North').reference
    const plan = { ...window,locationId:locations[0].id,positionId:positions[0].id,rate:positions[0].rate }
    const first = state().createCapacity(plan)
    expect(await state().createCapacity(plan)).toMatch(/already/)
    expect(request).toHaveBeenCalledTimes(1)
    await state().switchCompany('East')
    pending.resolve({ shifts:companyData('North').shifts,audit:{
      id:'a',companyId:'North',actorId:null,action:'shift.draft',entity:'location',entityId:plan.locationId,summary:'North',createdAt:'',
    } })
    expect(await first).toMatch(/changed/)
    expect(state()).toMatchObject({ activeCompanyId:'East',creatingCapacity:false,audit:[] })
    expect(state().shifts).toEqual(companyData('East').shifts)
  })
})

describe('weekly roster builder', () => {
  async function sampleBatch() {
    const { positions, locations, employees } = (await import('@/data/mock')).getReferenceData()
    const { expandWeek } = await import('@/lib/weekBuilder')
    const monday = '2030-06-03'
    const locationId = locations[0].id
    const { rows } = expandWeek({
      monday, locationId, positions, employees, shifts: [], leaves: [], now: new Date(),
    }, [{ positionId: positions[0].id, start: 480, end: 750, breakMin: 30, counts: [2,0,0,0,1,0,0] }])
    return { monday, locationId, rows }
  }

  it('stores the entire week and one receipt together, rejecting replay and employee access', async () => {
    const state = (await import('./useStore')).useStore.getState
    await state().hydrate()
    const batch = await sampleBatch()
    const { shifts, audit } = state()
    state().setRole('employee')
    expect(await state().createCapacity(batch)).toMatch(/Manager/)
    state().setRole('manager')
    const storage = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('Full') })
    expect(await state().createCapacity(batch)).toMatch(/storage/)
    expect(state()).toMatchObject({ shifts, audit, creatingCapacity: false })
    storage.mockRestore()
    expect(await state().createCapacity(batch)).toBeNull()
    expect(await state().createCapacity(batch)).toMatch(/changed/)
    vi.resetModules()
    const reload = (await import('./useStore')).useStore.getState
    await reload().hydrate()
    expect(reload().shifts).toHaveLength(shifts.length + 3)
    expect(reload().shifts.slice(-3).every((s) => s.status === 'draft' && s.breakMin === 30)).toBe(true)
    expect(reload().audit).toHaveLength(audit.length + 1)
    expect(reload().audit[0].entityId).toBe(batch.monday)
  })

  it('prevents parallel saves and isolates a late receipt after a workspace switch', async () => {
    const { state, companyData } = await setupLiveWorkspaces()
    await state().hydrate()
    const remote = await import('@/data/remote')
    const pending = deferred<Awaited<ReturnType<typeof remote.commitBuilder>>>()
    const request = vi.spyOn(remote, 'commitBuilder').mockReturnValue(pending.promise)
    const batch = await sampleBatch()
    const first = state().createCapacity(batch)
    expect(await state().createCapacity(batch)).toMatch(/already/)
    expect(request).toHaveBeenCalledTimes(1)
    await state().switchCompany('East')
    pending.resolve({ shifts: batch.rows, audit: {
      id: 'a', companyId: 'North', actorId: null, action: 'shift.draft', entity: 'roster',
      entityId: batch.monday, summary: 'North', createdAt: '',
    } })
    expect(await first).toMatch(/changed/)
    expect(state()).toMatchObject({ activeCompanyId: 'East', creatingCapacity: false, audit: [] })
    expect(state().shifts).toEqual(companyData('East').shifts)
  })
})
