import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, startOfMonth } from 'date-fns'
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Plus, Users, WandSparkles } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useNow } from '@/hooks/useNow'
import { EMPLOYEES } from '@/data/mock'
import type { LeaveRequest, LeaveType, Shift } from '@/data/types'
import { getEmployee, isScheduled, locationName, positionName, shiftHours } from '@/data/selectors'
import { activeLeave, affectedShifts, calendarDays, coverOptions, decisionIssue, includesDay, leaveIssue, suggestCover, type Release } from '@/lib/leave'
import { format, fullDate, iso, parseISO, shortDate, startOfWeek } from '@/lib/dates'
import { formatHours, plural } from '@/lib/utils'
import { Avatar, Button, Modal, Segmented } from '@/components/ui'
import { PageShell } from '@/components/layout/PageHeader'
import { shiftRange } from '@/components/shared/ShiftBits'
import './leave.css'

const types = { annual: 'Annual', sick: 'Sick', personal: 'Personal', study: 'Study', other: 'Other' }
const dates = (l: LeaveRequest) => shortDate(l.start) + (l.end === l.start ? '' : ' – ' + shortDate(l.end))
const byDate = (a: LeaveRequest, b: LeaveRequest) => a.start.localeCompare(b.start)
const name = (l: LeaveRequest) => getEmployee(l.employeeId)?.name ?? 'Team member'
type Tab = 'mine' | 'team'

