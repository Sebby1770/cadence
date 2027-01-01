import type { WeekBatch } from '@/lib/weekBuilder'
import type { CapacityPlan } from '@/lib/capacity'
import type { ExchangeCommand, ExchangeReceipt } from '@/lib/exchange'
import type { LeaveCommand, LeaveReceipt } from '@/lib/leave'
import type { Assignment } from '@/lib/coverage'
import type { TimeEntry, ClockAction } from '@/lib/timeClock'
import type { RosterAction, RosterChanges } from '@/lib/rosterWeek'
import { pickupMessages, type PickupAction, type PickupResult } from '@/lib/pickup'
import { getSupabase } from '@/lib/supabase'
import { buildStarter, type Starter } from './starter'
import type {
  Announcement,
  AppNotification,
  AuditEntry,
  Availability,
  BadgeDef,
  ChatThread,
  Company,
  Department,
  Employee,
  LeaveRequest,
  Location,
  Position,
  Recognition,
  ReferenceData,
  Shift,
  SwapRequest,
} from './types'

/** The company all write operations are scoped to. Set by the store on load/switch. */
let activeCompany = 'c-demo'
export const setActiveCompany = (id: string) => {
  activeCompany = id
}

/* ---- Row → app-type mappers ---- */

const toShift = (r: any): Shift => ({
  updatedAt: r.updated_at ?? undefined,
  id: r.id,
  copyKey: r.copy_key ?? undefined,
  date: r.date,
  start: r.start_min,
  end: r.end_min,
  employeeId: r.employee_id,
  positionId: r.position_id,
  departmentId: r.department_id,
  locationId: r.location_id,
  status: r.status,
  requiredSkills: r.required_skills ?? [],
  note: r.note ?? undefined,
  distanceMi: r.distance_mi ?? undefined,
  breakMin: r.break_min ?? 0,
})

const toSwap = (r: any): SwapRequest => ({
  id: r.id,
  shiftId: r.shift_id,
  returnShiftId: r.return_shift_id ?? undefined,
  offeredVersion: r.offered_version ?? undefined,
  returnVersion: r.return_version ?? undefined,
  fromEmployeeId: r.from_employee_id,
  toEmployeeId: r.to_employee_id,
  kind: r.kind,
  status: r.status,
  createdAt: r.created_at,
  message: r.message ?? undefined,
})

const toLeave = (r: any): LeaveRequest => ({
  id: r.id,
  employeeId: r.employee_id,
  type: r.type,
  start: r.start_date,
  end: r.end_date,
  status: r.status,
  reason: r.reason ?? '',
  createdAt: r.created_at,
  days: r.days ?? 1,
})

const toNotification = (r: any): AppNotification => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  body: r.body ?? '',
  createdAt: r.created_at,
  read: r.read ?? false,
  actorId: r.actor_id ?? undefined,
})

const toAnnouncement = (r: any): Announcement => ({
  id: r.id,
  authorId: r.author_id,
  title: r.title,
  body: r.body ?? '',
  createdAt: r.created_at,
  pinned: r.pinned ?? false,
  audience: r.audience ?? '',
})

const toRecognition = (r: any): Recognition => ({
  id: r.id,
  fromId: r.from_id,
  toId: r.to_id,
  message: r.message ?? '',
  createdAt: r.created_at,
  reactions: r.reactions ?? 0,
})

const toEmployee = (r: any): Employee => ({
  id: r.id,
  name: r.name,
  firstName: r.first_name ?? String(r.name).split(' ')[0],
  avatar: r.avatar ?? '',
  imgIndex: r.img_index ?? 1,
  role: r.role ?? 'employee',
  positionId: r.position_id,
  departmentId: r.department_id,
  homeLocationId: r.home_location_id,
  email: r.email ?? '',
  phone: r.phone ?? '',
  skills: r.skills ?? [],
  certifications: r.certifications ?? [],
  badges: r.badges ?? [],
  status: 'scheduled',
  punctuality: r.punctuality ?? 90,
  streak: r.streak ?? 0,
  hoursThisWeek: Number(r.hours_this_week ?? 0),
  rating: Number(r.rating ?? 4.5),
  startedAt: r.started_at ?? '2024-01-01',
  birthday: r.birthday ?? '1996-01-01',
  bio: r.bio ?? '',
  availability: {
    preferred: 30, min: 12, max: 40, windows: {}, unavailableDates: [], vacationMode: false, preferredLocationIds: [],
    ...r.availability,
  },
})

