import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Inbox,
  MapPin,
  Search,
  SlidersHorizontal,
  Store,
  UserRound,
} from 'lucide-react'
import { useStore } from '@/store/useStore'
import type { Shift } from '@/data/types'
import {
  departmentKey,
  departmentName,
  getEmployee,
  locationName,
  positionName,
  shiftHours,
  shiftPay,
} from '@/data/selectors'
import { Button, EmptyState } from '@/components/ui'
import { PageShell } from '@/components/layout/PageHeader'
import { PickupDialog, shiftTime } from '@/components/marketplace/PickupDialog'
import { useNow } from '@/hooks/useNow'
import { dayLabel, dayNum, format, parseISO } from '@/lib/dates'
import { hasShiftStarted, pickupIssue } from '@/lib/pickup'
import { cn, currency, formatHours, minutesToLabel, plural } from '@/lib/utils'

type View = 'open' | 'mine' | 'review'
type Sort = 'soon' | 'pay' | 'near'
const PAGE_SIZE = 12

const byStart = (a: Shift, b: Shift) =>
  a.date.localeCompare(b.date) || a.start - b.start || a.id.localeCompare(b.id)

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: React.ReactNode
}) {
  return (
    <label className="relative flex min-w-0 items-center">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full min-w-0 appearance-none truncate rounded-lg border border-border bg-card pl-3 pr-8 text-sm focus-ring"
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-muted-foreground"
      />
    </label>
  )
}

