import { useMemo, useState } from 'react'
import { TeamOverview } from './TeamOverview'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Megaphone,
  Pin,
  Repeat2,
  ShoppingBag,
  Sparkles,
  Timer,
  TriangleAlert,
  Users,
} from 'lucide-react'
import { Avatar } from '@/components/ui'
import { getEmployee, isScheduled, locationName, positionName, shiftHours, shiftPay, workingNow } from '@/data/selectors'
import type { Employee, Shift } from '@/data/types'
import { useNow } from '@/hooks/useNow'
import { addDays, dayLabel, dayNum, format, fullDate, iso, parseISO, shortDate, weekDates, shiftTime } from '@/lib/dates'
import { findDoubleBooks } from '@/lib/staffing'
import { hasShiftStarted } from '@/lib/pickup'
import { cn, currency, formatHours, minutesToLabel, plural, relativeTime } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import './dashboard.css'


function timeRange(shift: Shift) {
  return `${minutesToLabel(shift.start)} – ${minutesToLabel(shift.end)}${shift.end >= 1440 ? ' (+1 day)' : ''}`
}

function NextShift({ next, now }: { next?: Shift; now: Date }) {
  const active = next && shiftTime(next, next.start) <= now.getTime()
  const day = next && (next.date === iso(now) ? 'Today'
    : next.date === iso(addDays(now, 1)) ? 'Tomorrow' : format(parseISO(next.date), 'EEEE'))
  return (
    <section className="dash-feature" aria-labelledby="dash-next-title">
      <img className="dash-photo" src="/images/lakeside.webp" alt="" />
      <div className="dash-feature-copy">
        <p className="dash-feature-label">
          <CalendarDays size={18} /> {active ? 'Current shift' : 'Next shift'}
        </p>
        {next && <p className="dash-feature-date">{day}, {shortDate(next.date)}</p>}
        <h2 id="dash-next-title">{next ? timeRange(next) : 'No upcoming shifts'}</h2>
        {next ? (
          <p className="dash-feature-place">
            <MapPin size={17} /> {positionName(next.positionId)} · {locationName(next.locationId)}
          </p>
        ) : (
          <p className="dash-feature-place">Find an opening that fits your week.</p>
        )}
        <Link className="dash-feature-link" to={next ? `/schedule?date=${next.date}` : '/marketplace'}>
          {next ? 'View schedule' : 'Explore open shifts'} <ArrowRight size={17} />
        </Link>
      </div>
    </section>
  )
}

function WeekSummary({ entries, employee }: { entries: Shift[]; employee?: Employee }) {
  const hours = entries.reduce((total, s) => total + shiftHours(s), 0)
  const earnings = entries.reduce((total, s) => total + shiftPay(s), 0)
  const goal = employee?.availability.preferred ?? 0
  const progress = goal > 0 ? Math.min(100, Math.max(0, 100 * hours / goal)) : 0
  return (
    <section className="dash-panel dash-summary" aria-labelledby="dash-summary-title">
      <div className="dash-section-header">
        <h2 id="dash-summary-title">This week</h2>
        <Link className="dash-text-link" to="/availability">
          {goal ? 'Edit goal' : 'Set goal'} <ArrowUpRight size={16} />
        </Link>
      </div>
      <div className="dash-summary-body">
        <div className="dash-hours" style={{
          background: `conic-gradient(#315dfb, #8065fa ${progress * 0.65}%, #52b6ff ${progress}%, hsl(var(--secondary)) ${progress}%)`,
        }}>
          <div>
            <strong>{Number(hours.toFixed(1))}h</strong>
            <span>{goal ? `of ${goal}h goal` : 'scheduled'}</span>
          </div>
        </div>
        <dl className="dash-totals">
          <div>
            <dt>Shifts</dt>
            <dd>{entries.length}</dd>
          </div>
          <div>
            <dt>Estimated pay</dt>
            <dd>{currency(earnings)}</dd>
          </div>
        </dl>
      </div>
    </section>
  )
}

