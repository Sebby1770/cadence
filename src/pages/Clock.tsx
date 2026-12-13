import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, Coffee, Download, MapPin, Play, Square, Timer } from 'lucide-react'
import { EMPLOYEES, LOCATIONS } from '@/data/mock'
import { getEmployee, isScheduled, locationName, nextShift, positionName, shiftHours } from '@/data/selectors'
import { Button, Modal, Segmented } from '@/components/ui'
import { PageShell } from '@/components/layout/PageHeader'
import { useNow } from '@/hooks/useNow'
import { addDays, format, iso, parseISO, weekDates, weekRangeLabel } from '@/lib/dates'
import { formatHours, minutesToLabel } from '@/lib/utils'
import { activeEntry, duration, sheetCsv, totals, weekSheet, type TimeEntry } from '@/lib/timeClock'
import { useStore } from '@/store/useStore'
import './clock.css'

const stamp = (ms: number) => format(ms, 'h:mm:ss a')
const name = (id: string) => getEmployee(id)?.name ?? 'Former team member'

function Dial({ now }: { now: Date }) {
  const minute = now.getMinutes() + now.getSeconds() / 60
  return <svg className="punch-dial" viewBox="-110 -110 220 220" aria-hidden="true">
    <circle r="107" fill="#739dff" fillOpacity=".08" stroke="#c6d9ff" strokeOpacity=".25" />
    <circle r="98" fill="#0a1945" fillOpacity=".48" />
    {Array.from({ length: 60 }, (_, i) => <path key={i} d={i % 5 ? 'M0 -92v3' : 'M0 -92v9'}
      stroke="white" strokeOpacity={i % 5 ? .38 : .95} strokeWidth={i % 5 ? 1.4 : 2.8} strokeLinecap="round"
      transform={`rotate(${i * 6})`} />)}
    <g stroke="white" strokeLinecap="round">
      <path d="M0 0V-46" strokeWidth="7" transform={`rotate(${now.getHours() * 30 + minute / 2})`} />
      <path d="M0 0V-71" strokeWidth="5" transform={`rotate(${minute * 6})`} />
      <path d="M0 15V-76" stroke="#69f6cc" strokeWidth="2" transform={`rotate(${now.getSeconds() * 6})`} />
    </g>
    <circle r="5" fill="#69f6cc" />
  </svg>
}

