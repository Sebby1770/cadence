import { isMatch } from 'date-fns'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, ChevronLeft, ChevronRight, Search, Users } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useNow } from '@/hooks/useNow'
import { DEPARTMENTS, LOCATIONS } from '@/data/mock'
import { departmentKey, getEmployee, locationName, positionName, scheduledOn, timeBlock } from '@/data/selectors'
import { attendance, daySpan, dayState } from '@/lib/attendance'
import { minutesToLabel } from '@/lib/utils'
import { addDays, format, fullDate, iso, parseISO } from '@/lib/dates'
import { Avatar, DeptDot } from '@/components/ui'
import { shiftRange } from '@/components/shared/ShiftBits'
import { PageShell } from '@/components/layout/PageHeader'
import './operations.css'

type Mode = 'all' | 'scheduled' | 'working' | 'break' | 'missing'
const labels = { all: 'All shifts', scheduled: 'Scheduled now', working: 'Working', break: 'On break', missing: 'No active clock' }

export default function WhosWorking() {
  const now = useNow(15000)
  const shifts = useStore((s) => s.shifts)
  const entries = useStore((s) => s.timeEntries)
  const unavailable = useStore((s) => s.clockUnavailable)
  const manager = useStore((s) => s.role !== 'employee')
  const [params] = useSearchParams()
  const requestedDay = params.get('date') ?? ''
  const [focus, setFocus] = useState(/^\d{4}-\d{2}-\d{2}$/.test(requestedDay) && isMatch(requestedDay,'yyyy-MM-dd') ? requestedDay : '')
  const [location, setLocation] = useState(LOCATIONS.find((l) => l.id === params.get('location'))?.id ?? '')
  const [search, setSearch] = useState('')
  const [dept, setDept] = useState('')
  const [period, setPeriod] = useState('')
  const [mode, setMode] = useState<Mode>(() => (Object.keys(labels) as Mode[]).find((key) => key === params.get('view')) ?? 'all')
  const [minute, setMinute] = useState<number | null>(() => {
    const raw = params.get('minute')
    return raw && /^\d+$/.test(raw) && +raw < 1440 ? +raw : null
  })
  const date = focus || iso(now)
  const today = date === iso(now)
  const live = today && !unavailable
  const cursor = parseISO(date)
  const point = minute ?? (today ? now.getHours() * 60 + now.getMinutes() : 720)
  const matches = (id: string | null) => getEmployee(id)?.name.toLowerCase().includes(search.trim().toLowerCase())
  const roster = scheduledOn(shifts, date).filter((s) => (!location || s.locationId === location) && matches(s.employeeId)
    && (!dept || s.departmentId === dept) && (!period || timeBlock(s) === period))
    .map((s) => ({ s, ...daySpan(s, date) })).sort((a, b) => a.start - b.start || a.end - b.end)
  const status = attendance(shifts, entries, now, location)
  const actual = mode === 'working' ? status.working : mode === 'break' ? status.paused : status.active
  const rows = roster.filter(({ s, start, end }) => {
    if (minute !== null) return start <= minute && minute < end
    if (!live || mode === 'all') return true
    if (mode === 'missing') return status.missing.includes(s)
    if (mode === 'scheduled') return status.scheduled.includes(s)
    return status.scheduled.includes(s) && actual.some((e) => e.employeeId === s.employeeId && e.locationId === s.locationId)
  })
  const extra = live && minute === null && !period && !['missing','scheduled'].includes(mode)
    ? status.extra.filter((e) => actual.includes(e) && matches(e.employeeId) && (!dept || getEmployee(e.employeeId)?.departmentId === dept)) : []
  const histogram = Array.from({ length: 96 }, (_, n) => roster.filter(({ start, end }) => start <= n * 15 && n * 15 < end).length)
  const peak = Math.max(1, ...histogram)
  const count = roster.filter(({ start, end }) => start <= point && point < end).length
  function change(view: Mode, day = focus) {
    setMinute(null)
    setMode(view)
    setFocus(day)
    setSearch('')
    setDept('')
    setPeriod('')
  }
  const stats = [
    ['scheduled',status.scheduled.length], ['working',status.working.length],
    ['break',status.paused.length], ['missing',status.missing.length],
  ] as const
  return <PageShell className="ops">
    <header className="op-head">
      <h1>Who’s working</h1>
      <div className="op-tools">
        <select aria-label="Filter by location" value={location} onChange={(e) => setLocation(e.target.value)}>
          <option value="">All locations</option>
          {LOCATIONS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <div className="op-nav">
          <button aria-label="Previous day" onClick={() => change('all', iso(addDays(cursor,-1)))}><ChevronLeft /></button>
          <button onClick={() => change('all','')}>Today</button>
          <button aria-label="Next day" onClick={() => change('all', iso(addDays(cursor,1)))}><ChevronRight /></button>
        </div>
      </div>
    </header>
    <section className="op-hero roll-hero">
      <div className="op-head">
        <div><p>{fullDate(date)}</p><h2>{count} scheduled at {minutesToLabel(point)}</h2></div>
        {minute !== null && <button className="roll-reset" onClick={() => setMinute(null)}>Show full day</button>}
      </div>
      <div className="roll-graph">
        {histogram.map((v,i) => <i key={i} style={{ height: v / peak * 100 + '%' }} data-active={i === Math.floor(point / 15)} />)}
        <b style={{ left: point / 14.4 + '%' }} />
        <input type="range" min="0" max="1439" value={point} aria-label="Inspect schedule by time" aria-valuetext={minutesToLabel(point)}
          onChange={(e) => { setMode('all'); setMinute(Number(e.target.value)) }} />
      </div>
      <div className="roll-scale">{['12am','4am','8am','12pm','4pm','8pm','12am'].map((t,i) => <span key={i}>{t}</span>)}</div>
      <p>Drag the marker to see who’s scheduled at any time.</p>
    </section>
    {live && <div className="roll-stats" role="group" aria-label="Live attendance">
      {stats.map(([key, value]) => <button key={key} aria-pressed={mode === key && minute === null} onClick={() => change(mode === key ? 'all' : key)}>
        <span>{labels[key]}</span><strong>{value}</strong>
      </button>)}
    </div>}
    <section className="op-panel roll-roster">
      <div className="op-head">
        <h2>{minute !== null ? 'At ' + minutesToLabel(minute) : live ? labels[mode] : 'All shifts'} · {rows.length + extra.length}</h2>
        <div className="op-tools">
          <label className="op-search"><Search size={16} /><input aria-label="Search staff" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search staff" /></label>
          <select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">All teams</option>{DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select aria-label="Shift start" value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="">All starts</option>{['Morning','Afternoon','Evening','Night'].map((name) => <option key={name} value={name.toLowerCase()}>{name}</option>)}
          </select>
        </div>
      </div>
      {live && <div className="roll-note">
        <span>Clock status as of {format(now,'h:mm a')} · Matches require the same location.</span>
        {manager && <Link to="/clock?view=team">Timesheet <ArrowUpRight size={16} /></Link>}
      </div>}
      {extra.map((entry) => {
        const name = getEmployee(entry.employeeId)?.name ?? 'Team member'
        return <div className="roll-row" key={entry.id}>
          <Avatar name={name} /><div><strong>{name}</strong><p>{locationName(entry.locationId)}</p></div>
          <div><strong>Clocked in at {format(entry.start,'h:mm a')}</strong><p>No current shift here</p></div>
          <span className="roll-status" data-state={status.paused.includes(entry) ? 'On break' : 'Working'}>{status.paused.includes(entry) ? 'On break' : 'Working'}</span>
        </div>
      })}
      {rows.map(({ s, left, width }) => {
        const employee = getEmployee(s.employeeId)!
        const state = dayState(s, now, date, live ? status.active : [])
        const label = !live ? (date < iso(now) ? 'Ended' : 'Scheduled') : state
        return <Link className="roll-row" key={s.id} to={'/schedule?' + new URLSearchParams({ date: s.date, shift: s.id, view: 'day' })}>
          <Avatar name={employee.name} />
          <div><strong>{employee.name}</strong><p><DeptDot dept={departmentKey(s.departmentId)} /> {positionName(s.positionId)} · {locationName(s.locationId)}</p></div>
          <div><strong>{s.date < date && 'Yesterday '}{shiftRange(s)}</strong>
            <div className="roll-track"><i style={{ left, width }} />{(minute !== null || today) && <b style={{ left: point / 14.4 + '%' }} />}</div>
          </div>
          <span className="roll-status" data-state={label}>{label}</span>
          <ChevronRight size={17} />
        </Link>
      })}
      {!extra.length && !rows.length && <div className="op-empty"><Users size={28} />No one matches this view.<button onClick={() => change('all')}>Show all shifts</button></div>}
    </section>
  </PageShell>
}
