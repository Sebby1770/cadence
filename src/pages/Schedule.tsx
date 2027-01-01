import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { addMonths, endOfMonth, endOfWeek, eachDayOfInterval, isValid, parseISO, startOfMonth } from 'date-fns'
import {
  DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors, useDraggable, useDroppable,
  pointerWithin, type DragEndEvent,
} from '@dnd-kit/core'
import {
  ArrowRight, CalendarRange, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy,
  Plus, GripVertical, Rows3, Search, Send, SlidersHorizontal, Users, Wand2,
} from 'lucide-react'
import { ShiftEditor } from '@/components/schedule/ShiftEditor'
import { PublishReview } from '@/components/schedule/PublishReview'
import type { RosterAction } from '@/lib/rosterWeek'
import { useStore } from '@/store/useStore'
import { useNow } from '@/hooks/useNow'
import { DEPARTMENTS, LOCATIONS } from '@/data/mock'
import type { Shift } from '@/data/types'
import {
  departmentKey, departmentName, getEmployee, isScheduled, locationName, positionName, shiftHours, shiftPay,
} from '@/data/selectors'
import { cn, currency, formatHours, plural } from '@/lib/utils'
import { addDays, dayLabel, dayNum, fullDate, iso, weekDates, weekRangeLabel, monthLabel, startOfWeek } from '@/lib/dates'
import { Avatar, Badge, Button, Card, DeptDot, Modal } from '@/components/ui'
import { AgendaShift, ShiftChip, shiftRange } from '@/components/shared/ShiftBits'
import { PickupDialog } from '@/components/marketplace/PickupDialog'
import { PageShell } from '@/components/layout/PageHeader'

type View = 'day' | 'week' | 'month'
type Roster = Map<string, Shift[]>
type SelectShift = (shift: Shift) => void
const views = ['day', 'week', 'month'] as const
const control = 'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-secondary focus-ring'
const activeControl = 'border-primary/30 bg-accent text-accent-foreground hover:bg-accent'