const toPosition = (r: any): Position => ({ id: r.id, name: r.name, departmentId: r.department_id, rate: Number(r.rate ?? 18) })
const toDepartment = (r: any): Department => ({ id: r.id, name: r.name, key: r.key })
const toLocation = (r: any): Location => ({
  id: r.id, name: r.name, short: r.short, address: r.address ?? '', region: r.region ?? '',
  map: { x: r.map_x ?? 50, y: r.map_y ?? 50 }, color: r.color ?? '245 68% 60%', headcountTarget: r.headcount_target ?? 3,
})
const toBadge = (r: any): BadgeDef => ({ id: r.id, name: r.name, description: r.description ?? '', icon: r.icon ?? 'Award', color: r.color ?? '245 68% 60%' })
const toCompany = (r: any): Company => ({
  id: r.id, name: r.name, slug: r.slug ?? '', joinCode: r.join_code ?? '', accent: r.accent ?? '245 68% 60%',
  ownerEmployeeId: r.owner_employee_id ?? null, createdAt: r.created_at,
})
const toAudit = (r: any): AuditEntry => ({
  id: r.id, companyId: r.company_id, actorId: r.actor_id ?? null, action: r.action, entity: r.entity ?? '',
  entityId: r.entity_id ?? null, summary: r.summary ?? '', createdAt: r.created_at,
})

/* ---- App → row mappers (for company creation) ---- */

const deptRow = (d: Department) => ({ id: d.id, name: d.name, key: d.key })
const posRow = (p: Position) => ({ id: p.id, name: p.name, department_id: p.departmentId, rate: p.rate })
const locRow = (l: Location) => ({
  id: l.id, name: l.name, short: l.short, address: l.address, region: l.region,
  map_x: l.map.x, map_y: l.map.y, color: l.color, headcount_target: l.headcountTarget,
})
const empRow = (e: Employee) => ({
  id: e.id, name: e.name, first_name: e.firstName, avatar: e.avatar, img_index: e.imgIndex, role: e.role,
  position_id: e.positionId, department_id: e.departmentId, home_location_id: e.homeLocationId, email: e.email,
  phone: e.phone, skills: e.skills, certifications: e.certifications, badges: e.badges, punctuality: e.punctuality,
  streak: e.streak, hours_this_week: e.hoursThisWeek, rating: e.rating, started_at: e.startedAt, birthday: e.birthday,
  bio: e.bio, availability: e.availability,
})
const shiftRow = (s: Shift) => ({
  id: s.id, date: s.date, start_min: s.start, end_min: s.end, employee_id: s.employeeId, position_id: s.positionId,
  department_id: s.departmentId, location_id: s.locationId, status: s.status, required_skills: s.requiredSkills,
  note: s.note ?? null, distance_mi: s.distanceMi ?? null, break_min: s.breakMin ?? 0,
})

const toTimeEntry = (row: Record<string, any>): TimeEntry => ({
  id: row.id, employeeId: row.employee_id, locationId: row.location_id, start: row.started_ms,
  end: row.ended_ms, breaks: row.breaks, version: row.version,
})

export async function commitBuilder(company: string, actor: string, plan: WeekBatch): Promise<{ shifts: Shift[]; audit: AuditEntry }> {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const { data,error } = await client.rpc('build_roster_week', {
    p_company:company, p_actor:actor, p_zone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    p_week:plan.monday, p_site:plan.locationId,
    p_rows:plan.rows.map((row) => ({
      day:row.date,role_id:row.positionId,employee:row.employeeId,a:row.start,b:row.end,
      rest:row.breakMin ?? 0,ordinal:row.ordinal,rate:row.rate,skills:row.requiredSkills,
    })),
  })
  if (error) throw error
  if (!data?.audit || data.shifts?.length !== plan.rows.length) throw new Error('Incomplete draft receipt')
  return { shifts:data.shifts.map(toShift),audit:toAudit(data.audit) }
}

export async function commitCapacity(company: string, actor: string, plan: CapacityPlan): Promise<{ shifts: Shift[]; audit: AuditEntry }> {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const { data,error } = await client.rpc('create_capacity_drafts', {
    p_company: company, p_actor: actor, p_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, p_plan: plan,
  })
  if (error) throw error
  if (!data?.audit || data.shifts?.length !== plan.drafts.length) throw new Error('Incomplete plan receipt')
  return { shifts: data.shifts.map(toShift), audit: toAudit(data.audit) }
}

