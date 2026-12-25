import { incomingCount } from '@/lib/exchange'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, ArrowRight, CalendarDays, CalendarPlus, WandSparkles, ChevronLeft, ChevronRight, Clock3, Plus, Map, Repeat2, ShoppingBag } from 'lucide-react'
import { Avatar } from '@/components/ui'
import { StaffingOutlook } from '@/components/schedule/StaffingOutlook'
import { ShiftEditor } from '@/components/schedule/ShiftEditor'
import { shiftRange } from '@/components/shared/ShiftBits'
import { LOCATIONS } from '@/data/mock'
import { getEmployee, isScheduled, locationName, positionName, shiftHours, shiftPay, workingNow } from '@/data/selectors'
import { addDays, dayLabel, dayNum, format, fullDate, iso, parseISO, weekDates, weekRangeLabel } from '@/lib/dates'
import { currency, formatHours, minutesToLabel, plural } from '@/lib/utils'
import { attendance } from '@/lib/attendance'
import { useStore } from '@/store/useStore'
import './team-overview.css'

type Filter = 'all' | 'filled' | 'open' | 'draft'
const groups = [{ id: 'filled', label: 'Assigned' }, { id: 'open', label: 'Unfilled' }, { id: 'draft', label: 'Draft' }] as const

export function TeamOverview({ now, greeting }: { now: Date; greeting: string }) {
  const navigate = useNavigate()
  const [location, setLocation] = useState('')
  const [focus, setFocus] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [creating, setCreating] = useState(false)
  const shifts = useStore((s) => s.shifts)
  const me = useStore((s) => s.currentUserId)
  const swaps = useStore((s) => incomingCount(s.swaps, shifts, me, now))
  const timeOff = useStore((s) => s.leaves.filter((r) => r.employeeId !== s.currentUserId && r.status === 'pending').length)
  const pickups = shifts.filter((s) => s.status === 'pending' && s.employeeId).length
  const today = iso(now)
  const date = focus || today
  const cursor = parseISO(date)
  const week = weekDates(cursor)
  const selected = shifts.filter((s) => !location || s.locationId === location)
  const entries = useStore((s) => s.timeEntries)
  const unavailable = useStore((s) => s.clockUnavailable)
  const { active, working, paused, missing } = attendance(shifts, entries, now, location)
  const teamUrl = '/whos-working?' + new URLSearchParams({ location })
  const live = workingNow(selected, now)
  const days = week.map((day) => {
    const items = selected.filter((s) => s.date === day)
    const filled = items.filter(isScheduled)
    const draft = items.filter((s) => s.status === 'draft')
    return { day, items, filled, draft, open: items.filter((s) => s.status === 'open' || s.status === 'pending') }
  })
  const assigned = days.flatMap((d) => d.filled)
  const vacancies = days.flatMap((d) => d.open)
  const drafts = days.flatMap((d) => d.draft)
  const total = assigned.length + vacancies.length
  const bars = groups.filter((group) => filter === 'all' || group.id === filter).reverse()
  const count = (d: typeof days[number]) => filter === 'all' ? d.items.length : d[filter].length
  const scale = Math.max(1, ...days.map(count))
  const current = days.find((d) => d.day === date)!
  const rows = [...(filter === 'all' ? current.items : current[filter])].sort((a,b) => a.start - b.start)
  const url = (day: string, scope = '', view = 'week') => '/schedule?' + new URLSearchParams({
    date: day, view, ...(location && { location }), ...(scope && { scope }),
  })
  return <>
    <section className="team-banner">
      <img src="/images/lakeside.webp" alt="" />
      <p><CalendarDays size={17} /> {format(now, 'EEEE, MMMM d')}</p>
      <h1>{greeting}</h1>
      <div className="team-banner-links">
        <Link className="plan-link" to={'/planner?' + new URLSearchParams({ date, location })}><WandSparkles size={17} /> Plan coverage</Link>
        <Link to={url(date)}>View schedule <ArrowRight size={16} /></Link>
        <Link to={'/locations?' + new URLSearchParams({ date, focus:location })}><Map size={17} /> City view</Link>
        <button onClick={() => setCreating(true)}><Plus size={17} /> New shift</button>
      </div>
    </section>
    <StaffingOutlook now={now} location={location} />
    <div className="team-grid">
      <div className="dash-stack">
        <section className="dash-panel overview-chart">
          <div className="dash-section-header">
            <div>
              <h2>Weekly coverage</h2>
              <p className="dash-sub">{weekRangeLabel(cursor)}</p>
            </div>
            <select aria-label="Coverage location" className="h-10 max-w-full rounded-lg border border-border bg-card px-3 text-sm font-semibold focus-ring"
              value={location} onChange={(e) => setLocation(e.target.value)}>
              <option value="">All locations</option>
              {LOCATIONS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <div className="dash-week-controls">
              <button aria-label="Previous week" onClick={() => setFocus(iso(addDays(cursor, -7)))}><ChevronLeft size={16} /></button>
              <button onClick={() => setFocus('')}>Today</button>
              <button aria-label="Next week" onClick={() => setFocus(iso(addDays(cursor, 7)))}><ChevronRight size={16} /></button>
            </div>
          </div>
          <dl className="team-metrics">
            <div><dt>Shifts filled</dt><dd>{assigned.length}<span> / {total}</span></dd></div>
            <div><dt>Paid hours</dt><dd>{formatHours(assigned.reduce((sum, s) => sum + shiftHours(s), 0))}</dd></div>
            <div><dt>Est. labour</dt><dd>{currency(assigned.reduce((sum, s) => sum + shiftPay(s), 0))}</dd></div>
          </dl>
          <div className="coverage-bars" role="group" aria-label="View shifts by day">
            {days.map((d) => <button key={d.day} aria-pressed={d.day === date} onClick={() => setFocus(d.day)}
              aria-label={`${fullDate(d.day)}, ${d.filled.length} assigned, ${d.open.length} unfilled, ${d.draft.length} drafts`}>
              <span className="coverage-track">
                <b>{count(d)}</b>
                {bars.map(({ id }) => d[id].length > 0 &&
                  <i key={id} className={id} style={{ height: (d[id].length / scale * 80) + '%' }} />)}
              </span>
              <span className="coverage-date">{dayLabel(d.day)} <strong>{dayNum(d.day)}</strong></span>
            </button>)}
          </div>
          <div className="coverage-legend">
            {groups.map(({ id, label }) => <button key={id} aria-pressed={filter === id}
              onClick={() => setFilter(filter === id ? 'all' : id)}><i className={id} />{label} · {days.reduce((sum, d) => sum + d[id].length, 0)}</button>)}
          </div>
          {drafts.length > 0 && <Link className="team-draft-link" to={url(drafts[0].date, 'draft')}>{plural(drafts.length, 'draft')} to review <ArrowRight size={16} /></Link>}
        </section>
        <section className="dash-panel team-agenda">
          <div className="dash-section-header">
            <h2>{date === today ? 'Today’s shifts' : fullDate(date)}</h2>
            <Link className="dash-text-link" to={url(date, filter === 'all' ? '' : filter === 'open' ? 'unfilled' : filter, 'day')}>View day <ArrowUpRight size={16} /></Link>
          </div>
          <div aria-live="polite">
            <p className="dash-sub">{plural(rows.length, 'shift')}{filter !== 'all' && <button className="ml-2 font-semibold text-primary" onClick={() => setFilter('all')}>Clear filter</button>}</p>
            {rows.slice(0, 6).map((s) => {
              const person = getEmployee(s.employeeId)
              return <Link className="team-slot" key={s.id} to={url(date, '', 'day') + '&shift=' + encodeURIComponent(s.id)}>
                <span className="team-slot-time">{shiftRange(s)}</span>
                <span><strong>{person?.name ?? 'Unassigned'}</strong><small>{positionName(s.positionId)} · {locationName(s.locationId)}</small></span>
                <span className={isScheduled(s) ? 'text-success' : 'text-warning'}>{isScheduled(s) ? 'Assigned' : s.status}</span>
                <ChevronRight size={15} />
              </Link>
            })}
            {!rows.length && <p className="dash-empty">No shifts match this selection.</p>}
          </div>
        </section>
      </div>
      <div className="dash-stack">
        {!unavailable && <section className="dash-panel team-presence">
          <div className="dash-section-header"><h2 className="live-title"><i />Live attendance</h2>
            <Link className="dash-text-link" to={teamUrl}>View <ArrowUpRight size={15} /></Link>
          </div>
          <div><Link to={teamUrl + '&view=working'}><b>{working.length}</b>Working</Link><Link to={teamUrl + '&view=break'}><b>{paused.length}</b>On break</Link>
            <Link to={teamUrl + '&view=missing'}><b>{missing.length}</b>No active clock</Link></div>
        </section>}
        <section className="dash-panel team-inbox">
          <div className="dash-section-header"><h2>Needs review</h2><span>{pickups + swaps + timeOff}</span></div>
          {[
            { to: '/marketplace?view=review', title: 'Shift pickups', Icon: ShoppingBag, count: pickups, color: 'blue' },
            { to: '/swaps?tab=incoming', title: 'Offers for you', Icon: Repeat2, count: swaps, color: 'violet' },
            { to: '/leave?tab=team', title: 'Time off', Icon: CalendarPlus, count: timeOff, color: 'orange' },
          ].map(({ to, title, Icon, count, color }) => <Link key={to} to={to} className="dash-action">
            <span className={'dash-action-icon ' + color}><Icon size={20} /></span>
            <strong>{title}</strong><b>{count}</b><ChevronRight size={16} />
          </Link>)}
        </section>
        {active.length > 0 && <section className="dash-panel dash-team">
          <div className="dash-section-header">
            <h2 className="live-title"><i />Clocked in · {active.length}</h2>
            <Link className="dash-text-link" to="/clock?view=team">Timesheet <ArrowUpRight size={15} /></Link>
          </div>
          <ul>{active.slice(0, 5).map((entry) => {
            const name = getEmployee(entry.employeeId)?.name ?? 'Team member'
            return <li key={entry.id}>
              <Avatar name={name} size="sm" />
              <div><strong>{name}</strong><span>{locationName(entry.locationId)}</span></div>
              <small>{entry.breaks[entry.breaks.length - 1]?.end === null ? 'On break' : 'Since ' + format(entry.start, 'h:mm a')}</small>
            </li>
          })}</ul>
        </section>}
        <section className="dash-panel dash-team">
          <div className="dash-section-header">
            <h2>Scheduled now</h2>
            <Link className="dash-text-link" to={teamUrl}>View team <ArrowUpRight size={15} /></Link>
          </div>
          {live.length ? <ul>
            {live.slice(0, 5).map(({ employee, shift }) => <li key={shift.id}>
              <Avatar name={employee.name} size="sm" />
              <div><strong>{employee.name}</strong><span>{positionName(shift.positionId)}</span></div>
              <small>Until {minutesToLabel(shift.end)}</small>
            </li>)}
          </ul> : <p className="dash-empty"><Clock3 size={17} />No one is scheduled right now.</p>}
        </section>
      </div>
    </div>
    {creating && <ShiftEditor date={date} locationId={location} onClose={() => setCreating(false)}
      onSaved={(day) => navigate('/schedule?date=' + day + '&scope=draft')} />}
  </>
}