export default function Schedule() {
  const now = useNow(60_000)
  const navigate = useNavigate()
  const shifts = useStore((s) => s.shifts)
  const role = useStore((s) => s.role)
  const currentUserId = useStore((s) => s.currentUserId)
  const saveDraft = useStore((s) => s.saveDraft)
  const addToast = useStore((s) => s.addToast)
  const [review, setReview] = useState(false)
  const [busyMove, setBusyMove] = useState(false)
  async function moveShift(original: Shift, day: string) {
    if (busyMove || day === original.date) return
    setBusyMove(true)
    const issue = await saveDraft({ ...original, date: day }, original)
    setBusyMove(false)
    if (issue) addToast({ title: issue, kind: 'error' })
    else goTo(day)
    setMoving(null)
  }
  const changeRosterWeek = useStore((s) => s.changeRosterWeek)
  const [weekAction, setWeekAction] = useState<RosterAction | null>(null)
  const isManager = role !== 'employee' && ['manager', 'admin'].includes(getEmployee(currentUserId)?.role ?? '')
  // Respond to the actual workspace width as the rail and reading size change.
  const header = useRef<HTMLElement>(null)
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    const element = header.current
    if (!element) return
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      setNarrow(element.clientWidth < 57.5 * rem)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const [params, setParams] = useSearchParams()
  const viewParam = params.get('view')
  const view: View = viewParam === 'day' || viewParam === 'month' ? viewParam : 'week'
  const dateParam = params.get('date') ?? ''
  const target = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? parseISO(dateParam) : now
  const cursor = isValid(target) ? target : now
  const date = iso(cursor)
  const today = iso(now)
  const week = weekDates(cursor)
  const [department, setDepartment] = useState('')
  const location = LOCATIONS.find((l) => l.id === params.get('location'))?.id ?? ''
  const [search, setSearch] = useState('')
  const requestedScope = params.get('scope')
  const scope = (requestedScope === 'draft' && isManager) || requestedScope === 'mine' || requestedScope === 'open' || requestedScope === 'filled' || requestedScope === 'unfilled' ? requestedScope : 'all'
  function setFilter(key: 'scope' | 'location', value: string) {
    const next = new URLSearchParams(params)
    if (!value || value === 'all') next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }
  const setScope = (value: string) => setFilter('scope', value)
  const setLocation = (value: string) => setFilter('location', value)
  const [dense, setDense] = useState(false)
  const [building, setBuilding] = useState(false)
  const [showActions, setShowActions] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const shiftId = params.get('shift')
  const requested = shiftId ? shifts.find((s) => s.id === shiftId && s.date === date) : undefined
  const [editor, setEditor] = useState<{ original?: Shift } | null>(() =>
    requested?.status === 'draft' && isManager ? { original: requested } : null)
  const [selected, setSelected] = useState<Shift | null>(() => requested && requested.status !== 'draft' ? requested : null)
  const closeDetail = () => {
    setSelected(null)
    setEditor(null)
    if (params.has('shift')) {
      const next = new URLSearchParams(params)
      next.delete('shift')
      setParams(next, { replace: true })
    }
  }
  const [moving, setMoving] = useState<Shift | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const builder = isManager && building && view === 'week'
  const filtersActive = Boolean(department || location || search || scope !== 'all')
  const reset = () => {
    setDepartment('')
    setSearch('')
    const next = new URLSearchParams(params)
    next.delete('scope')
    next.delete('location')
    setParams(next, { replace: true })
  }

  const roster = useMemo(() => {
    const term = search.trim().toLowerCase()
    const days: Roster = new Map()
    for (const s of shifts) {
      if (s.status === 'draft' && !isManager) continue
      if (scope === 'filled' && !isScheduled(s)) continue
      if (scope === 'unfilled' && s.status !== 'pending' && s.status !== 'open') continue
      if (scope === 'draft' && s.status !== 'draft') continue
      if (department && s.departmentId !== department) continue
      if (location && s.locationId !== location) continue
      if (scope === 'mine' && s.employeeId !== currentUserId) continue
      if (scope === 'open' && s.status !== 'open') continue
      if (term) {
        const fields = [getEmployee(s.employeeId)?.name, positionName(s.positionId), locationName(s.locationId), s.status]
        if (!fields.some((field) => field?.toLowerCase().includes(term))) continue
      }
      const day = days.get(s.date)
      if (day) day.push(s)
      else days.set(s.date, [s])
    }
    for (const day of days.values()) day.sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id))
    return days
  }, [shifts, search, department, location, scope, currentUserId, isManager])

  const goTo = (day: string, nextView = view, draftsOnly = false) => {
    const next = new URLSearchParams(params)
    next.set('date', day)
    next.delete('shift')
    if (draftsOnly) { next.set('scope', 'draft'); next.delete('location') }
    if (nextView === 'week') next.delete('view')
    else next.set('view', nextView)
    setParams(next, { replace: true })
    if (nextView !== view) {
      setBuilding(false)
      setShowActions(false)
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
  }
  const step = (direction: number) => {
    const next = view === 'month' ? addMonths(cursor, direction) : addDays(cursor, direction * (view === 'week' ? 7 : 1))
    goTo(iso(next))
  }
  const rangeLabel = view === 'month' ? monthLabel(cursor) : view === 'week' ? weekRangeLabel(cursor) : fullDate(date)
  const updateWeek = async (action: RosterAction) => {
    if (weekAction) return
    setWeekAction(action)
    try {
      const count = await changeRosterWeek(week[0], action)
      if (action === 'publish') {
        setReview(false)
        if (count !== null && scope === 'draft') setScope('all')
      }
    } finally {
      setWeekAction(null)
    }
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
  )
  const activeShift = activeId ? shifts.find((s) => s.id === activeId) : null
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    const dropDate = String(e.over?.id ?? '')
    if (builder && activeShift && week.includes(dropDate)) void moveShift(activeShift, dropDate)
  }
  const selectDay = (day: string) => goTo(day, 'day')
  const selectedDay = roster.get(date) ?? []
  const weekShifts = week.flatMap((day) => roster.get(day) ?? [])
  const drafts = shifts.filter((shift) => shift.status === 'draft' && week.includes(shift.date))
  const draftCount = drafts.length
  const chooseShift = (shift: Shift) => {
    if (isManager && shift.status === 'draft') setEditor({ original: shift })
    else setSelected(shift)
  }
  const agenda = (
    <Agenda date={view === 'week' ? date : undefined} shifts={selectedDay} onSelect={chooseShift} dense={dense}
      onMove={builder ? setMoving : undefined} clear={filtersActive ? reset : undefined} />
  )
  const weekView = narrow ? (
    <>
      <div className="grid grid-cols-7 gap-1 rounded-xl border border-border bg-card p-1.5 sm:gap-2 sm:p-2">
        {week.map((day) => (
          <button key={day} onClick={() => goTo(day)} aria-pressed={day === date}
            aria-label={`${fullDate(day)}, ${plural(roster.get(day)?.length ?? 0, 'shift')}`}
            className={cn('flex min-w-0 flex-col items-center gap-1 rounded-lg py-2 text-sm font-semibold focus-ring',
              day === date ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary', day === today && day !== date && 'bg-accent text-accent-foreground')}>
            <span className="text-xs">{dayLabel(day)}</span>
            <span className="text-lg font-bold leading-6 tabular">{dayNum(day)}</span>
            <span className={cn('h-1.5 w-1.5 rounded-full bg-current', !roster.get(day)?.length && 'invisible')} />
          </button>
        ))}
      </div>
      {agenda}
    </>
  ) : (
    <WeekGrid week={week} today={today} roster={roster} dense={dense} onSelect={chooseShift}
      selectDay={selectDay} onMove={builder ? setMoving : undefined} />
  )

  return (
    <PageShell className="space-y-4 sm:space-y-5">
      <header ref={header} className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-[32px] font-bold leading-tight tracking-tight sm:text-4xl">Schedule</h1>
        {isManager && <Button className="sm:order-last" onClick={() => setEditor({})}><Plus size={18} />New shift</Button>}
        {isManager && view === 'week' && (
          <>
            <button className={cn(control, 'sm:hidden')} aria-expanded={showActions} onClick={() => setShowActions(!showActions)}>
              Manage week <ChevronDown size={16} />
            </button>
            <div className={cn('flex-wrap items-center gap-2 sm:ml-auto sm:flex', showActions ? 'flex' : 'hidden')}>
              <Button variant="outline" onClick={() => navigate('/builder?' + new URLSearchParams({ date, location }))}>
                <CalendarRange size={16} /> Week builder
              </Button>
              <Button variant="outline" onClick={() => navigate('/planner?' + new URLSearchParams({ date, location }))}>
                <Users size={16} /> Fill openings
              </Button>
              <Button variant={builder ? 'primary' : 'outline'} aria-pressed={builder} onClick={() => setBuilding(!building)}>
                <Wand2 size={16} /> Move shifts
              </Button>
              <Button variant="outline" disabled={Boolean(weekAction)} onClick={() => updateWeek('copy')}>
                <Copy size={16} /> {weekAction === 'copy' ? 'Copying…' : 'Copy last week'}
              </Button>
              <Button variant="outline" disabled={Boolean(weekAction) || !draftCount} onClick={() => setReview(true)}>
                <Send size={16} /> {weekAction === 'publish' ? 'Publishing…' : 'Publish week'}
                {draftCount > 0 && <span className="rounded bg-primary-foreground/15 px-1.5 text-sm tabular">{draftCount}</span>}
              </Button>
            </div>
          </>
        )}
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center rounded-lg border border-border bg-card">
            <button aria-label={`Previous ${view}`} onClick={() => step(-1)} className="grid h-10 w-9 place-items-center rounded-l-lg hover:bg-secondary focus-ring"><ChevronLeft size={18} /></button>
            <button onClick={() => goTo(iso(new Date()))} className="h-10 border-x border-border px-3 text-sm font-semibold hover:bg-secondary focus-ring">Today</button>
            <button aria-label={`Next ${view}`} onClick={() => step(1)} className="grid h-10 w-9 place-items-center rounded-r-lg hover:bg-secondary focus-ring"><ChevronRight size={18} /></button>
          </div>
          <h2 className="text-lg font-bold tracking-tight sm:text-[21px]" aria-live="polite">{rangeLabel}</h2>
        </div>
        <div className="flex rounded-lg border border-border bg-secondary p-1 max-sm:flex-1" role="group" aria-label="Schedule view">
          {views.map((option) => (
            <button key={option} onClick={() => goTo(date, option)} aria-pressed={view === option}
              className={cn('flex-1 rounded-md px-4 py-1.5 text-sm font-semibold capitalize focus-ring',
                view === option ? 'bg-card text-primary shadow-soft' : 'text-muted-foreground hover:text-foreground')}>
              {option}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-ring sm:min-w-[190px]">
          <Search size={17} className="shrink-0 text-muted-foreground" />
          <input type="search" aria-label="Search schedule" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a person or role" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        </label>
        <button onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} className={cn(control, 'sm:hidden', filtersActive && activeControl)}>
          <SlidersHorizontal size={16} />Filters
        </button>
        <div className={cn('min-w-0 grid-cols-2 items-center gap-2 max-sm:w-full sm:flex sm:flex-wrap', showFilters ? 'grid' : 'hidden')}>
          <RosterFilter label="All teams" options={DEPARTMENTS} value={department} onChange={setDepartment} />
          <RosterFilter label="All stores" options={LOCATIONS} value={location} onChange={setLocation} />
          <button aria-pressed={scope === 'mine'} className={cn(control, scope === 'mine' && activeControl)} onClick={() => setScope(scope === 'mine' ? 'all' : 'mine')}><Users size={16} />My shifts</button>
          <button aria-pressed={scope === 'open'} className={cn(control, scope === 'open' && activeControl)} onClick={() => setScope(scope === 'open' ? 'all' : 'open')}>Open shifts</button>
          {isManager && <button aria-pressed={scope === 'draft'} className={cn(control, scope === 'draft' && activeControl)} onClick={() => setScope(scope === 'draft' ? 'all' : 'draft')}>Drafts</button>}
          {view !== 'month' && <button className={cn(control, dense && activeControl)} aria-pressed={dense} onClick={() => setDense(!dense)}><Rows3 size={16} />Compact</button>}
        </div>
        {(scope === 'filled' || scope === 'unfilled') && <span className="text-sm font-semibold text-primary">{scope === 'filled' ? 'Assigned' : 'Unfilled'}</span>}
        {filtersActive && <button onClick={reset} className="rounded px-2 py-2 text-sm font-semibold text-primary hover:underline focus-ring">Clear filters</button>}
      </div>

      {scope === 'draft' && isManager && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-accent p-3 text-sm font-medium text-accent-foreground">
        Showing drafts only. Select a draft to edit it.
        {view === 'week' && draftCount > 0 && <Button size="sm" onClick={() => setReview(true)}>Review week</Button>}
      </div>}
      {builder && (
        <div className="flex items-center gap-2 rounded-lg border border-primary/25 bg-accent px-4 py-3 text-sm text-accent-foreground">
          <Wand2 size={18} className="shrink-0" />
          <p>{narrow ? 'Choose Move on a shift to select a different day.' : 'Drag a shift by its handle or select the handle to choose a day.'} Moved shifts become drafts.</p>
        </div>
      )}
      {view === 'week' && !narrow && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm text-muted-foreground">
          <p role="status"><strong className="text-foreground">{plural(weekShifts.length, 'shift')}</strong> · {weekShifts.filter((s) => s.status === 'open').length} open</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {DEPARTMENTS.filter((dept) => weekShifts.some((s) => s.departmentId === dept.id)).map((dept) => (
              <span className="inline-flex items-center gap-1.5" key={dept.id}><DeptDot dept={dept.key} />{dept.name}</span>
            ))}
          </div>
        </div>
      )}
      {view === 'week' && (builder && !narrow ? (
        <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e) => setActiveId(String(e.active.id))}
          onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
          {weekView}
          <DragOverlay dropAnimation={null}>
            {activeShift && <div className="w-40 rotate-2 opacity-95"><ShiftChip shift={activeShift} /></div>}
          </DragOverlay>
        </DndContext>
      ) : weekView)}
      {view === 'day' && agenda}
      {view === 'month' && <MonthGrid cursor={cursor} today={today} roster={roster} onDay={selectDay} />}

      {isManager && editor && <ShiftEditor date={date} original={editor.original} locationId={location}
        onClose={closeDetail} onSaved={(day) => {
          setEditor(null)
          setDepartment('')
          setSearch('')
          goTo(day, 'week', true)
        }} />}
      {isManager && review && <PublishReview drafts={drafts} range={rangeLabel} saving={!!weekAction}
        onClose={() => setReview(false)} onEdit={(original) => { setReview(false); setEditor({ original }) }}
        onPublish={() => void updateWeek('publish')} />}
      {builder && moving && (
        <Modal open title="Move shift" description={`${positionName(moving.positionId)} · ${shiftRange(moving)}`} onClose={() => setMoving(null)}>
          <div className="grid gap-1 p-3">
            {week.map((day) => (
              <button key={day} className="flex items-center justify-between rounded-lg px-3 py-2.5 text-left font-medium hover:bg-secondary focus-ring disabled:text-muted-foreground"
                disabled={busyMove || day === moving.date} onClick={() => void moveShift(moving, day)}>
                {fullDate(day)}{day === moving.date ? <span className="text-sm">Current day</span> : <ArrowRight size={16} />}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {selected && (selected.status === 'open' || selected.status === 'pending') ? (
        <PickupDialog key={selected.id} shiftId={selected.id}
          reviewerFor={isManager && selected.status === 'pending' ? selected.employeeId ?? undefined : undefined}
          onClose={closeDetail} />
      ) : (
        <ShiftModal shift={selected} onClose={closeDetail} currentUserId={currentUserId}
          onSwap={() => { setSelected(null); navigate('/swaps?shift=' + encodeURIComponent(selected?.id ?? '')) }} />
      )}
    </PageShell>
  )
}

function RosterFilter({ label, options, value, onChange }: {
  label: string
  options: { id: string; name: string }[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="relative flex min-w-0 items-center sm:max-w-[11rem]">
      <select className={cn(control, 'w-full min-w-0 appearance-none truncate pr-8', value && activeControl)}
        aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{label}</option>
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
      <ChevronDown aria-hidden size={16} className="pointer-events-none absolute right-2.5" />
    </label>
  )
}

function DraggableShift({ shift, onMove, onSelect, compact }: {
  shift: Shift; onMove: SelectShift; onSelect: SelectShift; compact: boolean
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: shift.id })
  return (
    <div className={cn('relative', isDragging && 'opacity-40')}>
      <ShiftChip shift={shift} onClick={() => onSelect(shift)} compact={compact} movable />
      <button ref={setNodeRef} {...listeners} {...attributes}
        aria-label={`Move ${positionName(shift.positionId)} shift at ${shiftRange(shift)}`}
        title="Drag or choose a day" onClick={() => onMove(shift)}
        className="absolute right-0 top-0 grid h-8 w-6 touch-none cursor-grab place-items-center rounded-lg bg-card/85 text-muted-foreground hover:text-primary focus-ring">
        <GripVertical size={16} />
      </button>
    </div>
  )
}

function BoardColumn({ day, children, builder }: { day: string; children: React.ReactNode; builder: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: day, disabled: !builder })
  return (
    <section ref={setNodeRef} aria-label={fullDate(day)}
      className={cn('min-w-0 border-r border-border last:border-r-0', isOver && 'bg-accent ring-2 ring-inset ring-primary')}>
      {children}
    </section>
  )
}

function WeekGrid({ week, today, roster, dense, onSelect, selectDay, onMove }: {
  week: string[]; today: string; roster: Roster; dense: boolean; onSelect: SelectShift; selectDay: (date: string) => void; onMove?: SelectShift
}) {
  return (
    <div className="grid grid-cols-7 rounded-xl border border-border bg-card shadow-soft">
      {week.map((date) => {
        const day = roster.get(date) ?? []
        const limit = onMove ? day.length : dense ? 10 : 6
        const isToday = date === today
        return (
          <BoardColumn day={date} key={date} builder={Boolean(onMove)}>
            <button onClick={() => selectDay(date)} aria-label={`View ${fullDate(date)}, ${plural(day.length, 'shift')}`}
              className={cn('flex w-full flex-col items-center gap-1 border-b border-border px-1 py-3 hover:bg-secondary focus-ring', isToday && 'bg-accent')}>
              <span className="flex items-center gap-2 font-semibold">
                {dayLabel(date)}
                <span className={cn('grid h-8 w-8 place-items-center rounded-full text-lg font-bold tabular', isToday && 'bg-primary text-primary-foreground')}>
                  {dayNum(date)}
                </span>
              </span>
              <span className="text-sm text-muted-foreground">{plural(day.length, 'shift')}</span>
            </button>
            <div className="space-y-2 p-1.5 xl:p-2">
              {day.slice(0, limit).map((shift) => onMove && !['pending', 'swap'].includes(shift.status) ? (
                <DraggableShift key={shift.id} shift={shift} onMove={onMove} onSelect={onSelect} compact={dense} />
              ) : <ShiftChip key={shift.id} shift={shift} onClick={() => onSelect(shift)} compact={dense} />)}
              {day.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No shifts</p>}
              {day.length > limit && (
                <button onClick={() => selectDay(date)} aria-label={`View all ${day.length} shifts on ${fullDate(date)}`}
                  className="flex w-full items-center justify-center gap-1 rounded-lg py-2 text-sm font-semibold text-primary hover:bg-accent focus-ring">
                  +{day.length - limit} more <ArrowRight size={14} />
                </button>
              )}
            </div>
          </BoardColumn>
        )
      })}
    </div>
  )
}

function Agenda({ date, shifts, onSelect, dense, onMove, clear }: {
  date?: string; shifts: Shift[]; onSelect: SelectShift; dense: boolean; onMove?: SelectShift; clear?: () => void
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-4 sm:px-5">
        <h3 className="text-lg font-bold tracking-tight">
          {date ? fullDate(date) : plural(new Set(shifts.map((s) => s.employeeId).filter(Boolean)).size, 'team member')}
        </h3>
        <p className="text-sm text-muted-foreground" role="status">{plural(shifts.length, 'shift')} · {shifts.filter((s) => s.status === 'open').length} open</p>
      </div>
      {shifts.length ? (
        <ol className="divide-y divide-border">
          {shifts.map((shift) => (
            <li key={shift.id} className="flex min-w-0 items-center">
              <AgendaShift shift={shift} onClick={() => onSelect(shift)} compact={dense} />
              {onMove && !['pending', 'swap'].includes(shift.status) && <Button variant="outline" size="sm" className="mr-2" onClick={() => onMove(shift)}>Move</Button>}
            </li>
          ))}
        </ol>
      ) : (
        <div className="space-y-2 px-4 py-10 text-center text-muted-foreground">
          <CalendarDays size={24} className="mx-auto" />
          <p>{clear ? 'No shifts match these filters.' : 'No shifts scheduled for this day.'}</p>
          {clear && <Button variant="outline" onClick={clear}>Clear filters</Button>}
        </div>
      )}
    </Card>
  )
}

function MonthGrid({ cursor, today, roster, onDay }: { cursor: Date; today: string; roster: Roster; onDay: (date: string) => void }) {
  const weeks = eachDayOfInterval({
    start: startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 }),
  })
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-7">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <div key={d} className="bg-secondary/60 py-3 text-center text-sm font-semibold">{d}</div>
        ))}
        {weeks.map((day) => {
          const date = iso(day)
          const shifts = roster.get(date) ?? []
          const open = shifts.filter((s) => s.status === 'open').length
          return (
            <button key={date} aria-label={`View ${fullDate(date)}, ${plural(shifts.length, 'shift')}, ${open} open`} onClick={() => onDay(date)}
              className={cn('flex min-h-[78px] min-w-0 flex-col items-center gap-1 border-r border-t border-border py-2 hover:bg-accent focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-primary sm:min-h-[108px] sm:gap-1.5',
                day.getMonth() !== cursor.getMonth() && 'bg-secondary/50 text-muted-foreground', date === today && 'bg-accent')}>
              <span className={cn('grid h-7 w-7 place-items-center rounded-full font-bold tabular sm:h-8 sm:w-8', date === today && 'bg-primary text-primary-foreground')}>{day.getDate()}</span>
              {shifts.length > 0 && <>
                <span className="rounded-md bg-secondary px-1.5 py-0.5 text-sm font-semibold tabular">{shifts.length}<span className="hidden sm:inline"> {shifts.length === 1 ? 'shift' : 'shifts'}</span></span>
                {open > 0 && <span className="text-sm font-semibold text-primary"><span className="hidden sm:inline">{open} open</span><span className="block h-1.5 w-1.5 rounded-full bg-primary sm:hidden" /></span>}
              </>}
            </button>
          )
        })}
      </div>
      <p className="flex items-center justify-center gap-2 border-t border-border p-3 text-sm text-muted-foreground sm:hidden"><span className="h-2 w-2 rounded-full bg-primary" />Open shifts available</p>
    </Card>
  )
}

