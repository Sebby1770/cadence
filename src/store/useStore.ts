import { refreshWeek, weekIssue, type WeekBatch } from '@/lib/weekBuilder'
import { capacityIssue, staleCapacity, type CapacityPlan } from '@/lib/capacity'
import { demoExchange, exchangeIssue, exchangeTitles, staleOffer, type ExchangeCommand } from '@/lib/exchange'
import { changed, decisionIssue, demoLeave, leaveIssue, leaveTitles, type LeaveCommand, type LeaveInput } from '@/lib/leave'
import { iso } from '@/lib/dates'
import { coverageIssue, stalePlan, type Assignment } from '@/lib/coverage'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import {
  ANNOUNCEMENTS,
  CHAT_THREADS,
  CURRENT_USER_ID,
  DEMO_COMPANY,
  DEMO_REFERENCE,
  getReferenceData,
  LEAVE_REQUESTS,
  NOTIFICATIONS,
  RECOGNITION,
  SHIFTS,
  SWAP_REQUESTS,
  setReferenceData,
} from '@/data/mock'
import { activeEntry, clockFrom, clockLabels, restoreClock, tickEntry, type ClockAction, type ClockState, type TimeEntry } from '@/lib/timeClock'
import { draftIssue } from '@/lib/shiftDraft'
import { availabilityIssue } from '@/lib/availability'
import { changeDemoWeek, isRosterMonday, type RosterAction, type RosterChanges } from '@/lib/rosterWeek'
import { pickupIssue, pickupMessages, reviewIssue, type PickupAction, type PickupResult } from '@/lib/pickup'
import { demoSession, saveDemoWorkspace, type DemoWorkspace } from './demoSession'
import { isSupabaseEnabled } from '@/lib/supabase'
import {
  createCompany as apiCreateCompany,
  joinCompany as apiJoinCompany,
  fetchAudit,
  fetchCompanies,
  fetchOperational,
  fetchReference,
  commitCapacity,
  commitBuilder,
  commitCoverage,
  manageLeave,
  manageExchange,
  managePickup,
  recordClockEvent,
  manageRosterWeek,
  discardRosterDraft,
  saveRosterDraft,
  remote,
  setActiveCompany,
  subscribeOperational,
  updateAvailability,
} from '@/data/remote'
import { getEmployee, positionName } from '@/data/selectors'
import type {
  Announcement,
  AppNotification,
  AuditAction,
  AuditEntry,
  Availability,
  ChatThread,
  Company,
  LeaveRequest,
  NotificationKind,
  Recognition,
  Role,
  Shift,
  SwapRequest,
} from '@/data/types'

export interface Toast {
  id: string
  title: string
  description?: string
  kind: 'success' | 'info' | 'warning' | 'error'
}

const pickupTitles = { request: 'Shift pickup requested', approve: 'Shift pickup approved', decline: 'Shift pickup declined' }
const pickupStatuses = { request: 'pending', approve: 'confirmed', decline: 'open' } as const