export default function Leave() {
  const now = useNow()
  const me = useStore((s) => s.currentUserId)
  const role = useStore((s) => s.role)
  const manager = role !== 'employee' && getEmployee(me)?.role !== 'employee'
  const [params, setParams] = useSearchParams()
  const team = manager && (params.get('tab') === 'team' || !params.has('tab'))
  const [request, setRequest] = useState(params.get('tab') === 'new')
  const [month, setMonth] = useState(startOfMonth(now))
  const [day, setDay] = useState('')
  const [history, setHistory] = useState(false)
  const leaves = useStore((s) => s.leaves)
  const [review, setReview] = useState<LeaveRequest | null>(() => leaves.find((l) => l.id === params.get('request')) ?? null)
  const closeReview = () => {
    setReview(null)
    if (params.has('request')) setParams({ tab: team ? 'team' : 'mine' }, { replace: true })
  }
  const shifts = useStore((s) => s.shifts)
  const today = iso(now)
  const relevant = leaves.filter((l) => team || l.employeeId === me)
  const pending = relevant.filter((l) => l.status === 'pending' && (!team || l.employeeId !== me)).sort(byDate)
  const approved = relevant.filter((l) => l.status === 'approved')
  const future = approved.filter((l) => l.end >= today).sort(byDate)
  const affected = new Set(pending.flatMap((l) => affectedShifts(l, shifts, now).filter(isScheduled).map((s) => s.id)))
  const visible = day ? relevant.filter((l) => includesDay(l, day) && activeLeave(l)).sort(byDate)
    : history ? relevant.filter((l) => l.status !== 'pending').sort((a,b) => byDate(b,a)) : pending
  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) })
  const changeTab = (value: Tab) => {
    setParams({ tab: value })
    setDay('')
    setHistory(false)
    setMonth(startOfMonth(now))
    setReview(null)
  }
  const move = (date: Date) => { setMonth(startOfMonth(date)); setDay('') }
  const closeForm = () => { setRequest(false); if (params.get('tab') === 'new') changeTab('mine') }
  return <PageShell className="leave">
    <header className="lv-head">
      <h1>Time off</h1>
      {manager && <Segmented<Tab> layoutId="leave-mode" value={team ? 'team' : 'mine'} onChange={changeTab}
        options={[{ value: 'team', label: 'Team' }, { value: 'mine', label: 'My leave' }]} />}
      <Button onClick={() => setRequest(true)}><Plus size={18} />Request leave</Button>
    </header>
    <section className="lv-hero">
      <div><span>{team ? 'Awaiting review' : 'Pending requests'}</span><b>{pending.length}</b></div>
      <div><span>Shifts affected</span><b>{affected.size}</b></div>
      <div><span>{team ? 'Away today' : 'Approved days ahead'}</span>
        <b>{team ? new Set(approved.filter((l) => includesDay(l, today)).map((l) => l.employeeId)).size
          : future.reduce((n,l) => n + calendarDays(l.start < today ? today : l.start, l.end),0)}</b>
      </div>
    </section>
    <div className="lv-grid">
      <section className="lv-card lv-cal">
        <div className="lv-head">
          <h2 aria-live="polite">{format(month,'MMMM yyyy')}</h2>
          <div className="lv-nav">
            <button aria-label="Previous month" onClick={() => move(addMonths(month,-1))}><ChevronLeft size={17} /></button>
            <button onClick={() => move(now)}>Today</button>
            <button aria-label="Next month" onClick={() => move(addMonths(month,1))}><ChevronRight size={17} /></button>
          </div>
        </div>
        <div className="lv-month">
          {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((d) => <span key={d}>{d}</span>)}
          {days.map((d) => {
            const key = iso(d)
            const away = relevant.filter((l) => activeLeave(l) && includesDay(l,key))
            const waiting = away.filter((l) => l.status === 'pending').length
            const ok = away.length - waiting
            const working = !team && shifts.some((s) => s.employeeId === me && s.date === key && isScheduled(s))
            return <button key={key} data-other={d.getMonth() !== month.getMonth()} aria-current={key === today ? 'date' : undefined}
              aria-label={`${fullDate(key)}, ${waiting} pending, ${ok} approved${working ? ', scheduled' : ''}`}
              data-kind={ok ? 'approved' : waiting ? 'pending' : ''} aria-pressed={day === key}
              onClick={() => { setDay(day === key ? '' : key); setHistory(false) }}>
              <b>{d.getDate()}</b><span>{ok > 0 && <i />}{waiting > 0 && <i className="wait" />}{working && <i className="work" />}</span>
            </button>
          })}
        </div>
        <div className="lv-key"><span><i />Approved</span><span><i className="wait" />Pending</span>{!team && <span><i className="work" />Scheduled</span>}</div>
      </section>
      <section className="lv-card lv-queue">
        <div className="lv-head">
          <h2>{day ? shortDate(day) : history ? 'Decisions' : team ? 'Review queue' : 'My requests'}</h2>
          {day ? <button className="lv-text" onClick={() => setDay('')}>Clear date</button>
            : <Segmented layoutId="leave-filter" size="sm" value={history ? 'past' : 'pending'} onChange={(v) => setHistory(v === 'past')}
              options={[{ value:'pending', label:'Pending' }, { value:'past', label:'History' }]} />}
        </div>
        {visible.map((l) => {
          const count = affectedShifts(l, shifts, now).filter(isScheduled).length
          return <button key={l.id} className="lv-row" onClick={() => setReview(l)}>
            {team ? <Avatar name={name(l)} /> : <CalendarDays size={23} />}
            <span><strong>{team ? name(l) : types[l.type] + ' leave'}</strong>
              <small>{team && types[l.type] + ' · '}{dates(l)} · {plural(calendarDays(l.start,l.end),'day')}</small>
              {l.status === 'pending' && <small className="lv-impact"><Clock3 size={14} />{count ? plural(count,'shift') + ' to cover' : 'No scheduled shifts affected'}</small>}
            </span>
            <span className="lv-badge" data-state={l.status}>{l.status}</span><ChevronRight size={17} />
          </button>
        })}
        {!visible.length && <div className="lv-empty"><CalendarDays size={28} />
          <strong>{day ? 'No time off on this date' : history ? 'No previous decisions' : team ? 'All requests reviewed' : 'No pending requests'}</strong>
          {day && day >= today && <button className="lv-text" onClick={() => setRequest(true)}>Request this day</button>}
        </div>}
      </section>
    </div>
    <section className="lv-card lv-upcoming">
      <div className="lv-head"><h2>{team ? 'Upcoming absences' : 'Approved time off'}</h2><Users size={20} /></div>
      {future.length ? <div>{future.map((l) => <button key={l.id} onClick={() => { move(parseISO(l.start)); setDay(l.start); setReview(l) }}>
        <span>{format(parseISO(l.start),'MMM')}<b>{format(parseISO(l.start),'dd')}</b></span>
        <span><strong>{name(l)}</strong><small>{dates(l)} · {types[l.type]}</small></span><ArrowRight size={16} />
      </button>)}</div> : <p>No approved leave coming up.</p>}
    </section>
    {request && <RequestForm now={now} initial={day >= today ? day : today} close={closeForm} done={(date) => {
      setRequest(false); changeTab('mine'); move(parseISO(date))
    }} />}
    {review && (review.employeeId === me || manager) && <Review request={review} now={now} close={closeReview} />}
  </PageShell>
}