function Roster({ mine, today }: { mine: Shift[]; today: string }) {
  const [weekOffset, setWeekOffset] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const days = weekDates(addDays(parseISO(today), weekOffset * 7))
  const entries = mine.filter((s) => days.includes(s.date))
  const activeDay = selected && days.includes(selected) ? selected : null
  const listed = activeDay ? entries.filter((s) => s.date === activeDay) : entries
  const range = `${shortDate(days[0])} – ${shortDate(days[6])}, ${days[6].slice(0, 4)}`

  function moveWeek(offset: number) {
    setWeekOffset(offset)
    setSelected(null)
  }

  return (
    <section className="dash-panel dash-roster" aria-labelledby="dash-roster-title">
      <div className="dash-section-header">
        <div>
          <h2 id="dash-roster-title">My schedule</h2>
          <p className="dash-sub">{range}</p>
        </div>
        <div className="dash-week-controls">
          <button type="button" aria-label="Previous week" onClick={() => moveWeek(weekOffset - 1)}>
            <ChevronLeft size={16} />
          </button>
          <button type="button" onClick={() => moveWeek(0)}>
            This week
          </button>
          <button type="button" aria-label="Next week" onClick={() => moveWeek(weekOffset + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="dash-days" aria-label="Filter shifts by day">
        {days.map((date) => {
          const count = entries.filter((s) => s.date === date).length
          return (
            <button
              type="button"
              key={date}
              onClick={() => setSelected(activeDay === date ? null : date)}
              className={cn('dash-day', date === today && 'is-today', activeDay === date && 'is-selected')}
              aria-pressed={activeDay === date}
              aria-current={date === today ? 'date' : undefined}
              aria-label={`${fullDate(date)}, ${plural(count, 'shift')}`}
            >
              <span>{dayLabel(date)}</span>
              <b>{dayNum(date)}</b>
              <span className={cn('dash-day-mark', count > 0 && 'has-shift')} aria-hidden="true" />
            </button>
          )
        })}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div className="dash-list-label">
          <p>{activeDay ? fullDate(activeDay) : 'Scheduled shifts'}</p>
          {activeDay && (
            <button type="button" onClick={() => setSelected(null)}>
              Show full week
            </button>
          )}
        </div>
        {listed.length > 0 ? (
          <ul className="dash-shifts">
            {listed.map((s) => (
              <li key={s.id}>
                <Link
                  to={`/schedule?date=${s.date}`}
                  aria-label={`${fullDate(s.date)}, ${positionName(s.positionId)}, ${timeRange(s)}. View schedule`}
                >
                  <span className="dash-date-tile" aria-hidden="true">
                    <span>{dayLabel(s.date)}</span>
                    <b>{dayNum(s.date)}</b>
                  </span>
                  <div className="dash-shift-name">
                    <strong>{positionName(s.positionId)}</strong>
                    <span>{locationName(s.locationId)}</span>
                  </div>
                  <div className="dash-shift-time">
                    <strong>{timeRange(s)}</strong>
                    <span>{formatHours(shiftHours(s))} paid</span>
                  </div>
                  <ChevronRight size={15} className="dash-row-end" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">No shifts scheduled {activeDay ? 'on this day' : 'for this week'}.</p>
        )}
      </div>
    </section>
  )
}

export default function Dashboard() {
  const [params, setParams] = useSearchParams()
  const now = useNow(60_000)
  const today = iso(now)
  const shifts = useStore((s) => s.shifts)
  const currentUserId = useStore((s) => s.currentUserId)
  const clock = useStore((s) => s.clock)
  const isManager = useStore((s) => s.role !== 'employee')
  const announcements = useStore((s) => s.announcements)
  const swaps = useStore((s) => s.swaps)
  const leaves = useStore((s) => s.leaves)
  const me = getEmployee(currentUserId)

  const canPlan = isManager && !!me && me.role !== 'employee'
  const personal = !canPlan || params.get('view') === 'personal'
  const week = weekDates(now)
  const scheduled = useMemo(() => shifts.filter(isScheduled), [shifts])
  const mine = useMemo(
    () =>
      scheduled
        .filter((s) => s.employeeId === currentUserId)
        .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start),
    [scheduled, currentUserId],
  )
  const entries = mine.filter((s) => week.includes(s.date))
  const next = mine.find((s) => shiftTime(s, s.end) > now.getTime())
  const working = workingNow(scheduled, now)
  const team = [...new Map(working.map((item) => [item.employee.id, item])).values()]
  const open = shifts.filter((s) => !s.employeeId && s.status === 'open' && !hasShiftStarted(s, now)).length
  const overlap = findDoubleBooks(entries).length > 0
  const weeklyMax = me?.availability.max
  const overMax = weeklyMax !== undefined && entries.reduce((sum, s) => sum + shiftHours(s), 0) > weeklyMax
  const pendingSwaps = swaps.filter(
    (s) => s.status === 'pending' && (isManager || s.toEmployeeId === currentUserId),
  ).length
  const pendingLeaves = isManager
    ? leaves.filter((l) => l.status === 'pending' && l.employeeId !== currentUserId).length
    : 0
  const pendingPickups = isManager ? shifts.filter((s) => s.status === 'pending' && s.employeeId).length : 0
  const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="dash">
      {canPlan && <div className="overview-toolbar">
        <div role="group" aria-label="Dashboard view">
          <button aria-pressed={!personal} onClick={() => setParams({})}><Users size={17} />Team overview</button>
          <button aria-pressed={personal} onClick={() => setParams({ view: 'personal' })}><CalendarDays size={17} />My week</button>
        </div>
        {!personal && <Link className="dash-text-link" to="/clock" aria-label="Time clock"><Timer size={20} /><span>{clock.onBreak ? 'On break' : clock.clockedIn ? 'Clocked in' : 'Time clock'}</span></Link>}
      </div>}
      {!personal ? <TeamOverview now={now} greeting={me?.firstName ? greeting + ', ' + me.firstName : greeting} /> : <>
      <header className="dash-greeting">
        <div>
          <h1>{greeting}{me?.firstName ? `, ${me.firstName}` : ''}</h1>
          <time dateTime={today}>{format(now, 'EEEE, MMMM d, yyyy')}</time>
        </div>
        <Link className="dash-clock-link" to="/clock">
          <Timer size={19} />
          {clock.onBreak ? 'On break' : clock.clockedIn ? 'Clocked in' : 'Time clock'}
        </Link>
      </header>

      <div className="dash-grid">
        <NextShift next={next} now={now} />
        <WeekSummary entries={entries} employee={me} />
      </div>

      {(overlap || overMax) && (
        <Link className="dash-warning" to="/schedule">
          <TriangleAlert size={17} />
          <span>
            {[overlap && 'Overlapping shifts', overMax && 'Hours above your weekly maximum']
              .filter(Boolean)
              .join(' · ')}
          </span>
          <ArrowRight size={15} />
        </Link>
      )}

      <div className="dash-grid dash-lower">
        <Roster mine={mine} today={today} />
        <div className="dash-stack">
          <section className="dash-panel dash-actions" aria-labelledby="dash-actions-title">
            <h2 id="dash-actions-title">Quick actions</h2>
            {[
              {
                to: '/marketplace',
                Icon: ShoppingBag,
                label: 'Pick up a shift',
                detail: plural(open, 'opening'),
                color: 'blue',
              },
              { to: '/swaps', Icon: Repeat2, label: 'Offer a shift', detail: '', color: 'violet' },
              { to: '/leave?tab=new', Icon: CalendarPlus, label: 'Request leave', detail: '', color: 'orange' },
            ].map(({ to, Icon, label, detail, color }) => (
              <Link key={to} className="dash-action" to={to}>
                <span className={`dash-action-icon ${color}`}>
                  <Icon size={20} />
                </span>
                <strong>{label}</strong>
                {detail && <small>{detail}</small>}
                <ChevronRight size={15} className="dash-row-end" />
              </Link>
            ))}
          </section>
          <section className="dash-panel dash-team" aria-labelledby="dash-team-title">
            <div className="dash-section-header">
              <h2 id="dash-team-title">On shift now</h2>
              <Link className="dash-text-link" to="/whos-working">
                View team <ArrowUpRight size={13} />
              </Link>
            </div>
            {team.length ? (
              <ul>
                {team.slice(0, 3).map(({ shift, employee }) => (
                  <li key={employee.id}>
                    <Avatar name={employee.name} size="sm" />
                    <div>
                      <strong>{employee.name}</strong>
                      <span>{positionName(shift.positionId)}</span>
                    </div>
                    <small>Until {minutesToLabel(shift.end)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dash-empty">
                <Users size={16} /> No one is scheduled right now.
              </p>
            )}
          </section>
        </div>
      </div>

      <div className="dash-grid dash-lower">
        <section className="dash-panel dash-notes" aria-labelledby="dash-notes-title">
          <div className="dash-section-header">
            <h2 id="dash-notes-title">Team announcements</h2>
            <Megaphone size={17} className="dash-muted" />
          </div>
          {announcements.length > 0 ? (
            announcements.slice(0, 3).map((a) => (
              <details key={a.id}>
                <summary>
                  <div>
                    <strong>{a.title}</strong>
                    <span>
                      {getEmployee(a.authorId)?.name ?? 'Team'} · {relativeTime(a.createdAt, now)}
                    </span>
                  </div>
                  {a.pinned && (
                    <span className="dash-pin">
                      <Pin size={12} /> Pinned
                    </span>
                  )}
                  <ChevronRight size={15} className="dash-row-end" />
                </summary>
                <p>{a.body}</p>
              </details>
            ))
          ) : (
            <p className="dash-empty">There are no announcements yet.</p>
          )}
        </section>
        <div className="dash-stack">
          {pendingSwaps + pendingLeaves + pendingPickups > 0 && (
            <section className="dash-panel dash-requests" aria-labelledby="dash-requests-title">
              <h2 id="dash-requests-title">Awaiting review</h2>
              {pendingPickups > 0 && (
                <Link to="/marketplace?view=review">
                  <ShoppingBag size={16} />
                  {plural(pendingPickups, 'pickup request')}
                  <ChevronRight size={14} />
                </Link>
              )}
              {pendingSwaps > 0 && (
                <Link to="/swaps?tab=incoming">
                  <Repeat2 size={16} />
                  {plural(pendingSwaps, 'swap request')}
                  <ChevronRight size={14} />
                </Link>
              )}
              {pendingLeaves > 0 && (
                <Link to="/leave?tab=team">
                  <CalendarDays size={16} />
                  {plural(pendingLeaves, 'leave request')}
                  <ChevronRight size={14} />
                </Link>
              )}
            </section>
          )}
          <Link className="dash-panel dash-assist" to="/assistant">
            <Sparkles size={18} />
            <strong>Ask Cadence</strong>
            <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>
      </>}
    </div>
  )
}
