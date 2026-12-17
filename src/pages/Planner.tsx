import { useMemo, useState } from 'react'
import { isValid } from 'date-fns'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Info, MapPin, RefreshCw, UserRoundPlus, WandSparkles } from 'lucide-react'
import { PageShell } from '@/components/layout/PageHeader'
import { Avatar, Button, Modal } from '@/components/ui'
import { shiftRange } from '@/components/shared/ShiftBits'
import { EMPLOYEES, LOCATIONS } from '@/data/mock'
import { getEmployee, isScheduled, locationName, positionName, shiftHours, shiftPay } from '@/data/selectors'
import type { Shift } from '@/data/types'
import { useNow } from '@/hooks/useNow'
import { addDays, dayLabel, dayNum, iso, parseISO, shortDate, weekDates, weekRangeLabel } from '@/lib/dates'
import { coverageIndex, coverageIssue, openings, suggestCoverage, type Assignment, type PlanningData, type Priority } from '@/lib/coverage'
import { currency, formatHours, plural } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import './operations.css'

const hours = (rows: Assignment[]) => rows.reduce((total, p) => total + shiftHours(p.shift), 0)
const cost = (rows: Assignment[]) => rows.reduce((total, p) => total + shiftPay(p.shift), 0)

export default function Planner() {
  const now = useNow(30000)
  const [params, setParams] = useSearchParams()
  const location = LOCATIONS.find((l) => l.id === params.get('location'))?.id ?? ''
  const raw = params.get('date') ?? ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) && isValid(parseISO(raw)) ? parseISO(raw) : now
  const week = weekDates(date)
  const shifts = useStore((s) => s.shifts)
  const leaves = useStore((s) => s.leaves)
  const busy = useStore((s) => s.applyingCoverage)
  const [priority, setPriority] = useState<Priority>('fit')
  const change = (date: string, site = location) => setParams({ date, ...(site && { location: site }) })
  return <PageShell className="ops">
    <header className="op-head">
      <h1>Coverage planner</h1>
      <div className="op-tools">
        <select aria-label="Plan location" disabled={busy} value={location} onChange={(e) => change(week[0], e.target.value)}>
          <option value="">All locations</option>
          {LOCATIONS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <div className="op-nav">
          <button disabled={busy} aria-label="Previous week" onClick={() => change(iso(addDays(date, -7)))}><ChevronLeft /></button>
          <button disabled={busy} onClick={() => change(iso(now))}>This week</button>
          <button disabled={busy} aria-label="Next week" onClick={() => change(iso(addDays(date, 7)))}><ChevronRight /></button>
        </div>
      </div>
    </header>
    <Plan key={JSON.stringify([week[0], location, priority])} location={location} week={week} priority={priority} setPriority={setPriority}
      data={{ now, monday: week[0], shifts, leaves, employees: EMPLOYEES }} />
  </PageShell>
}