let seq = 0
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${seq++}`
let unsubscribe: (() => void) | null = null

interface StoreState {
  currentUserId: string
  role: Role
  backend: 'mock' | 'supabase'
  availabilitySaving: boolean
  saveAvailability: (value: Availability) => Promise<string | null>
  loadError: string | null
  hydrated: boolean
  companies: Company[]
  activeCompanyId: string
  audit: AuditEntry[]
  shifts: Shift[]
  notifications: AppNotification[]
  swaps: SwapRequest[]
  leaves: LeaveRequest[]
  threads: ChatThread[]
  recognition: Recognition[]
  announcements: Announcement[]
  toasts: Toast[]
  clock: ClockState
  timeEntries: TimeEntry[]
  clockSaving: boolean
  clockUnavailable: boolean

  hydrate: () => Promise<void>
  stopRealtime: () => void

  switchCompany: (id: string) => Promise<void>
  createCompany: (name: string) => Promise<Company | null>
  joinCompany: (code: string) => Promise<Company | null>

  setRole: (role: Role) => void
  addToast: (t: Omit<Toast, 'id'>) => void
  dismissToast: (id: string) => void

  pickUpShift: (shiftId: string) => Promise<boolean>
  decidePickup: (shiftId: string, expectedEmployeeId: string, approve: boolean) => Promise<boolean>
  releaseShift: (shiftId: string) => void
  creatingCapacity: boolean
  createCapacity: (plan: CapacityPlan | WeekBatch) => Promise<string | null>
  applyingCoverage: boolean
  applyCoverage: (monday: string, plan: Assignment[]) => Promise<string | null>
  discardDraft: (original: Shift) => Promise<string | null>
  saveDraft: (draft: Shift, original?: Shift) => Promise<string | null>
  exchangeSaving: boolean
  submitExchange: (command: ExchangeCommand) => Promise<string | null>

  leaveSaving: boolean
  requestLeave: (input: LeaveInput) => Promise<string | null>
  submitLeave: (command: LeaveCommand) => Promise<string | null>

  notify: (n: { kind: NotificationKind; title: string; body: string; actorId?: string }) => void
  markRead: (id: string) => void
  markAllRead: () => void

  sendMessage: (threadId: string, body: string) => void
  readThread: (threadId: string) => void
  addRecognition: (toId: string, message: string) => void
  changeRosterWeek: (monday: string, action: RosterAction) => Promise<number | null>

  clockIn: (locationId: string) => Promise<boolean>
  clockOut: () => Promise<boolean>
  toggleBreak: () => Promise<boolean>
}

const initialClock = clockFrom()

export const useStore = create<StoreState>()(
  persist(
    (set, get) => {
      const logAudit = (action: AuditAction, entity: string, entityId: string | null, summary: string) => {
        const entry: AuditEntry = {
          id: uid('au'),
          companyId: get().activeCompanyId,
          actorId: get().currentUserId,
          action,
          entity,
          entityId,
          summary,
          createdAt: new Date().toISOString(),
        }
        set((s) => ({ audit: [entry, ...s.audit].slice(0, 200) }))
        remote.writeAudit(entry)
      }

      const changePickup = async (action: PickupAction, shiftId: string, employeeId: string): Promise<boolean> => {
        const { activeCompanyId, currentUserId, role, backend, shifts } = get()
        const reviewing = action !== 'request'
        if (reviewing && role === 'employee') {
          get().addToast({ title: pickupMessages.reviewer, kind: 'error' })
          return false
        }

        let result: PickupResult
        if (backend === 'supabase') {
          try {
            result = await managePickup(activeCompanyId, shiftId, employeeId, currentUserId, action)
          } catch (error) {
            console.error('[supabase] managePickup', error)
            if (get().activeCompanyId === activeCompanyId) {
              get().addToast({ title: 'Couldn’t confirm the change', description: 'Refresh the roster before trying again.', kind: 'error' })
            }
            return false
          }
          if (get().activeCompanyId !== activeCompanyId || get().currentUserId !== currentUserId) return false
          // A refresh that started before the receipt may still contain the old shift.
          ++refreshVersion
        } else {
          const shift = shifts.find((s) => s.id === shiftId)
          const actor = getEmployee(currentUserId)
          const employee = getEmployee(employeeId)
          if (!employee || !actor || (reviewing && actor.role === 'employee')) {
            get().addToast({ title: reviewing ? pickupMessages.reviewer : pickupMessages.employee, kind: 'error' })
            return false
          }
          if (!reviewing && shift?.status === 'pending' && shift.employeeId === employeeId) return true
          const issue = reviewing
            ? reviewIssue(shift, shifts, employeeId, action === 'approve', new Date(), get().leaves)
            : pickupIssue(shift, shifts, employeeId, new Date(), get().leaves)
          if (!shift || issue) {
            get().addToast({ title: issue ?? pickupMessages.unavailable, kind: 'error' })
            return false
          }
          const createdAt = new Date().toISOString()
          const title = pickupTitles[action]
          const summary = `${title} · ${employee.name} · ${positionName(shift.positionId)} · ${shift.date}`
          result = {
            shift: { ...shift, status: pickupStatuses[action], employeeId: action === 'decline' ? null : employeeId },
            notification: {
              id: uid('n'), kind: action === 'approve' ? 'shift-approved' : 'shift-picked',
              title, body: summary, actorId: currentUserId, createdAt, read: false,
            },
            audit: {
              id: uid('au'), companyId: activeCompanyId, entity: 'shift', entityId: shiftId,
              action: 'shift.pickup', actorId: currentUserId, summary, createdAt,
            },
          }
        }

        const { shift, notification, audit, issue } = result
        set((s) => ({
          shifts: shift ? s.shifts.map((item) => item.id === shift.id ? shift : item) : s.shifts,
          notifications: notification ? [notification, ...s.notifications.filter((item) => item.id !== notification.id)] : s.notifications,
          audit: audit ? [audit, ...s.audit.filter((item) => item.id !== audit.id)].slice(0, 200) : s.audit,
        }))
        get().addToast({ title: issue ?? pickupTitles[action], kind: issue ? 'error' : 'success' })
        return !issue
      }

      let loadVersion = 0
      let refreshVersion = 0
      let syncFailed = false

      const refreshOps = async () => {
        const companyId = get().activeCompanyId
        const version = ++refreshVersion
        try {
          const [ops, audit] = await Promise.all([fetchOperational(companyId), fetchAudit(companyId)])
          if (version !== refreshVersion || companyId !== get().activeCompanyId) return
          if (ops) {
            const reconnect = ops.clockUnavailable !== undefined && ops.clockUnavailable !== get().clockUnavailable
            set({ ...ops, audit, clock: clockFrom(activeEntry(ops.timeEntries, get().currentUserId)) })
            if (reconnect) restartRealtime()
          }
          syncFailed = false
        } catch {
          if (version !== refreshVersion || companyId !== get().activeCompanyId || syncFailed) return
          syncFailed = true
          get().addToast({ title: 'Couldn’t refresh the roster', description: 'Your last loaded schedule is still available.', kind: 'warning' })
        }
      }

      const restartRealtime = () => {
        ++refreshVersion
        unsubscribe?.()
        syncFailed = false
        unsubscribe = isSupabaseEnabled ? subscribeOperational(get().activeCompanyId, refreshOps, get().clockUnavailable) : null
      }

      const punch = async (action: ClockAction, locationId: string | null = null) => {
        const state = get()
        if (!state.hydrated || state.clockSaving || state.clockUnavailable) return false
        const { activeCompanyId: company, currentUserId: employee, backend } = state
        const current = activeEntry(state.timeEntries, employee)
        if (action === 'in' ? current || !getReferenceData().locations.some((l) => l.id === locationId) : !current) {
          state.addToast({ title: 'Check the current clock and location.', kind: 'error' })
          return false
        }
        const version = workspaceVersion
        set({ clockSaving: true })
        try {
          let entry: TimeEntry
          let activity: AuditEntry
          if (backend === 'supabase') {
            const receipt = await recordClockEvent(company, employee, action, locationId, current)
            if (version !== workspaceVersion) return false
            entry = receipt.entry
            activity = receipt.audit
            ++refreshVersion
          } else {
            const at = Date.now()
            entry = action === 'in'
              ? { id: uid('time'), employeeId: employee, locationId: locationId!, start: at, end: null, breaks: [], version: 1 }
              : tickEntry(current!, action, at)
            const location = getReferenceData().locations.find((l) => l.id === entry.locationId)
            activity = {
              id: uid('au'), companyId: company, actorId: employee, action: 'clock.' + action,
              entity: 'time_entry', entityId: entry.id, createdAt: new Date(at).toISOString(),
              summary: clockLabels[action] + ' at ' + (location?.name ?? 'previous location'),
            }
          }
          const existing = get().timeEntries.find((e) => e.id === entry.id)
          if (existing && existing.version > entry.version) return false
          const timeEntries = [entry, ...get().timeEntries.filter((e) => e.id !== entry.id)]
          const next = {
            timeEntries, clock: clockFrom(activeEntry(timeEntries, employee)),
            audit: [activity, ...get().audit.filter((a) => a.id !== activity.id)].slice(0, 200),
          }
          if (backend === 'mock') saveDemoWorkspace({ ...demoSession.workspaces[company], ...next }, true)
          set(next)
          get().addToast({ title: clockLabels[action], kind: 'success' })
          return true
        } catch (error) {
          if (version !== workspaceVersion) return false
          if (backend === 'supabase') await refreshOps()
          if (version !== workspaceVersion) return false
          get().addToast({
            title: (error as { code?: string })?.code === '40001' ? 'Clock changed on another device' : 'Clock update failed',
            description: backend === 'mock' ? 'Check browser storage and your device time.' : 'Check the latest time entry before retrying.',
            kind: 'error',
          })
          return false
        } finally {
          if (version === workspaceVersion) set({ clockSaving: false })
        }
      }

      let workspaceVersion = 0
      const demoSeed: DemoWorkspace = {
        timeEntries: [],
        company: DEMO_COMPANY, reference: DEMO_REFERENCE, shifts: SHIFTS, swaps: SWAP_REQUESTS,
        leaves: LEAVE_REQUESTS, notifications: NOTIFICATIONS, announcements: ANNOUNCEMENTS,
        threads: CHAT_THREADS, recognition: RECOGNITION, audit: [], clock: initialClock,
      }

      const applyWorkspace = (workspace: DemoWorkspace, companies: Company[]) => {
        const { reference, company, ...data } = workspace
        const user = reference.employees.find((e) => e.id === company.ownerEmployeeId) ?? reference.employees[0]
        if (!user) throw new Error('This workspace has no employee roster. Load its seed data, then try again.')
        ++workspaceVersion
        const timeEntries = !isSupabaseEnabled && !data.timeEntries?.length
          ? restoreClock(data.clock, user.id)
          : data.timeEntries
        setReferenceData(reference)
        setActiveCompany(company.id)
        set({
          ...data, companies, creatingCapacity: false, exchangeSaving: false, leaveSaving: false, applyingCoverage: false, availabilitySaving: false, currentUserId: user.id, activeCompanyId: company.id, hydrated: true, loadError: null,
          timeEntries, clock: clockFrom(activeEntry(timeEntries, user.id)), clockSaving: false,
          clockUnavailable: data.clockUnavailable ?? get().clockUnavailable,
        })
        restartRealtime()
      }

      const loadCompany = async (company: Company, companies: Company[], version: number) => {
        if (!isSupabaseEnabled) {
          const workspace = demoSession.workspaces[company.id] ?? {
            ...demoSeed, clock: company.id === get().activeCompanyId ? get().clock : initialClock,
          }
          applyWorkspace(workspace, companies)
          return true
        }
        const [reference, ops, audit] = await Promise.all([
          fetchReference(company.id), fetchOperational(company.id), fetchAudit(company.id),
        ])
        if (version !== loadVersion) return false
        if (!reference || !ops) throw new Error('Unable to load workspace')
        applyWorkspace({ reference, company, ...ops, audit, clock: initialClock }, companies)
        return true
      }

      return {
        currentUserId: CURRENT_USER_ID,
        availabilitySaving: false,
        role: 'manager',
        backend: isSupabaseEnabled ? 'supabase' : 'mock',
        loadError: null,
        hydrated: false,
        companies: [DEMO_COMPANY],
        activeCompanyId: 'c-demo',
        audit: [],
        shifts: SHIFTS,
        notifications: NOTIFICATIONS,
        swaps: SWAP_REQUESTS,
        leaves: LEAVE_REQUESTS,
        threads: CHAT_THREADS,
        recognition: RECOGNITION,
        announcements: ANNOUNCEMENTS,
        toasts: [],
        clock: initialClock,
        timeEntries: [],
        clockSaving: false,
        clockUnavailable: false,

        hydrate: async () => {
          const version = ++loadVersion
          set({ loadError: null })
          try {
            const companies = isSupabaseEnabled ? await fetchCompanies()
              : [DEMO_COMPANY, ...Object.values(demoSession.workspaces).map((w) => w.company).filter((c) => c.id !== DEMO_COMPANY.id)]
            if (version !== loadVersion) return
            if (!companies.length) throw new Error('No workspaces found. Apply the database migrations and seed the roster, then try again.')
            const preferred = isSupabaseEnabled ? get().activeCompanyId : demoSession.activeId
            await loadCompany(companies.find((c) => c.id === preferred) ?? companies[0], companies, version)
          } catch (error) {
            if (version === loadVersion) set({ hydrated: false, loadError: error instanceof Error ? error.message : 'Check the connection and Supabase configuration, then try again.' })
          }
        },
        stopRealtime: () => {
          ++loadVersion
          ++refreshVersion
          unsubscribe?.()
          unsubscribe = null
        },

        switchCompany: async (id) => {
          const { companies, activeCompanyId } = get()
          const version = ++loadVersion
          const company = companies.find((c) => c.id === id)
          if (!company || id === activeCompanyId) return
          try {
            if (await loadCompany(company, companies, version)) {
              get().addToast({ title: `Switched to ${company.name}`, kind: 'info' })
            }
          } catch {
            if (version === loadVersion) get().addToast({ title: 'Couldn’t open that workspace', description: 'Check its roster and try again.', kind: 'error' })
          }
        },

        createCompany: async (name) => {
          const version = ++loadVersion
          try {
            const { company, reference, shifts, welcome, auditEntry } = await apiCreateCompany(name)
            const companies = [...get().companies.filter((c) => c.id !== company.id), company]
            const workspace = {
              company, reference, shifts, audit: [auditEntry], notifications: [welcome],
              timeEntries: [], swaps: [], leaves: [], threads: [], recognition: [], announcements: [], clock: initialClock,
            }
            if (version === loadVersion) {
              applyWorkspace(workspace, companies)
              get().addToast({ title: `${company.name} is ready`, description: `Invite code ${company.joinCode}`, kind: 'success' })
            } else {
              if (!isSupabaseEnabled) demoSession.workspaces[company.id] = workspace
              set({ companies })
            }
            return company
          } catch {
            get().addToast({ title: 'Couldn’t create the workspace', description: 'Check your connection and database migrations.', kind: 'error' })
            return null
          }
        },

        joinCompany: async (code) => {
          const version = ++loadVersion
          try {
            const normalized = code.trim().toUpperCase()
            const company = isSupabaseEnabled ? await apiJoinCompany(normalized) : get().companies.find((c) => c.joinCode === normalized)
            if (version !== loadVersion) return null
            if (!company) {
              get().addToast({ title: 'No workspace found', description: 'Double-check the invite code.', kind: 'error' })
              return null
            }
            const companies = get().companies.some((c) => c.id === company.id) ? get().companies : [...get().companies, company]
            if (!await loadCompany(company, companies, version)) return null
            logAudit('member.join', 'company', company.id, `Joined ${company.name}`)
            get().addToast({ title: `Joined ${company.name}`, kind: 'success' })
            return company
          } catch {
            if (version === loadVersion) get().addToast({ title: 'Couldn’t join that workspace', kind: 'error' })
            return null
          }
        },

        setRole: (role) => set({ role }),

        addToast: (t) => {
          const id = uid('toast')
          set((s) => ({ toasts: [...s.toasts, { ...t, id }] }))
          setTimeout(() => get().dismissToast(id), 4200)
        },
        dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),

        pickUpShift: (shiftId) => changePickup('request', shiftId, get().currentUserId),
        decidePickup: (shiftId, employeeId, approve) => changePickup(approve ? 'approve' : 'decline', shiftId, employeeId),

        releaseShift: (shiftId) => {
          set((s) => ({
            shifts: s.shifts.map((sh) => (sh.id === shiftId ? { ...sh, employeeId: null, status: 'open' as const } : sh)),
          }))
          remote.updateShift(shiftId, { employee_id: null, status: 'open' })
          logAudit('shift.release', 'shift', shiftId, 'Released a shift to the marketplace')
        },

        discardDraft: async (original) => {
          const { activeCompanyId, currentUserId, role, backend, shifts } = get()
          const actor = getEmployee(currentUserId)
          if (!actor || actor.role === 'employee' || role === 'employee') return 'Only managers can discard drafts.'
          const current = shifts.find((s) => s.id === original.id)
          if (!current || current.status !== 'draft' || current.updatedAt !== original.updatedAt) return 'This draft has changed. Reopen the roster.'
          const version = loadVersion
          try {
            const audit: AuditEntry = backend === 'supabase'
              ? await discardRosterDraft(activeCompanyId, currentUserId, original)
              : { id: uid('au'), actorId: currentUserId, companyId: activeCompanyId, action: 'shift.discard',
                  entity: 'shift', entityId: original.id, createdAt: new Date().toISOString(),
                  summary: `Removed draft for ${original.date}.` }
            if (version !== loadVersion || activeCompanyId !== get().activeCompanyId) return 'Workspace changed.'
            const next = { shifts: get().shifts.filter((s) => s.id !== original.id),
              audit: [audit, ...get().audit.filter((e) => e.id !== audit.id)].slice(0, 200) }
            if (backend === 'mock') saveDemoWorkspace({ ...demoSession.workspaces[activeCompanyId], ...next }, true)
            else ++refreshVersion
            set(next)
            get().addToast({ title: 'Draft removed', kind: 'info' })
            return null
          } catch {
            if (backend === 'supabase' && version === loadVersion) void refreshOps()
            return 'Couldn’t remove this draft. Check the latest roster and try again.'
          }
        },

        saveDraft: async (draft, original) => {
          const { activeCompanyId, currentUserId, role, backend, shifts, leaves, hydrated } = get()
          const actor = getEmployee(currentUserId)
          if (!hydrated || !actor || role === 'employee' || actor.role === 'employee') return 'Only managers can change the roster.'
          const existing = original && shifts.find((s) => s.id === original.id)
          const stale = 'This shift changed. Reopen it to see the latest details.'
          if (original && (!existing || existing.updatedAt !== original.updatedAt || existing.status !== original.status
            || !['draft', 'open', 'published', 'confirmed'].includes(existing.status))) return stale
          const reference = getReferenceData()
          const position = reference.positions.find((p) => p.id === draft.positionId)
          if (!position || !reference.locations.some((l) => l.id === draft.locationId)
            || (draft.employeeId && !getEmployee(draft.employeeId))) return 'Choose a role, location and team member from this workspace.'
          const shift: Shift = {
            ...existing, id: existing?.id ?? uid('shift'), date: draft.date, start: draft.start, end: draft.end,
            breakMin: draft.breakMin ?? 0, positionId: position.id, departmentId: position.departmentId,
            locationId: draft.locationId, employeeId: draft.employeeId, status: 'draft', note: draft.note?.trim(),
            requiredSkills: existing?.positionId === position.id ? existing.requiredSkills : [],
            distanceMi: existing?.locationId === draft.locationId ? existing.distanceMi : undefined,
            updatedAt: uid('revision'),
          }
          const issue = draftIssue(shift, shifts, leaves)
          if (issue) return issue
          const version = loadVersion
          let saved = shift
          let audit: AuditEntry
          if (backend === 'supabase') {
            try {
              const result = await saveRosterDraft(activeCompanyId, currentUserId, shift, existing)
              if (version !== loadVersion || get().activeCompanyId !== activeCompanyId) return 'Workspace changed.'
              ++refreshVersion
              saved = result.shift
              audit = result.audit
            } catch (error) {
              if (version === loadVersion) void refreshOps()
              const code = (error as { code?: string })?.code
              if (code === '40001') return stale
              if (code === '23P01') return 'The employee has another booking or approved leave. Choose someone else.'
              return 'Couldn’t save this draft. Check your connection and try again.'
            }
          } else {
            audit = { id: uid('au'), companyId: activeCompanyId, actorId: currentUserId, action: 'shift.draft',
              entity: 'shift', entityId: shift.id, createdAt: new Date().toISOString(),
              summary: `${existing ? 'Updated' : 'Created'} ${position.name} draft for ${shift.date}.` }
          }
          const next = { shifts: [...get().shifts.filter((s) => s.id !== saved.id), saved],
            audit: [audit, ...get().audit.filter((a) => a.id !== audit.id)].slice(0, 200) }
          if (backend === 'mock') {
            try { saveDemoWorkspace({ ...demoSession.workspaces[activeCompanyId], ...next }, true) }
            catch { return 'Couldn’t save in this tab. Check browser storage and try again.' }
          }
          set(next)
          get().addToast({ title: 'Draft saved', description: 'Publish the week to share the change.', kind: 'success' })
          return null
        },

        exchangeSaving: false,
        submitExchange: async (command) => {
          const { activeCompanyId: company, backend, shifts, swaps, leaves, exchangeSaving, hydrated } = get()
          if (!hydrated || exchangeSaving) return 'Wait for the current changes to finish saving.'
          const data = { shifts, swaps, leaves, employees: getReferenceData().employees, now: new Date() }
          const issue = exchangeIssue(data, command)
          if (issue) return issue
          const version = workspaceVersion
          set({ exchangeSaving: true })
          try {
            const receipt = backend === 'supabase' ? await manageExchange(company,command) : demoExchange(data,command,company,uid)
            if (version !== workspaceVersion) return 'Workspace changed.'
            if (backend === 'supabase') ++refreshVersion
            const current = get()
            const changes = new Map(receipt.shifts.map((s) => [s.id, s]))
            const next = {
              shifts: current.shifts.map((s) => changes.get(s.id) ?? s),
              swaps: [...receipt.swaps, ...current.swaps.filter((s) => !receipt.swaps.some((o) => o.id === s.id))],
              notifications: [receipt.notification, ...current.notifications.filter((n) => n.id !== receipt.notification.id)],
              audit: [receipt.audit, ...current.audit.filter((a) => a.id !== receipt.audit.id)].slice(0,200),
            }
            if (backend === 'mock') saveDemoWorkspace({ ...demoSession.workspaces[company], ...next }, true)
            set(next)
            get().addToast({ title: exchangeTitles[command.action], kind: 'success' })
            return null
          } catch (err) {
            if (version !== workspaceVersion) return 'Workspace changed.'
            if (backend === 'mock') return 'Couldn’t save changes. Check browser storage.'
            const code = (err as { code?: string })?.code
            if (code === 'PGRST202' || code === '42883') return 'Apply the shift exchange migration in Supabase first.'
            await refreshOps()
            if (code === '40001') return staleOffer
            if (code === '23P01') return 'These shifts no longer fit both schedules.'
            return 'Couldn’t confirm this change. Review the latest roster before trying again.'
          } finally {
            if (version === workspaceVersion) set({ exchangeSaving: false })
          }
        },

        saveAvailability: async (value) => {
          const { activeCompanyId, currentUserId, backend, hydrated, availabilitySaving } = get()
          const employee = getEmployee(currentUserId)
          if (!employee || !hydrated) return 'Wait for your workspace to finish loading.'
          if (availabilitySaving) return 'Your availability is already being saved.'
          const reference = getReferenceData()
          const issue = availabilityIssue(value, reference.locations, employee.availability)
          if (issue) return issue

          const stillActive = () => get().activeCompanyId === activeCompanyId && getEmployee(get().currentUserId) === employee
          set({ availabilitySaving: true })
          try {
            const availability = backend === 'supabase'
              ? await updateAvailability(activeCompanyId, currentUserId, value)
              : structuredClone(value)
            if (!stillActive()) return 'Workspace changed.'
            const employees = reference.employees.map((item) => item.id === currentUserId ? { ...item, availability } : item)
            const updated = { ...reference, employees }
            if (backend === 'mock') {
              const workspace = demoSession.workspaces[activeCompanyId]
              saveDemoWorkspace({ ...workspace, reference: updated }, true)
            }
            setReferenceData(updated)
          } catch {
            if (stillActive()) set({ availabilitySaving: false })
            return backend === 'mock'
              ? 'Couldn’t save in this tab. Check your browser storage and try again.'
              : 'Couldn’t save availability. Check your connection and try again.'
          }
          set({ availabilitySaving: false })
          get().addToast({ title: 'Availability saved', kind: 'success' })
          return null
        },

        leaveSaving: false,
        requestLeave: (input) => get().submitLeave({ action: 'request', input }),
        submitLeave: async (command) => {
          const { activeCompanyId: company, currentUserId: actor, role, backend, shifts, leaves, swaps, hydrated, leaveSaving } = get()
          const person = getEmployee(actor)
          if (!person || !hydrated) return 'Wait for the roster to load.'
          if (leaveSaving) return 'Already saving a request.'
          const manager = role !== 'employee' && person.role !== 'employee'
          const now = new Date()
          const issue = command.action === 'request'
            ? leaveIssue(command.input, actor, leaves, iso(now))
            : decisionIssue(command, actor, manager, getReferenceData().employees, shifts, leaves, now)
          if (issue) return issue
          const version = workspaceVersion
          set({ leaveSaving: true })
          try {
            const receipt = backend === 'supabase' ? await manageLeave(company, actor, command) : demoLeave(command, company, actor, swaps, uid)
            if (version !== workspaceVersion) return 'Workspace changed.'
            if (backend === 'supabase') ++refreshVersion
            const current = get()
            const changes = new Map(receipt.shifts.map((s) => [s.id, s]))
            const updates = new Map(receipt.swaps.map((s) => [s.id, s]))
            const next = {
              shifts: current.shifts.map((s) => changes.get(s.id) ?? s),
              swaps: current.swaps.map((s) => updates.get(s.id) ?? s),
              leaves: [receipt.request, ...current.leaves.filter((l) => l.id !== receipt.request.id)],
              notifications: [...receipt.notifications, ...current.notifications.filter((n) => !receipt.notifications.some((r) => n.id === r.id))],
              audit: [...receipt.audit, ...current.audit.filter((a) => !receipt.audit.some((r) => a.id === r.id))].slice(0, 200),
            }
            if (backend === 'mock') saveDemoWorkspace({ ...demoSession.workspaces[company], ...next }, true)
            set(next)
            get().addToast({ title: leaveTitles[command.action], kind: 'success' })
            return null
          } catch (error) {
            if (version !== workspaceVersion) return 'Workspace changed.'
            if (backend === 'mock') return 'Couldn’t save changes. Check browser storage.'
            const code = (error as { code?: string })?.code
            if (code === 'PGRST202' || code === '42883') return 'Apply the leave management migration in Supabase before saving.'
            await refreshOps()
            if (code === '40001') return changed
            if (code === '23P01') return 'The dates or cover assignments conflict. Refresh the workspace to review availability.'
            if (code === '42501') return 'You cannot make this change for this employee.'
            return 'Couldn’t confirm this change. Check the latest roster before trying again.'
          } finally {
            if (version === workspaceVersion) set({ leaveSaving: false })
          }
        },

        notify: (n) => {
          const row: AppNotification = { id: uid('n'), createdAt: new Date().toISOString(), read: false, ...n }
          set((s) => ({ notifications: [row, ...s.notifications] }))
          remote.insertNotification(row)
        },
        markRead: (id) => {
          set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }))
          remote.markRead(id)
        },
        markAllRead: () => {
          set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }))
          remote.markAllRead()
        },

        sendMessage: (threadId, body) => {
          const msg = { id: uid('m'), senderId: get().currentUserId, body, createdAt: new Date().toISOString() }
          set((s) => ({ threads: s.threads.map((t) => (t.id === threadId ? { ...t, messages: [...t.messages, msg] } : t)) }))
          remote.insertMessage(threadId, msg)
        },
        readThread: (threadId) => {
          set((s) => ({ threads: s.threads.map((t) => (t.id === threadId ? { ...t, unread: 0 } : t)) }))
          remote.readThread(threadId)
        },

        addRecognition: (toId, message) => {
          const row: Recognition = { id: uid('r'), fromId: get().currentUserId, toId, message, createdAt: new Date().toISOString(), reactions: 0 }
          set((s) => ({ recognition: [row, ...s.recognition] }))
          get().addToast({ title: 'Recognition posted 🎉', kind: 'success' })
          remote.insertRecognition(row)
        },

        creatingCapacity: false,
        createCapacity: async (plan) => {
          const { activeCompanyId: company, currentUserId: actor, role, hydrated, backend, shifts, creatingCapacity } = get()
          const { locations, positions } = getReferenceData()
          const site = locations.find((l) => l.id === plan.locationId)
          const weekly = 'rows' in plan
          const job = weekly ? null : positions.find((p) => p.id === plan.positionId)
          const manager = getEmployee(actor)
          if (!hydrated || !manager || role === 'employee' || manager.role === 'employee') return 'Manager access required.'
          if (creatingCapacity) return 'A plan is already saving.'
          if (!site || (!weekly && (!job || job.rate !== plan.rate))) return staleCapacity
          const issue = weekly ? weekIssue({
            positions,employees:getReferenceData().employees,shifts,leaves:get().leaves,
            locationId:site.id,monday:plan.monday,now:new Date(),
          },plan.rows) : capacityIssue(plan,shifts,new Date())
          if (issue) return issue
          const version = workspaceVersion
          set({ creatingCapacity:true })
          try {
            let result: Awaited<ReturnType<typeof commitCapacity>>
            if (backend === 'supabase') {
              result = weekly ? await commitBuilder(company,actor,plan) : await commitCapacity(company,actor,plan)
              if (version !== workspaceVersion) return 'Workspace changed.'
              ++refreshVersion
            } else if (weekly) {
              const count = plan.rows.length
              result = {
                shifts:plan.rows.map(({ date,start,end,breakMin,employeeId,positionId,departmentId,requiredSkills }) => ({
                  id:uid('s'),updatedAt:uid('revision'),locationId:site.id,date,start,end,breakMin,
                  employeeId,positionId,departmentId,requiredSkills,status:'draft',
                })),
                audit:{ id:uid('au'),companyId:company,actorId:actor,action:'shift.draft',entity:'roster',entityId:plan.monday,
                  createdAt:new Date().toISOString(),summary:site.name + ' · Added ' + count +
                    (count === 1 ? ' draft shift' : ' draft shifts') + ' for the week of ' + plan.monday + '.' },
              }
            } else {
              const count = plan.drafts.length
              result = {
                shifts: plan.drafts.map(({ start,end }) => ({
                  id:uid('s'), updatedAt:uid('revision'), date:plan.date, start,end, breakMin:0,
                  employeeId:null, status:'draft', locationId:site.id, positionId:job!.id, departmentId:job!.departmentId, requiredSkills:[],
                })),
                audit:{ id:uid('au'), companyId:company, actorId:actor, action:'shift.draft', entity:'location', entityId:site.id,
                  createdAt:new Date().toISOString(), summary: site.name + ' · ' + plan.date + ' · Added ' + count +
                    (count === 1 ? ' draft shift' : ' draft shifts') + ' for a target of ' + plan.target + '.' },
              }
            }
            const ids = new Set(result.shifts.map((s) => s.id))
            const next = {
              shifts:[...get().shifts.filter((s) => !ids.has(s.id)),...result.shifts],
              audit:[result.audit,...get().audit.filter((a) => a.id !== result.audit.id)].slice(0,200),
            }
            if (backend === 'mock') saveDemoWorkspace({ ...demoSession.workspaces[company], ...next },true)
            set(next)
            get().addToast({ title:'Drafts saved', description:result.audit.summary, kind:'success' })
            return null
          } catch (error) {
            if (version !== workspaceVersion) return 'Workspace changed.'
            if (backend === 'mock') return 'Unable to save drafts. Check browser storage.'
            const code = (error as {code?:string}).code
            if (code === 'PGRST202' || code === '42883') return weekly ? 'Apply the weekly builder migration in Supabase first.' : 'Apply the location capacity migration in Supabase first.'
            await refreshOps()
            if (weekly && (code === '40001' || code === '23P01')) return refreshWeek
            return code === '40001' ? staleCapacity : 'Couldn’t confirm the drafts. Check the schedule before retrying.'
          } finally {
            if (version === workspaceVersion) set({ creatingCapacity:false })
          }
        },

        applyingCoverage: false,
        applyCoverage: async (monday, plan) => {
          const { activeCompanyId: company, currentUserId: actor, backend, role, hydrated, applyingCoverage, shifts, leaves } = get()
          const manager = getEmployee(actor)
          if (!hydrated || !manager || manager.role === 'employee' || role === 'employee') return 'Manager access required.'
          if (applyingCoverage) return 'Already applying a plan.'
          const issue = coverageIssue({ monday, employees: getReferenceData().employees, shifts, leaves, now: new Date() }, plan)
          if (issue) return issue
          const version = workspaceVersion
          set({ applyingCoverage: true })
          try {
            let receipt: Required<RosterChanges>
            if (backend === 'supabase') {
              receipt = await commitCoverage(company, actor, monday, plan)
              if (version !== workspaceVersion) return 'Workspace changed.'
              ++refreshVersion
            } else {
              const createdAt = new Date().toISOString()
              const summary = `Filled ${plan.length} open ${plan.length === 1 ? 'shift' : 'shifts'} for the week of ${monday}.`
              const current = new Map(shifts.map((s) => [s.id, s]))
              receipt = {
                shifts: plan.map(({ shift, employeeId }) => ({
                  ...current.get(shift.id)!, status: 'published', employeeId, updatedAt: uid('revision'),
                })),
                audit: { id: uid('au'), actorId: actor, companyId: company, action: 'shift.coverage', entity: 'roster', entityId: monday, createdAt, summary },
                notification: { id: uid('n'), actorId: actor, kind: 'roster', title: 'Coverage updated', body: summary, createdAt, read: false },
              }
            }
            const changed = new Map(receipt.shifts.map((s) => [s.id, s]))
            const next = {
              shifts: get().shifts.map((s) => changed.get(s.id) ?? s),
              audit: [receipt.audit, ...get().audit.filter((a) => a.id !== receipt.audit.id)].slice(0, 200),
              notifications: [receipt.notification, ...get().notifications.filter((n) => n.id !== receipt.notification.id)],
            }
            if (backend === 'mock') saveDemoWorkspace({ ...demoSession.workspaces[company], ...next }, true)
            set(next)
            get().addToast({ title: 'Coverage updated', description: receipt.audit.summary, kind: 'success' })
            return null
          } catch (error) {
            if (version !== workspaceVersion) return 'Workspace changed.'
            if (backend === 'mock') return 'Unable to save the plan. Check browser storage.'
            const code = (error as { code?: string }).code
            if (code === 'PGRST202' || code === '42883') return 'Apply the coverage plan migration in Supabase before saving.'
            await refreshOps()
            if (code === '23P01' || code === '40001') return 'A shift or employee changed. Reload to refresh availability and review the plan again.'
            return 'Unable to confirm coverage. Check the latest schedule before retrying.'
          } finally {
            if (version === workspaceVersion) set({ applyingCoverage: false })
          }
        },

        changeRosterWeek: async (monday, action) => {
          const { activeCompanyId, currentUserId, backend, shifts, role } = get()
          const actor = getEmployee(currentUserId)
          if (!isRosterMonday(monday) || role === 'employee' || !actor || actor.role === 'employee') {
            get().addToast({ title: 'A workspace manager and a valid roster week are required.', kind: 'error' })
            return null
          }
          const end = Date.parse(monday) + 7 * 86400000
          const drafts = shifts.filter((s) => s.status === 'draft' && s.date >= monday && Date.parse(s.date) < end)
          if (action === 'publish') {
            const blocked = drafts.find((s) => draftIssue(s, shifts, get().leaves))
            if (blocked) {
              get().addToast({ title: 'Resolve draft conflicts before publishing.', kind: 'error' })
              return null
            }
          }
          let result: RosterChanges
          if (backend === 'supabase') {
            try {
              result = action === 'publish'
                ? await manageRosterWeek(activeCompanyId, currentUserId, monday, action, drafts)
                : await manageRosterWeek(activeCompanyId, currentUserId, monday, action)
            } catch (error) {
              if (get().activeCompanyId === activeCompanyId) {
                const changed = ['40001', '23P01'].includes((error as { code?: string })?.code ?? '')
                if (changed) void refreshOps()
                get().addToast({ title: 'Couldn’t update the roster', description: changed ? 'The roster changed. Review the latest drafts before publishing.' : 'Check your connection and try again.', kind: 'error' })
              }
              return null
            }
            if (get().activeCompanyId !== activeCompanyId || get().currentUserId !== currentUserId) return null
            ++refreshVersion
          } else {
            const changed = changeDemoWeek(shifts, monday, action, () => uid('shift'))
            result = { shifts: changed }
            if (changed.length) {
              const createdAt = new Date().toISOString()
              const summary = `${action === 'copy' ? 'Copied' : 'Published'} ${changed.length} ${changed.length === 1 ? 'shift' : 'shifts'} for the week of ${monday}.`
              result.audit = { id: uid('au'), companyId: activeCompanyId, actorId: currentUserId,
                action: 'shift.' + action, entity: 'roster', entityId: monday, summary, createdAt }
              if (action === 'publish') result.notification = { id: uid('n'), actorId: currentUserId,
                kind: 'roster', title: 'Roster published', body: summary, createdAt, read: false }
            }
          }
          const changes = new Map(result.shifts.map((shift) => [shift.id, shift]))
          if (changes.size) {
            set((s) => ({
              shifts: [...s.shifts.filter((shift) => !changes.has(shift.id)), ...result.shifts],
              audit: result.audit ? [result.audit, ...s.audit.filter((e) => e.id !== result.audit!.id)].slice(0, 200) : s.audit,
              notifications: result.notification ? [result.notification, ...s.notifications.filter((n) => n.id !== result.notification!.id)] : s.notifications,
            }))
          }
          const count = changes.size
          get().addToast({
            title: action === 'copy'
              ? `${count} draft ${count === 1 ? 'shift' : 'shifts'} copied`
              : `${count} ${count === 1 ? 'shift' : 'shifts'} published`,
            description: `Week beginning ${monday}`, kind: count ? 'success' : 'info',
          })
          return count
        },

        clockIn: (locationId) => punch('in', locationId),
        clockOut: () => punch('out'),
        toggleBreak: () => punch(get().clock.onBreak ? 'resume' : 'pause'),
      }
    },
    {
      name: 'cadence-store',
      version: 5,
      storage: createJSONStorage(() => localStorage),
      migrate: (persisted) => persisted as Partial<StoreState>,
      partialize: (s) => isSupabaseEnabled
        ? { role: s.role, activeCompanyId: s.activeCompanyId }
        : { role: s.role },
    },
  ),
)

// Keep demo edits through a reload and never cache a connected roster in browser storage.
if (!isSupabaseEnabled) {
  useStore.subscribe((state, previous) => {
    if (!state.hydrated || state.backend !== 'mock') return
    const keys = ['activeCompanyId', 'companies', 'audit', 'clock', 'timeEntries', 'shifts', 'notifications', 'swaps', 'leaves', 'threads', 'recognition', 'announcements'] as const
    if (previous.hydrated && keys.every((key) => state[key] === previous[key])) return
    const company = state.companies.find((item) => item.id === state.activeCompanyId)
    if (!company) return
    const { shifts, swaps, leaves, threads, recognition, notifications, announcements, audit, clock, timeEntries } = state
    saveDemoWorkspace({ company, reference: getReferenceData(), shifts, swaps, leaves, threads, recognition, notifications, announcements, audit, clock, timeEntries })
  })
}