export async function commitCoverage(company: string, actor: string, monday: string, plan: Assignment[]) {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const { data, error } = await client.rpc('apply_coverage_plan', {
    p_company: company, p_actor: actor, p_monday: monday, p_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    p_plan: plan.map(({ shift, employeeId }) => ({ shift_id: shift.id, employee_id: employeeId, expected: shift.updatedAt })),
  })
  if (error) throw error
  if (!data?.audit || !data.notification || data.shifts?.length !== plan.length) throw new Error('Incomplete coverage receipt')
  return { shifts: data.shifts.map(toShift) as Shift[], audit: toAudit(data.audit), notification: toNotification(data.notification) }
}

export async function recordClockEvent(company: string, employee: string, action: ClockAction, location: string | null, current?: TimeEntry) {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const { data, error } = await client.rpc('record_clock_event', {
    p_company: company, p_employee: employee, p_action: action, p_location: location,
    p_entry: current?.id ?? null, p_version: current?.version ?? null,
  })
  if (error) throw error
  if (!data?.entry || !data.audit) throw new Error('Missing clock receipt')
  return { entry: toTimeEntry(data.entry), audit: toAudit(data.audit) }
}

export interface OperationalData {
  clockUnavailable?: boolean
  timeEntries: TimeEntry[]
  shifts: Shift[]
  swaps: SwapRequest[]
  leaves: LeaveRequest[]
  notifications: AppNotification[]
  announcements: Announcement[]
  threads: ChatThread[]
  recognition: Recognition[]
}

const log = (label: string, error: unknown) => error && console.error(`[supabase] ${label}`, error)

/* ---- Reads ---- */

// An exact count on the first page also handles projects with a lower Data API row limit.
async function readRows(table: string, companyId?: string, order = 'id', ascending = true) {
  const rows: Record<string, any>[] = []
  const supabase = getSupabase()
  if (!supabase) return rows
  let total = 0
  do {
    let query = supabase.from(table).select('*', rows.length === 0 ? { count: 'exact' } : undefined)
    if (companyId) query = query.eq('company_id', companyId)
    let page = query.order(order, { ascending })
    if (order !== 'id') page = page.order('id')
    const { data, count, error } = await page.range(rows.length, rows.length + 499)
    if (error) throw error
    if (!data?.length) break
    rows.push(...data)
    if (count !== null) total = count
  } while (rows.length < total)
  return rows
}

export async function fetchCompanies(): Promise<Company[]> {
  return (await readRows('companies', undefined, 'created_at')).map(toCompany)
}

export async function fetchReference(companyId: string): Promise<ReferenceData | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const [employees, positions, departments, locations, badges] = await Promise.all(
    ['employees', 'positions', 'departments', 'locations', 'badges'].map((table) => readRows(table, companyId)),
  )
  return {
    employees: employees.map(toEmployee), positions: positions.map(toPosition), departments: departments.map(toDepartment),
    locations: locations.map(toLocation), badges: badges.map(toBadge),
  }
}

export async function fetchOperational(companyId: string): Promise<OperationalData | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const [shifts, swaps, leaves, notifications, announcements, threads, messages, recognition, entries] = await Promise.all([
    readRows('shifts', companyId), readRows('swap_requests', companyId, 'created_at', false),
    readRows('leave_requests', companyId, 'created_at', false), readRows('notifications', companyId, 'created_at', false),
    readRows('announcements', companyId, 'created_at', false), readRows('chat_threads', companyId),
    readRows('chat_messages', companyId, 'created_at'), readRows('recognition', companyId, 'created_at', false),
    // Keep scheduling available during a rolling upgrade. Never mask other read errors.
    readRows('time_entries', companyId, 'started_ms', false).catch((error) => {
      if (error?.code === 'PGRST205' || error?.code === '42P01') return null
      throw error
    }),
  ])

  const msgsByThread = new Map<string, any[]>()
  for (const m of messages) {
    if (!msgsByThread.has(m.thread_id)) msgsByThread.set(m.thread_id, [])
    msgsByThread.get(m.thread_id)!.push(m)
  }

  return {
    clockUnavailable: entries === null,
    timeEntries: entries?.map(toTimeEntry) ?? [],
    shifts: shifts.map(toShift),
    swaps: swaps.map(toSwap),
    leaves: leaves.map(toLeave),
    notifications: notifications.map(toNotification),
    announcements: announcements.map(toAnnouncement),
    recognition: recognition.map(toRecognition),
    threads: threads.map((t: any): ChatThread => ({
      id: t.id,
      kind: t.kind,
      name: t.name,
      participantIds: t.participant_ids ?? [],
      unread: t.unread ?? 0,
      messages: (msgsByThread.get(t.id) ?? []).map((m) => ({ id: m.id, senderId: m.sender_id, body: m.body, createdAt: m.created_at })),
    })),
  }
}