function Plan({ data, location, week, priority, setPriority }: {
  data: PlanningData; location: string; week: string[]; priority: Priority; setPriority: (v: Priority) => void
}) {
  const busy = useStore((s) => s.applyingCoverage)
  const apply = useStore((s) => s.applyCoverage)
  const [plan, setPlan] = useState(() => suggestCoverage(data, location, priority))
  const [day, setDay] = useState('')
  const [filter, setFilter] = useState<'all' | 'proposed' | 'open'>('all')
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(0)
  const { monday, shifts, leaves, employees } = data
  const index = useMemo(() => coverageIndex({ monday, shifts, leaves, employees }), [monday, shifts, leaves, employees])
  const open = openings(data, location)
  const selected = new Map(plan.map((p) => [p.shift.id, p]))
  const issue = plan.length ? coverageIssue(data, plan) : null
  const roster = shifts.filter((s) => week.includes(s.date) && (!location || s.locationId === location))
  const assigned = roster.filter(isScheduled)
  const unassigned = roster.filter((s) => s.status === 'open' || s.status === 'pending').length
  const total = assigned.length + unassigned
  const matched = issue ? 0 : plan.length
  const remaining = open.length - matched
  const shown = open.filter((s) => (!day || s.date === day) && (filter === 'all' || selected.has(s.id) === (filter === 'proposed')))
  const range = weekRangeLabel(parseISO(monday))
  const schedule = '/schedule?' + new URLSearchParams({ date: day || monday, ...(location && { location }) })
  const days = week.map((date) => {
    const count = open.filter((s) => s.date === date).length
    const picks = issue ? 0 : plan.filter((p) => p.shift.date === date).length
    return { date, count, picks }
  })
  const peak = Math.max(1, ...days.map((d) => d.count))
  const reset = (next: Assignment[]) => {
    setPlan(next)
    setError('')
    setSaved(0)
  }
  const rebuild = () => {
    reset(suggestCoverage(data, location, priority))
    setDay('')
    setFilter('all')
  }
  const change = (shift: Shift, employeeId: string) => {
    const next = plan.filter((p) => p.shift.id !== shift.id)
    if (employeeId) next.push({ shift, employeeId })
    reset(next.sort((a, b) => a.shift.date.localeCompare(b.shift.date) || a.shift.start - b.shift.start))
  }
  const confirm = async () => {
    const problem = await apply(monday, plan)
    setError(problem ?? '')
    if (!problem) {
      setReview(false)
      setSaved(plan.length)
      setPlan([])
      setDay('')
      setFilter('all')
    }
  }

  return <>
    <section className="op-hero">
      <div className="op-progress">
        <svg viewBox="0 0 112 112" aria-hidden="true">
          <circle cx="56" cy="56" r="49" />
          {[assigned.length + matched, assigned.length].map((count, i) => <circle key={i} cx="56" cy="56" r="49" pathLength="100"
            strokeDasharray={`${total ? count / total * 100 : 0} 100`} />)}
        </svg>
        <b>{total ? Math.round((assigned.length + matched) / total * 100) + '%' : '—'}</b>
      </div>
      <div className="op-forecast">
        <p><CalendarDays size={16} />{range}</p>
        <h2>{matched ? 'Projected coverage' : 'Current coverage'}</h2>
        <div className="op-legend"><span>{assigned.length} assigned</span><span>{matched} proposed</span><span>{unassigned - matched} unfilled</span></div>
      </div>
      <div className="op-bars" role="group" aria-label="Filter upcoming openings by day">
        {days.map(({ date, count, picks }) => <button key={date} aria-pressed={day === date} onClick={() => setDay(day === date ? '' : date)}
          aria-label={`${shortDate(date)}, ${picks} proposed of ${count} openings`}>
          <b>{count}</b><span><i style={{ height: (count - picks) / peak * 100 + '%' }} /><i style={{ height: picks / peak * 100 + '%' }} /></span>
          <small>{dayLabel(date)} <em>{dayNum(date)}</em></small>
        </button>)}
      </div>
    </section>
    {saved > 0 && <div className="op-success" role="status"><CircleCheck size={20} />{plural(saved, 'shift')} assigned <Link to={schedule}>View schedule <ArrowRight size={16} /></Link></div>}
    {issue && <p role="alert" className="font-semibold text-danger">{issue} <button onClick={rebuild} className="underline">Rebuild plan</button></p>}
    {unassigned > open.length && <p className="text-sm text-muted-foreground">Excluded from matching · {plural(unassigned - open.length, 'unfilled shift')} already started or awaiting pickup approval.</p>}
    <div className="op-grid">
      <aside className="op-panel op-summary">
        <h2><WandSparkles size={20} />Your plan</h2>
        <label>Prioritise
          <select disabled={busy} value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            <option value="fit">Role & location fit</option><option value="hours">Fewest booked hours</option>
          </select>
        </label>
        <dl>
          <div><dt>Proposed shifts</dt><dd>{matched} of {open.length}</dd></div>
          <div><dt>People assigned</dt><dd>{issue ? '—' : new Set(plan.map((p) => p.employeeId)).size}</dd></div>
          <div><dt>Added paid hours</dt><dd>{issue ? '—' : formatHours(hours(plan))}</dd></div>
          <div><dt>Est. added labour</dt><dd>{issue ? '—' : currency(cost(plan), { cents: true })}</dd></div>
        </dl>
        <Button className="w-full" onClick={() => { setReview(true); setError('') }} disabled={busy || !matched}>Review plan <ArrowRight size={17} /></Button>
        <div className="op-reset"><button onClick={rebuild} disabled={busy || !open.length}><RefreshCw size={15} />Rebuild</button>
          <button onClick={() => reset([])} disabled={busy || !plan.length}>Clear all</button></div>
        <details><summary><Info size={16} />How matching works</summary>
          <p>Only future open shifts are proposed. The planner looks in the same department, checks every required skill and starts with shifts that have the fewest options.</p>
          <p>Availability, leave, conflicts and weekly limits apply across locations. Drafts and pickup requests reserve hours. Weekly coverage includes pending requests and earlier openings as unfilled. The bars show upcoming openings only.</p>
          <p>Changing the week, location or priority rebuilds the preview. You decide what to publish.</p>
        </details>
      </aside>
      <section className="op-panel op-list">
        <div className="op-head">
          <h2>{day ? shortDate(day) : 'Upcoming openings'} <small>{shown.length}</small></h2>
          <div className="op-tabs">
            {day && <button onClick={() => setDay('')}>All days</button>}
            <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
            <button aria-pressed={filter === 'proposed'} onClick={() => setFilter('proposed')}>Proposed · {matched}</button>
            <button aria-pressed={filter === 'open'} onClick={() => setFilter('open')}>Open · {remaining}</button>
          </div>
        </div>
        {shown.map((shift, i) => {
          const pick = selected.get(shift.id)
          const { people, blocked } = index.options(shift, priority, plan)
          const match = people.find((option) => option.employee.id === pick?.employeeId)
          const mainBlock = Array.from(blocked).sort((a,b) => b[1] - a[1])[0]
          const role = positionName(shift.positionId)
          return <div key={shift.id}>
            {shown[i - 1]?.date !== shift.date && <h3>{shortDate(shift.date)}</h3>}
            <article className="op-pick">
              <div>
                <Link to={'/schedule?' + new URLSearchParams({ date: shift.date, view: 'day', shift: shift.id })}>{role}</Link>
                <p>{shiftRange(shift)} · {formatHours(shiftHours(shift))} paid</p>
                <p><MapPin size={14} />{locationName(shift.locationId)}</p>
              </div>
              <div>
                <label className="op-select">
                  {match ? <Avatar name={match.employee.name} size="sm" /> : <UserRoundPlus size={18} />}
                  <select aria-label={`Assign ${role} · ${shortDate(shift.date)} · ${shiftRange(shift)} · ${locationName(shift.locationId)}`}
                    value={match?.employee.id ?? ''} disabled={busy || !people.length || !!issue} onChange={(e) => change(shift, e.target.value)}>
                    <option value="">{people.length ? 'Leave open' : 'No eligible staff'}</option>
                    {people.map((p) => <option value={p.employee.id} key={p.employee.id}>{p.employee.name}{p.employee.id !== match?.employee.id && ' · ' + formatHours(p.after)}</option>)}
                  </select><ChevronDown size={16} />
                </label>
                {match ? <p className="op-fit"><Check size={15} />{match.sameRole ? 'Same role' : 'Same team'}{match.local && ' · Preferred site'} · {formatHours(match.after)} / {match.employee.availability.max}h</p>
                  : <p>{people.length ? people.length + (people.length === 1 ? ' eligible person' : ' eligible people') : mainBlock ? mainBlock[0] + ' · ' + plural(mainBlock[1], 'team member') : 'No staff in this department'}</p>}
              </div>
              <details>
                <summary>{people.length ? 'Match details' : 'Why no match?'}</summary>
                <p>Required skills · {shift.requiredSkills.join(', ') || 'None listed'}</p>
                {match && <p>{match.employee.name} · {positionName(match.employee.positionId)} · {formatHours(match.before)} booked + {formatHours(shiftHours(shift))} here</p>}
                {!!blocked.size && <p>{Array.from(blocked).map(([label,n]) => label + ' ' + n).join(' · ')}</p>}
                {!people.length && !blocked.size && <p>No team members in this department.</p>}
              </details>
            </article>
          </div>
        })}
        {!shown.length && <div className="op-empty"><CircleCheck size={32} />
          <strong>{filter === 'proposed' ? 'No assignments proposed in this view' : 'No upcoming openings in this view'}</strong>
          {filter !== 'all' || day ? <button onClick={() => { setDay(''); setFilter('all') }}>Show all openings</button> : <Link to={schedule}>View schedule</Link>}
        </div>}
      </section>
    </div>
    {review && <Modal open title="Review assignments" description={range} onClose={() => { if (!busy) setReview(false) }} className="sm:max-w-xl">
      <div className="space-y-2 p-5">
        <strong>{plural(plan.length, 'shift')} · {formatHours(hours(plan))} paid · {currency(cost(plan), { cents: true })} estimated</strong>
        <p className="text-sm">All listed shifts will be published immediately and removed from the marketplace. This includes assignments hidden by filters.</p>
      </div>
      {plan.map(({ shift, employeeId }) => <div key={shift.id} className="border-t px-5 py-3 text-sm">
        <strong>{getEmployee(employeeId)?.name} · {positionName(shift.positionId)}</strong>
        <p className="text-muted-foreground">{shortDate(shift.date)} · {shiftRange(shift)} · {locationName(shift.locationId)}</p>
      </div>)}
      <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t bg-card p-4">
        {(error || issue) && <p role="alert" className="w-full text-sm text-danger">{error || issue}</p>}
        <Button variant="ghost" disabled={busy} onClick={() => setReview(false)}>Cancel</Button>
        <Button disabled={busy || !!issue || !!error} onClick={confirm}>{busy ? 'Applying…' : 'Assign ' + plural(plan.length, 'shift')}</Button>
      </div>
    </Modal>}
  </>
}
