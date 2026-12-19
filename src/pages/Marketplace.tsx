import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  AlertCircle,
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
import { dayLabel, fullDate, shortDate } from '@/lib/dates'
import { hasShiftStarted, pickupIssue } from '@/lib/pickup'
import { cn, currency, formatHours, minutesToLabel, plural } from '@/lib/utils'

type View = 'open' | 'mine' | 'review'
type Sort = 'soon' | 'pay' | 'near'
const PAGE_SIZE = 12
const shiftColumns =
  'xl:grid-cols-[minmax(0,1.35fr)_minmax(10.75rem,1.15fr)_minmax(0,1fr)_6.25rem_7rem] xl:gap-4 xl:px-5'
const dateColors = {
  floor: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  kitchen: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200',
  bar: 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200',
  sales: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200',
  support: 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200',
  management: 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200',
}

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
        className="h-11 w-full min-w-0 appearance-none truncate rounded-lg border border-input bg-card pl-2 pr-6 text-sm font-medium focus-ring sm:pl-3 sm:pr-8"
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-muted-foreground"
      />
    </label>
  )
}

export default function Marketplace() {
  const shifts = useStore((s) => s.shifts)
  const leaves = useStore((s) => s.leaves)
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
  const view: View = viewParam === 'mine' || (viewParam === 'review' && canReview) ? viewParam : 'open'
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
        if (view === 'open' && fitOnly && pickupIssue(s, myShifts, me, now, leaves)) return false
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
  }, [list, department, location, view, fitOnly, myShifts, me, now, leaves, query, sort])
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
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold leading-tight tracking-[-0.045em] sm:text-[2.375rem]">
          Shift marketplace
        </h1>
        <Link
          to="/schedule"
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded-lg border border-input bg-card px-3 text-sm font-semibold hover:bg-secondary focus-ring"
        >
          <CalendarDays aria-hidden className="h-[18px] w-[18px]" />
          <span className="sr-only sm:not-sr-only">View schedule</span>
          <ArrowUpRight aria-hidden className="hidden h-4 w-4 sm:block" />
        </Link>
      </header>

      <section aria-label="Browse shifts" className="space-y-5">
        <nav
          aria-label="Marketplace views"
          className="flex justify-between gap-2 border-b border-border sm:justify-start sm:gap-6"
        >
          {tabs.map((tab) => (
            <button
              key={tab.key}
              aria-current={view === tab.key ? 'page' : undefined}
              onClick={() => changeView(tab.key)}
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 border-b-[3px] pb-3 pt-1 text-sm font-bold focus-visible:outline focus-visible:outline-offset-[-2px] sm:gap-2 sm:px-1 sm:text-base',
                view === tab.key
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="sm:hidden">
                {tab.key === 'review' ? 'Review' : tab.key === 'mine' ? 'Mine' : 'Open'}
              </span>
              <span className="hidden sm:inline">{tab.name}</span>
              <span
                className={cn(
                  'min-w-5 rounded-md px-1.5 py-0.5 text-xs tabular sm:min-w-6 sm:text-sm',
                  view === tab.key ? 'bg-primary text-primary-foreground' : 'bg-secondary',
                )}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </nav>

        <div className="grid min-w-0 grid-cols-1 items-center gap-2 min-[365px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:flex md:flex-wrap md:gap-3">
          <label className="col-span-full flex h-11 min-w-0 items-center gap-2 rounded-lg border border-input bg-card px-3 focus-within:ring-2 focus-within:ring-ring md:min-w-[11rem] md:flex-1">
            <Search aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="sr-only">Search shifts</span>
            <input
              type="search"
              placeholder={view === 'review' ? 'Search shifts or people' : 'Search roles or skills'}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(PAGE_SIZE)
              }}
              className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground"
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
                'col-span-full inline-flex h-11 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold focus-ring',
                fitOnly
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-card hover:bg-secondary',
              )}
            >
              {fitOnly ? <Check className="h-4 w-4" /> : <SlidersHorizontal className="h-4 w-4" />}Fits my
              schedule
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <p role="status" className="text-base font-bold">
              {plural(filtered.length, view === 'open' ? 'shift' : 'request')}
              {filtered.length > 0 && (
                <span className="hidden font-medium text-muted-foreground md:inline">
                  {' '}
                  across {plural(new Set(filtered.map((s) => s.locationId)).size, 'location')}
                </span>
              )}
            </p>
            {hasFilters && (
              <button
                onClick={reset}
                className="rounded-sm text-sm font-semibold text-primary underline underline-offset-4 focus-ring"
              >
                Clear filters
              </button>
            )}
          </div>
          <label className="flex items-center gap-1 text-sm text-muted-foreground">
            Sort by
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as Sort)
                setLimit(PAGE_SIZE)
              }}
              className="rounded bg-transparent py-1 font-bold text-foreground focus-ring"
            >
              <option value="soon">Soonest</option>
              <option value="pay">Highest pay</option>
              <option value="near">Nearest</option>
            </select>
          </label>
        </div>

        {filtered.length ? (
          <div className="xl:overflow-hidden xl:rounded-2xl xl:border xl:border-border xl:bg-card xl:shadow-card">
            <div
              aria-hidden="true"
              className={cn(
                'hidden border-b border-border bg-secondary/60 py-3 text-sm font-semibold text-muted-foreground xl:grid',
                shiftColumns,
              )}
            >
              <span>Shift</span>
              <span>Time</span>
              <span>Location</span>
              <span>Est. pay</span>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 xl:block xl:divide-y xl:divide-border">
              {filtered.slice(0, limit).map((shift) => (
                <li key={shift.id} className="min-w-0">
                  <ShiftCard
                    shift={shift}
                    view={view}
                    issue={view === 'open' ? pickupIssue(shift, myShifts, me, now, leaves) : null}
                    onOpen={() => showDetail(shift)}
                  />
                </li>
              ))}
            </ul>
          </div>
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
  const pay = shiftPay(shift)
  const requester = getEmployee(shift.employeeId)
  const role = positionName(shift.positionId)
  const action = view === 'review' ? 'Review' : 'View shift'
  const status = view === 'mine' ? 'Awaiting approval' : issue ? 'Schedule conflict' : 'Fits your schedule'
  const StatusIcon = view === 'mine' ? Clock3 : issue ? AlertCircle : CheckCircle2

  return (
    <article
      className={cn(
        'group relative grid h-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-primary/[0.025] focus-within:border-primary sm:p-5 xl:rounded-none xl:border-0 xl:py-4',
        shiftColumns,
      )}
    >
      <div className="col-span-2 flex min-w-0 items-center gap-3 xl:col-span-1">
        <time
          dateTime={shift.date}
          aria-label={fullDate(shift.date)}
          className={cn(
            'flex h-[58px] w-[68px] shrink-0 flex-col items-center justify-center rounded-xl',
            dateColors[departmentKey(shift.departmentId)],
          )}
        >
          <span className="text-xs font-semibold">{dayLabel(shift.date)}</span>
          <span className="text-base font-bold leading-tight tracking-tight">{shortDate(shift.date)}</span>
        </time>
        <div className="min-w-0">
          <h2 className="text-lg font-bold leading-tight tracking-tight [overflow-wrap:anywhere]">{role}</h2>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            {departmentName(shift.departmentId)}
          </p>
        </div>
      </div>
      <div className="col-span-2 min-w-0 xl:col-span-1">
        <p className="flex items-center gap-2 text-base font-semibold tracking-tight tabular">
          <Clock3 aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground xl:hidden" />
          {shiftTime(shift)}
        </p>
        {view === 'review' ? (
          <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-primary">
            <UserRound aria-hidden size={16} className="shrink-0" />
            {requester?.name ?? 'Team member'}
          </p>
        ) : (
          <p
            title={issue ?? undefined}
            className={cn(
              'mt-1 flex items-center gap-1.5 text-sm font-medium',
              issue || view === 'mine'
                ? 'text-amber-800 dark:text-amber-300'
                : 'text-emerald-800 dark:text-emerald-300',
            )}
          >
            <StatusIcon aria-hidden size={16} className="shrink-0" />
            {status}
          </p>
        )}
      </div>
      <div className="col-span-2 flex min-w-0 items-center gap-2 self-start text-sm xl:col-span-1 xl:block xl:self-center">
        <MapPin aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground xl:hidden" />
        <p className="font-semibold leading-snug [overflow-wrap:anywhere]">
          {locationName(shift.locationId)}
        </p>
        {shift.distanceMi != null && (
          <p className="shrink-0 text-sm text-muted-foreground xl:mt-1">{shift.distanceMi} mi</p>
        )}
      </div>
      <div className="col-span-2 flex items-center justify-between gap-2 self-end border-t border-border pt-3 xl:contents">
        <div className="min-w-0">
          <p className="text-xl font-bold tracking-tight tabular">
            {currency(pay, { cents: pay % 1 !== 0 })}
            <span className="ml-1 text-sm font-medium text-muted-foreground xl:sr-only">est.</span>
          </p>
          <p className="text-sm text-muted-foreground">{formatHours(shiftHours(shift))} paid</p>
        </div>
        <button
          onClick={onOpen}
          aria-label={`${view === 'review' ? 'Review request' : 'View shift'} for ${role} on ${shift.date} at ${minutesToLabel(shift.start)}`}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary/10 px-2.5 text-sm font-bold text-primary transition-colors after:absolute after:inset-0 group-hover:bg-primary group-hover:text-primary-foreground focus-ring"
        >
          {action}
          <ArrowRight aria-hidden size={16} />
        </button>
      </div>
    </article>
  )
}