export default function Marketplace() {
  const shifts = useStore((s) => s.shifts)
  const me = useStore((s) => s.currentUserId)
  const role = useStore((s) => s.role)
  const canReview = role !== 'employee' && ['manager', 'admin'].includes(getEmployee(me)?.role ?? '')
  const now = useNow()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [department, setDepartment] = useState('')
  const [location, setLocation] = useState('')
  const [fitOnly, setFitOnly] = useState(false)
  const [sort, setSort] = useState<Sort>('soon')
  const [limit, setLimit] = useState(PAGE_SIZE)

  const viewParam = params.get('view')
  const view: View =
    viewParam === 'mine' || (viewParam === 'review' && canReview) ? viewParam : 'open'
  const detailId = params.get('shift')
  const reviewerFor = view === 'review' ? (params.get('requester') ?? undefined) : undefined
  const open = useMemo(
    () => shifts.filter((s) => s.status === 'open' && !s.employeeId && !hasShiftStarted(s, now)),
    [shifts, now],
  )
  const pending = useMemo(() => shifts.filter((s) => s.status === 'pending' && s.employeeId), [shifts])
  const mine = useMemo(() => pending.filter((s) => s.employeeId === me), [pending, me])
  const myShifts = useMemo(() => shifts.filter((s) => s.employeeId === me), [shifts, me])
  const list = view === 'open' ? open : view === 'mine' ? mine : pending
  const departments = [...new Set(shifts.map((s) => s.departmentId))].sort((a, b) =>
    departmentName(a).localeCompare(departmentName(b)),
  )
  const locations = [...new Set(shifts.map((s) => s.locationId))].sort((a, b) =>
    locationName(a).localeCompare(locationName(b)),
  )
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return list
      .filter((s) => {
        if (department && department !== s.departmentId) return false
        if (location && location !== s.locationId) return false
        if (view === 'open' && fitOnly && pickupIssue(s, myShifts, me, now)) return false
        const searchFields = [
          positionName(s.positionId),
          locationName(s.locationId),
          departmentName(s.departmentId),
          ...s.requiredSkills,
        ]
        if (view === 'review') searchFields.push(getEmployee(s.employeeId)?.name ?? '')
        return !term || searchFields.some((field) => field.toLowerCase().includes(term))
      })
      .sort((a, b) => {
        if (sort === 'pay') return shiftPay(b) - shiftPay(a) || byStart(a, b)
        if (sort === 'near') return (a.distanceMi ?? Infinity) - (b.distanceMi ?? Infinity) || byStart(a, b)
        return byStart(a, b)
      })
  }, [list, department, location, view, fitOnly, myShifts, me, now, query, sort])
  const hasFilters = Boolean(query || department || location || fitOnly)

  const reset = () => {
    setQuery('')
    setDepartment('')
    setLocation('')
    setFitOnly(false)
    setLimit(PAGE_SIZE)
  }
  const changeView = (next: View) => {
    reset()
    setParams(next === 'open' ? {} : { view: next }, { replace: true })
  }
  const showDetail = (shift: Shift) => {
    const next = new URLSearchParams(params)
    next.set('shift', shift.id)
    if (view === 'review' && shift.employeeId) next.set('requester', shift.employeeId)
    setParams(next, { replace: true })
  }
  const hideDetail = () => {
    const next = new URLSearchParams(params)
    next.delete('shift')
    next.delete('requester')
    setParams(next, { replace: true })
  }

  const tabs: { key: View; name: string; count: number }[] = [
    { key: 'open', name: 'Open shifts', count: open.length },
    { key: 'mine', name: 'My requests', count: mine.length },
  ]
  if (canReview) tabs.push({ key: 'review', name: 'Team requests', count: pending.length })

  return (
    <PageShell className="max-w-[1320px] space-y-5 sm:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl tracking-tight sm:text-5xl">Shift marketplace</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {plural(open.length, 'open shift')} across{' '}
            {plural(new Set(open.map((s) => s.locationId)).size, 'location')}.
          </p>
        </div>
        <Link
          to="/schedule"
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium hover:bg-secondary focus-ring"
        >
          <CalendarDays aria-hidden className="h-4 w-4" />
          View schedule
          <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
        </Link>
      </header>

      <section aria-label="Browse shifts" className="space-y-5">
        <nav
          aria-label="Marketplace views"
          className="flex gap-1 overflow-x-auto border-b border-border sm:gap-3"
        >
          {tabs.map((tab) => (
            <button
              key={tab.key}
              aria-current={view === tab.key ? 'page' : undefined}
              onClick={() => changeView(tab.key)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-1.5 pb-3 pt-1 text-[13px] font-semibold focus-visible:outline focus-visible:outline-offset-[-2px] sm:gap-2 sm:px-2 sm:text-sm',
                view === tab.key
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="sm:hidden">{tab.key === 'review' ? 'To review' : tab.name}</span>
              <span className="hidden sm:inline">{tab.name}</span>
              <span
                className={cn(
                  'rounded-md px-1.5 text-[11px] tabular',
                  view === tab.key ? 'bg-primary/10' : 'bg-secondary',
                )}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </nav>

        <div className="grid min-w-0 grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
          <label className="col-span-2 flex h-10 min-w-0 items-center gap-2 rounded-lg border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-ring sm:min-w-[12rem] sm:flex-1">
            <Search aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="sr-only">Search shifts</span>
            <input
              type="search"
              placeholder={view === 'review' ? 'Search shifts or people' : 'Search roles, locations, skills'}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(PAGE_SIZE)
              }}
              className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
          <FilterSelect
            label="Department"
            value={department}
            onChange={(value) => {
              setDepartment(value)
              setLimit(PAGE_SIZE)
            }}
          >
            <option value="">All departments</option>
            {departments.map((id) => (
              <option key={id} value={id}>
                {departmentName(id)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            label="Location"
            value={location}
            onChange={(value) => {
              setLocation(value)
              setLimit(PAGE_SIZE)
            }}
          >
            <option value="">All locations</option>
            {locations.map((id) => (
              <option key={id} value={id}>
                {locationName(id)}
              </option>
            ))}
          </FilterSelect>
          {view === 'open' && (
            <button
              title="Only show shifts that do not overlap your roster"
              aria-pressed={fitOnly}
              onClick={() => {
                setFitOnly(!fitOnly)
                setLimit(PAGE_SIZE)
              }}
              className={cn(
                'col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium focus-ring',
                fitOnly
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'border-border bg-card hover:bg-secondary',
              )}
            >
              {fitOnly ? <Check className="h-4 w-4" /> : <SlidersHorizontal className="h-4 w-4" />}Fits my
              schedule
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <p role="status" className="text-sm font-semibold">
              {plural(filtered.length, view === 'open' ? 'shift' : 'request')}
            </p>
            {hasFilters && (
              <button
                onClick={reset}
                className="rounded-sm text-xs font-medium text-primary underline underline-offset-4 focus-ring"
              >
                Clear filters
              </button>
            )}
          </div>
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            Sort by
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as Sort)
                setLimit(PAGE_SIZE)
              }}
              className="rounded bg-transparent py-1 font-semibold text-foreground focus-ring"
            >
              <option value="soon">Soonest</option>
              <option value="pay">Highest pay</option>
              <option value="near">Nearest</option>
            </select>
          </label>
        </div>

        {filtered.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.slice(0, limit).map((shift) => (
              <li key={shift.id} className="min-w-0">
                <ShiftCard
                  shift={shift}
                  view={view}
                  issue={view === 'open' ? pickupIssue(shift, myShifts, me, now) : null}
                  onOpen={() => showDetail(shift)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={view === 'open' ? Store : Inbox}
            className="rounded-xl border border-dashed border-border bg-card/50"
            title={
              hasFilters
                ? 'No matching shifts'
                : view === 'open'
                  ? 'No open shifts'
                  : view === 'mine'
                    ? 'No pending requests'
                    : 'All requests reviewed'
            }
            description={
              hasFilters
                ? 'Try another search or clear your filters.'
                : view === 'open'
                  ? 'Future openings will appear here when your team posts them.'
                  : view === 'mine'
                    ? 'Request an open shift to follow its approval here.'
                    : 'Pickup requests will appear here when someone on your team requests a shift.'
            }
            action={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={reset}>
                  Reset filters
                </Button>
              ) : view === 'mine' ? (
                <Button variant="outline" size="sm" onClick={() => changeView('open')}>
                  Browse open shifts
                </Button>
              ) : undefined
            }
          />
        )}
        {filtered.length > limit && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={() => setLimit(limit + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, filtered.length - limit)} more
            </Button>
          </div>
        )}
      </section>

      {detailId && (
        <PickupDialog key={detailId} shiftId={detailId} reviewerFor={reviewerFor} onClose={hideDetail} />
      )}
    </PageShell>
  )
}

function ShiftCard({
  shift,
  view,
  issue,
  onOpen,
}: {
  shift: Shift
  view: View
  issue: string | null
  onOpen: () => void
}) {
  const isOpen = view === 'open'
  const departmentColor = `var(--dept-${departmentKey(shift.departmentId)})`
  return (
    <article className="flex h-full flex-col rounded-xl border border-border bg-card transition-colors hover:border-primary/40">
      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <time
              dateTime={shift.date}
              style={{
                backgroundColor: `hsl(${departmentColor} / 0.10)`,
                borderTopColor: `hsl(${departmentColor} / 0.65)`,
              }}
              className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-md border-t-2"
            >
              <span className="text-[10px] font-semibold uppercase leading-none tracking-wider text-muted-foreground">
                {format(parseISO(shift.date), 'MMM')}
              </span>
              <span className="mt-1 font-display text-2xl leading-none tabular">{dayNum(shift.date)}</span>
            </time>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">
                {departmentName(shift.departmentId)}
              </p>
              <h2 className="mt-0.5 text-lg font-semibold leading-tight tracking-tight">
                {positionName(shift.positionId)}
              </h2>
            </div>
          </div>
        </div>
        <div className="space-y-2 text-[13px]">
          <p className="flex items-center gap-2">
            <Clock3 aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
            {dayLabel(shift.date)} · {shiftTime(shift)}
          </p>
          <p className="flex items-center gap-2">
            <MapPin aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {locationName(shift.locationId)}
              {shift.distanceMi != null && (
                <span className="text-muted-foreground"> · {shift.distanceMi} mi</span>
              )}
            </span>
          </p>
          {view === 'review' && (
            <p className="flex items-center gap-2 font-medium">
              <UserRound aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
              {getEmployee(shift.employeeId)?.name ?? 'Team member'}
            </p>
          )}
        </div>
        <p
          title={issue ?? undefined}
          className={cn(
            'mt-auto flex items-center gap-1.5 pt-1 text-xs font-medium',
            isOpen && !issue ? 'text-primary' : 'text-muted-foreground',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'h-1.5 w-1.5 shrink-0 rounded-full',
              isOpen && !issue ? 'bg-primary' : 'bg-amber-600 dark:bg-amber-400',
            )}
          />
          {isOpen ? (issue ? 'Schedule conflict' : 'Fits your schedule') : 'Awaiting approval'}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:px-5">
        <p className="text-xs text-muted-foreground">
          <span
            className="mr-1 text-lg font-semibold tracking-tight text-foreground tabular"
            title="Estimated gross pay"
          >
            {currency(shiftPay(shift), { cents: shiftPay(shift) % 1 !== 0 })}
          </span>{' '}
          est. · {formatHours(shiftHours(shift))}
        </p>
        <button
          onClick={onOpen}
          aria-label={`${view === 'review' ? 'Review request' : 'View shift'} for ${positionName(shift.positionId)} on ${shift.date} at ${minutesToLabel(shift.start)}`}
          className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold text-primary hover:bg-primary/10 focus-ring"
        >
          {view === 'review' ? 'Review' : 'View shift'}
          <ArrowRight aria-hidden className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  )
}