export async function fetchAudit(companyId: string): Promise<AuditEntry[]> {
  const supabase = getSupabase()
  if (!supabase) return []
  const { data, error } = await supabase
    .from('audit_log')
    .select('*')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(120)
  if (error) throw error
  return (data ?? []).map(toAudit)
}

/* ---- Company lifecycle ---- */

const ACCENTS = ['245 68% 60%', '22 90% 56%', '190 85% 45%', '280 65% 62%', '152 55% 45%', '356 72% 56%', '38 92% 50%']
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 20) || 'company'
const randomCode = (length: number) => Array.from(
  crypto.getRandomValues(new Uint8Array(length)),
  (byte) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[byte % 32],
).join('')

interface CreatedWorkspace extends Starter {
  welcome: AppNotification
  auditEntry: AuditEntry
}

export async function createCompany(name: string, ownerName = 'You'): Promise<CreatedWorkspace> {
  const companyName = name.trim()
  if (!companyName) throw new Error('Enter a workspace name.')
  const slug = `${slugify(companyName)}-${randomCode(10).toLowerCase()}`
  const cid = `c-${slug}`
  const accent = ACCENTS[Math.abs([...cid].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)) % ACCENTS.length]
  const starter = buildStarter(cid, companyName, slug, randomCode(6), accent, ownerName, new Date())
  const { company, reference, shifts } = starter
  const supabase = getSupabase()
  if (!supabase) {
    return {
      ...starter,
      welcome: {
        id: `${cid}-welcome`, kind: 'announcement', title: 'Welcome to Cadence', read: false,
        body: `${company.name} is ready. Add your team, then build your first schedule.`, createdAt: company.createdAt,
      },
      auditEntry: {
        id: `${cid}-created`, companyId: cid, actorId: company.ownerEmployeeId, action: 'company.create',
        entity: 'company', entityId: cid, summary: `Created workspace “${company.name}”`, createdAt: company.createdAt,
      },
    }
  }

  const { data, error } = await supabase.rpc('provision_workspace', {
    p_starter: {
      company: { id: cid, name: company.name, slug, join_code: company.joinCode, accent, owner_employee_id: company.ownerEmployeeId },
      departments: reference.departments.map(deptRow),
      locations: reference.locations.map(locRow),
      positions: reference.positions.map(posRow),
      employees: reference.employees.map(empRow),
      shifts: shifts.map(shiftRow),
    },
  })
  if (error) throw error
  return { ...starter, company: toCompany(data.company), welcome: toNotification(data.welcome), auditEntry: toAudit(data.audit) }
}

export async function joinCompany(code: string): Promise<Company | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const { data, error } = await supabase.from('companies').select('*').eq('join_code', code.trim().toUpperCase()).maybeSingle()
  if (error) throw error
  return data ? toCompany(data) : null
}

/** The database commits the shift, notification and audit entry together. */
export async function manageExchange(company: string, command: ExchangeCommand): Promise<ExchangeReceipt> {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const { data, error } = await client.rpc('manage_exchange', {
    p_company: company, p_actor: command.actor, p_action: command.action,
    p_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, p_offer: command.offer,
  })
  if (error) throw error
  if (!data?.swaps?.length || !data.audit || !data.notification) throw new Error('Invalid exchange receipt')
  return { swaps: data.swaps.map(toSwap), shifts: data.shifts.map(toShift), audit: toAudit(data.audit), notification: toNotification(data.notification) }
}