function PunchCard({ now, suggestedLocation }: { now: Date; suggestedLocation?: string }) {
  const me = useStore((s) => s.currentUserId)
  const current = useStore((s) => activeEntry(s.timeEntries, me))
  const paused = useStore((s) => s.clock.onBreak)
  const busy = useStore((s) => s.clockSaving)
  const clockIn = useStore((s) => s.clockIn)
  const clockOut = useStore((s) => s.clockOut)
  const toggleBreak = useStore((s) => s.toggleBreak)
  const [confirm, setConfirm] = useState<TimeEntry | null>(null)
  const [place, setPlace] = useState('')
  const suggested = suggestedLocation ?? getEmployee(me)?.homeLocationId
  const location = current?.locationId ?? (place || LOCATIONS.find((l) => l.id === suggested)?.id || LOCATIONS[0]?.id || '')
  const total = current && totals(current, +now)
  const status = paused ? 'On break' : current ? 'Clocked in' : 'Off the clock'

  return <section className="punch-card" aria-label="Time clock controls">
    <Dial now={now} />
    <div className="punch-copy">
      <div className="punch-status" data-state={paused ? 'paused' : current ? 'running' : 'idle'} role="status"><i />{status}</div>
      <div className="punch-time">{total ? duration(total.worked) : format(now, 'h:mm')} {!total && <span>{format(now, 'a')}</span>}</div>
      <p>{current && total ? `Worked since ${format(current.start, 'h:mm a')} · ${duration(total.rest)} break` : format(now, 'EEEE, MMMM d, yyyy')}</p>
      {current ? <div className="punch-place"><MapPin size={17} />{locationName(location)}</div> :
        <label className="punch-location"><MapPin size={17} />
          <select aria-label="Clock-in location" disabled={busy} value={location} onChange={(e) => setPlace(e.target.value)}>
            {LOCATIONS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select><ChevronDown size={16} />
        </label>}
      <div className="punch-actions">
        {current ? <>
          <button disabled={busy} onClick={() => void toggleBreak()}>{paused ? <Play size={17} /> : <Coffee size={18} />}{paused ? 'End break' : 'Take break'}</button>
          <button disabled={busy} onClick={() => setConfirm(current)}><Square size={15} fill="currentColor" />Clock out</button>
        </> : <button disabled={busy || !location} onClick={() => void clockIn(location)}><Play size={16} fill="currentColor" />{busy ? 'Starting…' : 'Clock in'}</button>}
      </div>
    </div>
    {confirm && current && confirm.id === current.id && confirm.version === current.version && total &&
      <Modal open title="Finish this shift?" description={locationName(location)} onClose={() => { if (!busy) setConfirm(null) }}>
        <div className="space-y-4 p-5">
          <p>Started {format(current.start, 'EEE d MMM, h:mm a')}</p>
          <div className="flex flex-wrap gap-6 rounded-xl bg-muted p-4">
            <div>Worked<strong className="block text-xl tabular">{duration(total.worked)}</strong></div>
            <div>Breaks<strong className="block text-xl tabular">{duration(total.rest)}</strong></div>
          </div>
          <p className="text-sm text-muted-foreground">{paused && 'Clocking out also ends your current break. '}The entry will appear in your timesheet.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button>
            <Button disabled={busy} onClick={async () => { setConfirm(null); await clockOut() }}><Check size={17} />Confirm clock out</Button>
          </div>
        </div>
      </Modal>}
  </section>
}

function WeekCard({ now }: { now: Date }) {
  const me = useStore((s) => s.currentUserId)
  const entries = useStore((s) => s.timeEntries)
  const shifts = useStore((s) => s.shifts)
  const sheet = weekSheet(entries.filter((e) => e.employeeId === me), now, +now)
  const week = weekDates(now)
  const roster = shifts.filter((s) => s.employeeId === me && isScheduled(s) && week.includes(s.date))
  const data = sheet.days.map(({ day, worked }) => ({
    day, worked, scheduled: roster.filter((s) => s.date === iso(day)).reduce((sum, s) => sum + shiftHours(s) * 3600000, 0),
  }))
  const target = data.reduce((sum, d) => sum + d.scheduled, 0)
  const max = Math.max(1, ...data.flatMap((d) => [d.worked, d.scheduled]))
  return <section className="time-panel week-clock">
    <div className="time-heading"><h2>My week</h2><Link to="/schedule?scope=mine">Schedule <ArrowUpRight size={16} /></Link></div>
    <strong className="week-worked">{duration(sheet.worked)}</strong>
    <p className="text-sm text-muted-foreground">Worked · {formatHours(target / 3600000)} scheduled</p>
    <div className="time-bars">
      {data.map(({ day, worked, scheduled }) => {
        const label = `${format(day, 'EEEE')}: ${duration(worked)} worked, ${formatHours(scheduled / 3600000)} scheduled`
        return <div key={iso(day)} aria-label={label} title={label} role="img">
          <div><i style={{ height: scheduled ? 'max(3px, ' + scheduled / max * 100 + '%)' : 0 }} /><i style={{ height: worked ? 'max(3px, ' + worked / max * 100 + '%)' : 0 }} /></div>
          <span className={iso(day) === iso(now) ? 'font-bold text-primary' : ''}>{format(day, 'EEE')}</span>
        </div>
      })}
    </div>
    <div className="time-key"><span>Scheduled</span><span>Worked</span></div>
  </section>
}

function EntryRow({ entry, now, team }: { entry: TimeEntry; now: number; team: boolean }) {
  const total = totals(entry, now)
  const overnight = iso(new Date(entry.start)) !== iso(new Date(total.end))
  return <details className="time-row">
    <summary>
      <span><strong>{team ? name(entry.employeeId) : format(entry.start, 'EEE, MMM d')}</strong>
        <small>{team && format(entry.start, 'MMM d') + ' · '}{locationName(entry.locationId)}</small></span>
      <span>{format(entry.start, 'h:mm a')} – {entry.end === null ? <b className="text-success">In progress</b> : format(entry.end, overnight ? 'MMM d, h:mm a' : 'h:mm a')}</span>
      <span className="time-rest"><Coffee size={15} />{duration(total.rest)}</span>
      <strong className="time-total">{duration(total.worked)}</strong>
      <ChevronDown size={17} />
    </summary>
    <div className="time-trail">
      <p>Full shift · {format(entry.start, 'EEEE, MMM d')}</p>
      <div><Play size={14} />Clocked in <time>{stamp(entry.start)}</time></div>
      {entry.breaks.map((b, i) => <div key={i}><Coffee size={14} />Break {i + 1}<time>{stamp(b.start)} – {b.end === null ? 'Now' : stamp(b.end)}</time></div>)}
      {entry.end !== null && <div><Square size={14} />Clocked out <time>{stamp(entry.end)}</time></div>}
    </div>
  </details>
}

function Timesheet({ now }: { now: Date }) {
  const me = useStore((s) => s.currentUserId)
  const manager = useStore((s) => s.role !== 'employee') && getEmployee(me)?.role !== 'employee'
  const entries = useStore((s) => s.timeEntries)
  const [offset, setOffset] = useState(0)
  const [params, updateParams] = useSearchParams()
  const view = params.get('view') === 'team' ? 'team' : 'mine'
  const [staff, setStaff] = useState('')
  const team = manager && view === 'team'
  const date = addDays(now, offset * 7)
  const sheet = weekSheet(entries.filter((e) => team ? !staff || staff === e.employeeId : e.employeeId === me), date, +now)
  const complete = sheet.rows.filter(({ entry }) => entry.end !== null)
  const exportCsv = () => {
    const blob = new Blob([sheetCsv(complete, name, locationName)], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `cadence-${team ? 'team' : 'personal'}-${iso(sheet.days[0].day)}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return <section className="time-panel time-sheet">
    <div className="time-heading">
      <h2>Timesheet</h2>
      {manager && <Segmented layoutId="timesheet" value={view} onChange={(v) => updateParams(v === 'team' ? { view: 'team' } : {}, { replace: true })} options={[{ value: 'mine', label: 'My time' }, { value: 'team', label: 'Team' }]} />}
      {team && <select aria-label="Filter timesheet by employee" className="max-w-full rounded-lg border border-input bg-card p-2 text-sm" value={staff} onChange={(e) => setStaff(e.target.value)}>
        <option value="">All employees</option>{EMPLOYEES.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select>}
      <Button variant="outline" onClick={exportCsv} disabled={!complete.length}><Download size={16} />Export CSV</Button>
    </div>
    <div className="time-period">
      <div className="time-week-nav">
        <button aria-label="Previous week" onClick={() => setOffset(offset - 1)}><ChevronLeft size={17} /></button>
        <button onClick={() => setOffset(0)}>This week</button>
        <button disabled={!offset} aria-label="Next week" onClick={() => setOffset(offset + 1)}><ChevronRight size={17} /></button>
      </div>
      <strong aria-live="polite">{weekRangeLabel(date)}</strong>
      <span>{sheet.rows.length} {sheet.rows.length === 1 ? 'entry' : 'entries'} · <strong>{duration(sheet.worked)}</strong> worked</span>
    </div>
    {sheet.rows.length ? <>
      <div className="time-columns"><span>{team ? 'Employee' : 'Date'} & location</span><span>Clock in / out</span><span>Breaks</span><span>Worked</span></div>
      {sheet.rows.map(({ entry }) => <EntryRow key={entry.id} entry={entry} now={+now} team={team} />)}
      <p className="time-foot">Rows show full shifts. Weekly totals count only time inside this week. CSV includes completed entries only.</p>
    </> : <div className="time-empty">
      <span><CalendarDays size={24} /></span>
      <div><strong>No time recorded for this week</strong><p>{team || offset ? 'Check another week or change your selection.' : 'Clock in to start your first entry. Breaks are deducted automatically.'}</p></div>
    </div>}
  </section>
}

export default function Clock() {
  const now = useNow(1000)
  const backend = useStore((s) => s.backend)
  const unavailable = useStore((s) => s.clockUnavailable)
  const me = useStore((s) => s.currentUserId)
  const shifts = useStore((s) => s.shifts)
  const minute = Math.floor(+now / 60000)
  const next = useMemo(() => nextShift(shifts, me, new Date(minute * 60000)), [shifts, me, minute])
  if (unavailable) return <PageShell className="time-page">
    <h1 className="text-3xl font-bold">Time clock</h1>
    <section className="time-panel space-y-3" role="status">
      <h2 className="text-xl font-semibold">Database update required</h2>
      <p>Ask your workspace administrator to apply the time entries migration in Supabase. Reload this page once the update is complete.</p>
      <Link className="inline-block font-semibold text-primary" to="/schedule">View schedule</Link>
    </section>
  </PageShell>
  return <PageShell className="time-page">
    <header className="time-heading">
      <h1>Time clock</h1>
      <span className="time-storage"><Clock3 size={16} />{backend === 'mock' ? 'Demo · Saved in this tab' : 'Connected workspace'}</span>
    </header>
    <div className="time-grid">
      <PunchCard now={now} suggestedLocation={next && next.date <= iso(now) ? next.locationId : undefined} />
      <WeekCard now={now} />
    </div>
    {next && <Link to={`/schedule?date=${next.date}&view=day&shift=${encodeURIComponent(next.id)}`} className="time-next">
      <Timer size={20} /><strong>{positionName(next.positionId)}</strong>
      <span>{format(parseISO(next.date), 'EEE, MMM d')} · {minutesToLabel(next.start)} – {minutesToLabel(next.end)}{next.end >= 1440 && ' (+1 day)'}</span>
      <span>{locationName(next.locationId)}</span><ArrowUpRight size={18} />
    </Link>}
    <Timesheet now={now} />
  </PageShell>
}