const details = (s: Shift) => shortDate(s.date) + ' · ' + shiftRange(s) + ' · ' + locationName(s.locationId)

function RequestForm({ now, initial, close, done }: { now: Date; initial: string; close: () => void; done: (date: string) => void }) {
  const { leaves, shifts, currentUserId, requestLeave, leaveSaving } = useLeaveData()
  const [type, setType] = useState<LeaveType>('annual')
  const [start, setStart] = useState(initial)
  const [end, setEnd] = useState(initial)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const input = { start, end, type, reason }
  const issue = leaveIssue(input, currentUserId, leaves, iso(now))
  const work = affectedShifts({ employeeId: currentUserId, start, end },shifts,now).filter(isScheduled)
  const days = calendarDays(start,end)
  const updateStart = (date: string) => {
    if (end === start || end < date) setEnd(date)
    setStart(date)
    setError('')
  }
  return <Modal open title="Request leave" description="Check your schedule before submitting." onClose={() => { if (!leaveSaving) close() }}>
    <form className="lv-dialog" onSubmit={async (event) => {
      event.preventDefault()
      if (issue || leaveSaving) return
      const message = await requestLeave(input)
      if (message) setError(message)
      else done(start)
    }}>
      <label>Leave type<select value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
        {Object.entries(types).map(([key,label]) => <option value={key} key={key}>{label}</option>)}
      </select></label>
      <div className="lv-dates">
        <label>First day<input required type="date" min={iso(now)} value={start} onChange={(e) => updateStart(e.target.value)} /></label>
        <label>Last day<input required type="date" min={start} value={end} onChange={(e) => { setEnd(e.target.value); setError('') }} /></label>
      </div>
      <div className="lv-preview" aria-live="polite">
        <strong>{plural(days,'calendar day')} · {plural(work.length,'shift')} affected</strong>
        {work.map((s) => <p key={s.id}>{details(s)}</p>)}
        {!work.length && <p>No upcoming scheduled shifts in this range.</p>}
      </div>
      <label>Note (optional)<textarea rows={3} maxLength={500} placeholder="Add a short note for the reviewer" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <p>Use fictional information only. This demo shares data across the workspace.</p>
      {(issue || error) && <p role="alert">{issue || error}</p>}
      <footer><Button type="button" variant="ghost" disabled={leaveSaving} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={!!issue || leaveSaving}>{leaveSaving ? 'Saving…' : 'Submit request'}</Button></footer>
    </form>
  </Modal>
}

function useLeaveData() {
  return {
    shifts: useStore((s) => s.shifts), leaves: useStore((s) => s.leaves), currentUserId: useStore((s) => s.currentUserId),
    leaveSaving: useStore((s) => s.leaveSaving), requestLeave: useStore((s) => s.requestLeave),
  }
}