export async function manageLeave(company: string, actor: string, command: LeaveCommand): Promise<LeaveReceipt> {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const { data, error } = await client.rpc('manage_leave', {
    p_company: company, p_actor: actor, p_action: command.action, p_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    p_request: command.action === 'request' ? command.input : command.request,
    p_review: command.action === 'approve' ? command.releases.map(({ shift, cover }) => ({
      id: shift.id, status: shift.status, expected: shift.updatedAt, cover,
    })) : [],
  })
  if (error) throw error
  if (!data?.request || !data.audit?.length || !data.notifications?.length) throw new Error('Invalid leave receipt')
  return { request: toLeave(data.request), shifts: data.shifts.map(toShift), swaps: data.swaps.map(toSwap),
    audit: data.audit.map(toAudit), notifications: data.notifications.map(toNotification) }
}

export async function managePickup(
  companyId: string, shiftId: string, employeeId: string, actorId: string, action: PickupAction,
): Promise<PickupResult> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('manage_shift_pickup', {
    p_company_id: companyId,
    p_shift_id: shiftId,
    p_employee_id: employeeId,
    p_actor_id: actorId,
    p_action: action,
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  })
  if (error?.code === '23P01') return { issue: pickupMessages.leave }
  if (error) throw error
  if (!data || (!data.shift && !data.issue)) throw new Error('Invalid shift pickup response')
  return {
    shift: data.shift ? toShift(data.shift) : undefined,
    issue: data.issue ? pickupMessages[data.issue as keyof typeof pickupMessages] ?? 'The schedule has changed.' : undefined,
    notification: data.notification ? toNotification(data.notification) : undefined,
    audit: data.audit ? toAudit(data.audit) : undefined,
  }
}

export async function saveRosterDraft(companyId: string, actorId: string, shift: Shift, original?: Shift) {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const { data, error } = await client.rpc('save_roster_draft', {
    p_company: companyId, p_actor: actorId, p_id: original?.id ?? null, p_expected: original?.updatedAt ?? null,
    p_date: shift.date, p_start: shift.start, p_end: shift.end, p_break: shift.breakMin ?? 0,
    p_position: shift.positionId, p_location: shift.locationId, p_employee: shift.employeeId, p_note: shift.note ?? '',
  })
  if (error) throw error
  if (!data?.shift || !data.audit) throw new Error('Missing shift receipt')
  return { shift: toShift(data.shift), audit: toAudit(data.audit) }
}

export async function discardRosterDraft(companyId: string, actorId: string, original: Shift) {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const { data, error } = await client.rpc('discard_roster_draft', {
    p_company: companyId, p_actor: actorId, p_id: original.id, p_expected: original.updatedAt ?? null,
  })
  if (error) throw error
  return toAudit(data)
}

export async function manageRosterWeek(companyId: string, actorId: string, monday: string, action: RosterAction, drafts: Shift[] = []): Promise<RosterChanges> {
  const client = getSupabase()
  if (!client) throw new Error('Supabase is not configured')
  const week = { p_company_id: companyId, p_actor_id: actorId, p_monday: monday }
  const { data, error } = action === 'publish'
    ? await client.rpc('publish_reviewed_week', {
        ...week, p_reviewed: drafts.map((s) => ({ id: s.id, updated_at: s.updatedAt ?? null })),
      })
    : await client.rpc('manage_roster_week', { ...week, p_action: action })
  if (error) throw error
  if (!Array.isArray(data?.shifts)) throw new Error('Invalid roster response')
  return {
    shifts: data.shifts.map(toShift),
    audit: data.audit ? toAudit(data.audit) : undefined,
    notification: data.notification ? toNotification(data.notification) : undefined,
  }
}

/** A single scoped update returns the saved record or fails if no employee matched. */
export async function updateAvailability(companyId: string, employeeId: string, value: Availability): Promise<Availability> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.from('employees')
    .update({ availability: value })
    .eq('company_id', companyId)
    .eq('id', employeeId)
    .select('availability')
    .single()
  if (error) throw error
  if (!data?.availability) throw new Error('Missing employee availability')
  return data.availability
}

/* ---- Write-through operations (fire-and-forget from the store) ---- */