function ShiftModal({
  shift,
  onClose,
  currentUserId,
  onSwap,
}: {
  shift: Shift | null
  onClose: () => void
  currentUserId: string
  onSwap: () => void
}) {
  if (!shift) return null
  const emp = getEmployee(shift.employeeId)
  const dept = departmentKey(shift.departmentId)
  const mine = shift.employeeId === currentUserId
  return (
    <Modal open={!!shift} onClose={onClose} title={positionName(shift.positionId)} description={fullDate(shift.date)}>
      <div className="space-y-4 p-5">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-secondary/30 p-3">
          {emp ? <Avatar src={emp.avatar} name={emp.name} size="lg" /> : <div className="flex h-12 w-12 items-center justify-center rounded-full border border-dashed border-primary/40 text-primary"><Clock className="h-5 w-5" /></div>}
          <div>
            <p className="font-semibold">{emp?.name ?? 'Unassigned shift'}</p>
            <p className="text-sm text-muted-foreground">{emp ? positionName(emp.positionId) : 'Unassigned'} · <span className="capitalize">{shift.status}</span></p>
          </div>
          <div className="ml-auto text-right">
            <p className="text-lg font-bold tabular">{currency(shiftPay(shift))}</p>
            <p className="text-sm text-muted-foreground">est. pay</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Detail label="Time" value={shiftRange(shift)} />
          <Detail label="Length" value={formatHours(shiftHours(shift))} />
          <Detail label="Location" value={locationName(shift.locationId)} />
          <Detail label="Team" value={<span className="inline-flex items-center gap-1.5"><DeptDot dept={dept} /> {departmentName(shift.departmentId)}</span>} />
        </div>
        {shift.requiredSkills.length > 0 && (
          <div>
            <p className="mb-1.5 text-sm font-semibold text-muted-foreground">Required skills</p>
            <div className="flex flex-wrap gap-1.5">
              {shift.requiredSkills.map((s) => <Badge key={s} tone="primary">{s}</Badge>)}
            </div>
          </div>
        )}
        {shift.note && <p className="rounded-lg bg-warning/10 p-2.5 text-[13px] text-foreground">{shift.note}</p>}
        <div className="flex gap-2 pt-1">
          {mine && <Button variant="outline" className="flex-1" onClick={onSwap}>Offer / Swap</Button>}
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Modal>
  )
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-secondary/40 p-2.5">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-medium">{value}</p>
    </div>
  )
}