function Review({ request, now, close }: { request: LeaveRequest; now: Date; close: () => void }) {
  const { leaves, shifts, currentUserId, leaveSaving } = useLeaveData()
  const submit = useStore((s) => s.submitLeave)
  const swaps = useStore((s) => s.swaps)
  const [releases, setReleases] = useState<Release[]>(() => affectedShifts(request, shifts, now).map((shift) => ({ shift, cover: null })))
  const [error, setError] = useState('')
  const [action, setAction] = useState<'approve'|'decline'|'withdraw' | null>(null)
  const own = currentUserId === request.employeeId
  const pending = request.status === 'pending'
  const options = coverOptions(request, EMPLOYEES, shifts, leaves)
  const issue = pending && !own ? decisionIssue({ action:'approve', request, releases },currentUserId,true,EMPLOYEES,shifts,leaves,now) : null
  const changes = releases.filter((r) => isScheduled(r.shift))
  const covered = changes.filter((r) => r.cover)
  const conflicts = swaps.filter((s) => s.status === 'pending' && releases.some((r) => r.shift.id === s.shiftId))
  const save = async () => {
    if (!action || leaveSaving) return
    const problem = await submit({ action, request, releases: action === 'approve' ? releases : [] })
    if (problem) setError(problem)
    else close()
  }
  const choose = (id: string, cover: string) => setReleases(releases.map((r) => r.shift.id === id ? { ...r, cover: cover || null } : r))
  return <Modal open title={name(request) + ' · ' + types[request.type] + ' leave'} description={dates(request) + ' · ' + plural(calendarDays(request.start,request.end),'day')}
    onClose={() => { if (!leaveSaving) close() }} className="sm:max-w-xl">
    <div className="lv-dialog">
      {request.reason && <blockquote>{request.reason}</blockquote>}
      {!pending ? <strong className="capitalize">{request.status}</strong> : <>
        <div className="lv-preview">
          <strong>{plural(changes.length, 'scheduled shift')} · {formatHours(changes.reduce((n,r) => n + shiftHours(r.shift),0))} paid</strong>
          <p>Only future shifts change. A shift crossing midnight is handled in full.</p>
        </div>
        {!own && !!changes.length && !action && <Button variant="outline" disabled={!!issue} onClick={() => setReleases(suggestCover(releases,options))}>
          <WandSparkles size={17} />Suggest cover</Button>}
        {action !== 'decline' && releases.map(({ shift, cover }) => {
          const people = options(shift,releases)
          return <div className="lv-cover" key={shift.id}>
            <strong>{positionName(shift.positionId)}</strong><p>{details(shift)}</p>
            {shift.status === 'draft' ? <p>Draft stays unpublished and becomes unassigned.</p>
              : shift.status === 'pending' ? <p>Pending pickup returns to the marketplace.</p>
                : own ? null : action ? <strong>{cover ? 'Assign to ' + getEmployee(cover)?.name : 'Reopen on marketplace'}</strong>
                  : <select aria-label={'Cover for ' + details(shift)} value={cover ?? ''} onChange={(e) => choose(shift.id,e.target.value)}>
                    <option value="">Reopen on marketplace</option>
                    {people.map((p) => <option key={p.employee.id} value={p.employee.id}>{p.employee.name} · {formatHours(p.after)} this week</option>)}
                  </select>}
            {!own && !action && isScheduled(shift) && !people.length && <p>No eligible cover for this shift.</p>}
          </div>
        })}
        {!own && action !== 'decline' && <>
          {conflicts.length > 0 && <p>Approval also closes {plural(conflicts.length,'pending swap offer')}.</p>}
          <strong aria-live="polite">{covered.length} covered · {changes.length - covered.length} to reopen</strong>
        </>}
        {action && <p>{action === 'approve' ? 'Confirm this decision and publish the listed changes together.' : 'The roster will stay unchanged.'}</p>}
        {(error || issue) && <p role="alert">{error || issue}</p>}
      </>}
      <footer>
        {!pending ? <Button onClick={close}>Close</Button> : action ? <>
          <Button variant="ghost" disabled={leaveSaving} onClick={() => { setAction(null); setError('') }}>Back</Button>
          <Button disabled={leaveSaving || (!!issue && action === 'approve')} onClick={save}><Check size={17} />
            {leaveSaving ? 'Saving…' : action === 'approve' ? 'Confirm approval' : action === 'decline' ? 'Confirm decline' : 'Confirm withdrawal'}</Button>
        </> : own ? <Button variant="outline" onClick={() => setAction('withdraw')}>Withdraw request</Button> : <>
          <Button variant="outline" onClick={() => setAction('decline')}>Decline</Button>
          <Button disabled={!!issue} onClick={() => setAction('approve')}>Review approval <ArrowRight size={16} /></Button>
        </>}
      </footer>
    </div>
  </Modal>
}