export const remote = {
  updateShift: async (id: string, patch: Record<string, unknown>) => {
    const supabase = getSupabase()
    if (!supabase) return
    log('updateShift', (await supabase.from('shifts').update(patch).eq('id', id)).error)
  },
  insertNotification: async (row: AppNotification) => {
    const supabase = getSupabase()
    if (!supabase) return
    log('insertNotification', (await supabase.from('notifications').insert({
      id: row.id, kind: row.kind, title: row.title, body: row.body, created_at: row.createdAt, read: row.read, actor_id: row.actorId ?? null, company_id: activeCompany,
    })).error)
  },
  markRead: async (id: string) => {
    const supabase = getSupabase()
    if (!supabase) return
    log('markRead', (await supabase.from('notifications').update({ read: true }).eq('id', id)).error)
  },
  markAllRead: async () => {
    const supabase = getSupabase()
    if (!supabase) return
    log('markAllRead', (await supabase.from('notifications').update({ read: true }).eq('company_id', activeCompany).eq('read', false)).error)
  },
  insertMessage: async (threadId: string, msg: { id: string; senderId: string; body: string; createdAt: string }) => {
    const supabase = getSupabase()
    if (!supabase) return
    log('insertMessage', (await supabase.from('chat_messages').insert({ id: msg.id, thread_id: threadId, sender_id: msg.senderId, body: msg.body, created_at: msg.createdAt, company_id: activeCompany })).error)
  },
  readThread: async (threadId: string) => {
    const supabase = getSupabase()
    if (!supabase) return
    log('readThread', (await supabase.from('chat_threads').update({ unread: 0 }).eq('id', threadId)).error)
  },
  insertRecognition: async (row: Recognition) => {
    const supabase = getSupabase()
    if (!supabase) return
    log('insertRecognition', (await supabase.from('recognition').insert({ id: row.id, from_id: row.fromId, to_id: row.toId, message: row.message, created_at: row.createdAt, reactions: row.reactions, company_id: activeCompany })).error)
  },
  writeAudit: async (row: AuditEntry) => {
    const supabase = getSupabase()
    if (!supabase) return
    log('writeAudit', (await supabase.from('audit_log').insert({
      id: row.id, company_id: row.companyId, actor_id: row.actorId, action: row.action, entity: row.entity, entity_id: row.entityId, summary: row.summary, created_at: row.createdAt,
    })).error)
  },
}

/** Subscribe to the active roster, with a visible-tab fallback while the channel is down. */
export function subscribeOperational(companyId: string, onChange: () => void, clockUnavailable = false) {
  const sb = getSupabase()
  if (!sb) return () => {}

  let stopped = false
  let connected = false
  let refreshing = false
  let queued = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let polling: ReturnType<typeof setInterval> | undefined
  const canRefresh = () => !stopped && !document.hidden && navigator.onLine

  const requestRefresh = () => {
    if (!canRefresh()) return
    if (refreshing) {
      queued = true
      return
    }
    if (timer !== undefined) return
    timer = setTimeout(async () => {
      timer = undefined
      if (!canRefresh()) return
      refreshing = true
      try {
        await onChange()
      } finally {
        refreshing = false
        if (queued) {
          queued = false
          requestRefresh()
        }
      }
    }, 300)
  }

  const updatePolling = () => {
    if (!connected && canRefresh()) {
      polling ??= setInterval(requestRefresh, 30_000)
    } else {
      clearInterval(polling)
      polling = undefined
    }
  }
  const onRecovery = () => {
    updatePolling()
    requestRefresh()
  }
  document.addEventListener('visibilitychange', onRecovery)
  window.addEventListener('online', onRecovery)
  window.addEventListener('offline', updatePolling)

  const filter = `company_id=eq.${companyId}`
  const tables = ['shifts', 'swap_requests', 'leave_requests', 'notifications', 'chat_messages', 'recognition', 'audit_log']
  if (!clockUnavailable) tables.push('time_entries')
  const channel = sb.channel(`cadence-ops-${companyId}`)
  for (const table of tables) {
    channel.on('postgres_changes' as any, { event: '*', schema: 'public', table, filter }, requestRefresh)
  }
  channel.subscribe((status) => {
    if (stopped) return
    connected = status === 'SUBSCRIBED'
    updatePolling()
    if (connected) requestRefresh()
  })
  // Also cover a socket that never completes its initial handshake.
  updatePolling()

  return () => {
    stopped = true
    clearTimeout(timer)
    clearInterval(polling)
    document.removeEventListener('visibilitychange', onRecovery)
    window.removeEventListener('online', onRecovery)
    window.removeEventListener('offline', updatePolling)
    void sb.removeChannel(channel)
  }
}
