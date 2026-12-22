import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, ArrowRight, CalendarDays, Check, ChevronRight, Clock3, Inbox, MapPin, Search, Send, Users } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useNow } from '@/hooks/useNow'
import { EMPLOYEES } from '@/data/mock'
import type { Shift, SwapRequest } from '@/data/types'
import { getEmployee, locationShort, positionName, shiftHours, shiftPay } from '@/data/selectors'
import { byTime, exchangeIssue, exchangePlanner, liveOffer, upcoming, weekImpact, type ExchangeCommand, type ExchangeData } from '@/lib/exchange'
import { currency, formatHours, relativeTime } from '@/lib/utils'
import { dayLabel, dayNum, format, parseISO, shortDate } from '@/lib/dates'
import { Avatar, Button, Modal } from '@/components/ui'
import { shiftRange } from '@/components/shared/ShiftBits'
import { PageShell } from '@/components/layout/PageHeader'
import './swaps.css'

const person = (id?: string | null) => getEmployee(id)?.name ?? 'Team'
const date = (s: Shift) => dayLabel(s.date) + ', ' + shortDate(s.date)
const place = (s: Shift) => positionName(s.positionId) + ' · ' + locationShort(s.locationId)
const summary = (s: Shift) => date(s) + ' · ' + shiftRange(s)
const tabs = { offer: 'Find a match', incoming: 'Inbox', outgoing: 'Sent', history: 'History' }
type Tab = keyof typeof tabs

export default function Swaps() {
  const company = useStore((s) => s.activeCompanyId)
  return <Exchange key={company} />
}

function Exchange() {
  const now = useNow(30000)
  const shifts = useStore((s) => s.shifts)
  const swaps = useStore((s) => s.swaps)
  const leaves = useStore((s) => s.leaves)
  const me = useStore((s) => s.currentUserId)
  const saving = useStore((s) => s.exchangeSaving)
  const [params,setParams] = useSearchParams()
  const [actor,setActor] = useState(me)
  const [command,setCommand] = useState<ExchangeCommand | null>(null)
  const data = { shifts, swaps, leaves, now, employees: EMPLOYEES }
  const requested = params.get('tab') as Tab
  const tab = Object.keys(tabs).includes(requested) ? requested : 'offer'
  const go = (next: Tab) => setParams(next === 'offer' ? {} : { tab: next })
  const pending = swaps.filter((o) => liveOffer(o,shifts,now))
  const incoming = pending.filter((o) => o.fromEmployeeId !== actor && (o.toEmployeeId === actor || (o.kind === 'offer-all' && !exchangeIssue(data,{ action:'accept', actor, offer:o }))))
  const sent = pending.filter((o) => o.fromEmployeeId === actor)
  const history = swaps.filter((o) => (o.fromEmployeeId === actor || o.toEmployeeId === actor) && !pending.includes(o))
  const rows = tab === 'incoming' ? incoming : tab === 'outgoing' ? sent : history
  const counts = { offer: 0, incoming: incoming.length, outgoing: sent.length, history: 0 }
  const choose = (id: string) => { setActor(id); go('incoming') }
  return <PageShell className="exchange">
    <div className="ex-head">
      <h1>Shift swaps</h1>
      <label>Demo participant
        <select value={actor} onChange={(e) => choose(e.target.value)} disabled={saving}>
          {EMPLOYEES.map((e) => <option key={e.id} value={e.id}>{e.name}{e.id === me ? ' (you)' : ''}</option>)}
        </select>
      </label>
    </div>
    {actor !== me && <div className="ex-context">Acting as {person(actor)} on this page only. Changes update the demo roster.
      <button onClick={() => choose(me)}>Return to {getEmployee(me)?.firstName}</button></div>}
    <div className="ex-tabs">
      {(Object.keys(tabs) as Tab[]).map((key) => <button key={key} aria-pressed={tab === key} onClick={() => go(key)}>
        {tabs[key]}{!!counts[key] && <b>{counts[key]}</b>}
      </button>)}
    </div>
    {tab === 'offer' ? <Builder key={actor} actor={actor} data={data} sent={sent} requested={params.get('shift')}
      review={(offer) => setCommand({ action:'send',actor,offer })} viewSent={() => go('outgoing')} /> :
      <section className="ex-list">
        {!rows.length && <div className="ex-empty"><Inbox size={30}/><h2>{tab === 'incoming' ? 'No offers waiting' : tab === 'outgoing' ? 'No active offers' : 'No past offers'}</h2>
          <Button variant="outline" onClick={() => go('offer')}>Find a match</Button></div>}
        {rows.map((o) => {
          const outgoing = o.fromEmployeeId === actor
          const name = person(outgoing ? o.toEmployeeId : o.fromEmployeeId)
          const give = shifts.find((s) => s.id === o.shiftId)
          const take = shifts.find((s) => s.id === o.returnShiftId)
          const issue = tab === 'incoming' && exchangeIssue(data,{ action:'accept',actor,offer:o })
          return <article className="ex-card" key={o.id}>
            <div className="ex-person"><Avatar name={name} /><div><h2>{outgoing ? 'To ' : 'From '}{name}</h2>
              <p>{o.returnShiftId ? 'Shift swap' : o.kind === 'offer-all' ? 'Team cover' : 'Direct cover'} · {relativeTime(o.createdAt)}</p></div>
              <b>{o.status === 'pending' ? tab === 'history' ? 'Expired' : 'Pending' : o.status === 'approved' ? 'Accepted' : o.status}</b>
            </div>
            {give && <Pair give={give} take={take} reverse={!outgoing} />}
            {o.message && <blockquote>“{o.message}”</blockquote>}
            {issue && <p>{issue}</p>}
            {tab !== 'history' && <div className="ex-actions">
              {outgoing ? <>
                {o.toEmployeeId && <Button variant="outline" onClick={() => choose(o.toEmployeeId!)}>View as {getEmployee(o.toEmployeeId)?.firstName}</Button>}
                <Button variant="secondary" onClick={() => setCommand({ action:'withdraw',actor,offer:o })}>Withdraw</Button>
              </> : <>
                {o.toEmployeeId && <Button variant="outline" onClick={() => setCommand({ action:'decline',actor,offer:o })}>Decline</Button>}
                <Button disabled={!!issue} onClick={() => setCommand({ action:'accept',actor,offer:o })}>Review offer <ArrowRight size={17}/></Button>
              </>}
            </div>}
          </article>
        })}
      </section>}
    {command && <Review data={data} command={command} close={() => setCommand(null)} done={() => {
      setCommand(null)
      go(command.action === 'send' ? 'outgoing' : 'history')
    }}/>}
  </PageShell>
}

function Builder({ data, actor, requested, sent, review, viewSent }: {
  data: ExchangeData; actor: string; requested: string | null; sent: SwapRequest[]
  review: (offer: SwapRequest) => void; viewSent: () => void
}) {
  const [id,setId] = useState(requested)
  const [cover,setCover] = useState(false)
  const [selected,setSelected] = useState('')
  const [query,setQuery] = useState('')
  const [same,setSame] = useState(false)
  const mine = data.shifts.filter((s) => s.employeeId === actor && upcoming(s,data.now)).sort(byTime)
  const offered = (s: Shift) => sent.some((o) => o.shiftId === s.id)
  const give = mine.find((s) => s.id === id) ?? mine.find((s) => !offered(s)) ?? mine[0]
  const { employees, leaves, shifts, now } = data
  const planner = useMemo(() => exchangePlanner({ employees, leaves, shifts, now, swaps: [] }),[employees,leaves,shifts,now])
  const pairs = useMemo(() => give ? planner.matches(give) : [],[give,planner])
  const helpers = useMemo(() => give ? employees.filter((e) => planner.fit(give,e.id)) : [],[employees,give,planner])
  if (!give) return <div className="ex-empty"><CalendarDays size={30}/><h2>No upcoming shifts</h2><p>Once you have an assigned shift, you can offer it here.</p></div>
  const filter = query.toLowerCase().trim()
  const matches = pairs.filter(({ shift,employee }) => (!same || shiftHours(shift) === shiftHours(give)) &&
    [employee.name,date(shift),place(shift)].join(' ').toLowerCase().includes(filter))
  const people = helpers.filter((e) => e.name.toLowerCase().includes(filter))
  const match = cover ? undefined : matches.find((m) => m.shift.id === selected) ?? matches[0]
  const take = match?.shift
  const to = cover ? helpers.find((e) => e.id === selected) : match?.employee
  const missing = cover && !!selected && !to
  const reset = () => { setSelected(''); setQuery(''); setSame(false) }
  const locked = offered(give)
  const send = () => review({
    id:'', createdAt:'', status:'pending', shiftId:give.id, fromEmployeeId:actor, toEmployeeId:to?.id ?? null,
    returnShiftId:take?.id, offeredVersion:give.updatedAt, returnVersion:take?.updatedAt,
    kind:take ? 'swap' : to ? 'offer-selected' : 'offer-all',
  })
  return <>
    {requested && !mine.some((s) => s.id === requested) && <p role="status">That shift is no longer available. Showing your upcoming roster.</p>}
    <section className="ex-board" aria-label="Exchange preview">
      <svg className="ex-waves" viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 23 },(_,i) => <path key={i} d={`M-80 ${90+i*9} Q170 ${230+i*6} 460 ${120+i*7} T780 ${70+i*7} T1100 ${-60+i*9}`} />)}
      </svg>
      <div className="ex-trip">
        <div><span>You give</span><strong>{date(give)}</strong><b>{shiftRange(give)}</b><p><MapPin size={16}/>{place(give)}</p></div>
        <i>{cover ? <ArrowRight/> : <ArrowLeftRight/>}</i>
        <div><span>{locked ? 'Offer status' : cover ? 'Cover by' : 'You get'}</span>
          {locked ? <strong>Awaiting reply</strong> : take ? <><strong>{date(take)}</strong><b>{shiftRange(take)}</b><p><MapPin size={16}/>{place(take)}</p></>
            : <><strong>{cover ? missing ? 'Choose again' : to?.name ?? 'Open to team' : 'No match'}</strong><p>{cover ? 'No shift in return' : 'Try another shift or ask for cover.'}</p></>}
        </div>
      </div>
      <div className="ex-foot">
        <div aria-live="polite">{locked ? 'Your shift stays on the roster until someone accepts.' :
          cover || take ? <Impact give={give} take={take}/> : 'Choose a shift to compare hours and pay.'}</div>
        <Button disabled={!locked && (missing || (!cover && !take))} onClick={locked ? viewSent : send}>{locked ? 'View sent' : cover ? 'Review offer' : 'Review swap'} <ArrowRight size={18}/></Button>
      </div>
    </section>
    <div className="ex-columns">
      <section className="ex-card">
        <h2>Your upcoming shifts <small>{mine.length}</small></h2>
        <div className="ex-options">{mine.map((s) => <button key={s.id} aria-pressed={give.id === s.id} onClick={() => { setId(s.id); reset() }}>
          <span className="ex-day">{format(parseISO(s.date),'MMM')}<b>{dayNum(s.date)}</b></span>
          <span><strong>{dayLabel(s.date)} · {shiftRange(s)}</strong><small>{place(s)}</small></span>
          {offered(s) ? <small>Sent</small> : s.id === give.id ? <Check/> : <ChevronRight/>}
        </button>)}</div>
      </section>
      <section className="ex-card">
        <div className="ex-modes">{['Swap shifts','Find cover'].map((label,i) => <button key={label} aria-pressed={cover === !!i} onClick={() => { setCover(!!i); reset() }}>
          {i ? <Users size={17}/> : <ArrowLeftRight size={17}/>}{label}</button>)}</div>
        {locked ? <p>Withdraw the current offer to change it, or select another shift.</p> : <>
          <div className="ex-filters">
            <label><Search size={17}/><input type="search" aria-label="Filter matches" placeholder={cover ? 'Search teammates' : 'Name, day or location'} value={query} onChange={(e) => setQuery(e.target.value)}/></label>
            {!cover && <label><input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)}/>Same hours</label>}
          </div>
          <p>{cover ? 'Ask one teammate or let the first eligible person accept.' : matches.length + ' eligible ' + (matches.length === 1 ? 'match' : 'matches') + ' · Closest paid hours first'}</p>
          <div className="ex-options">
            {cover ? <>
              <button aria-pressed={!selected} onClick={() => setSelected('')}><Users/><strong>Offer to the team</strong>{!selected && <Check/>}</button>
              {people.map((e) => <button key={e.id} aria-pressed={to?.id === e.id} onClick={() => setSelected(e.id)}>
                <Avatar name={e.name}/><strong>{e.name}</strong>{to?.id === e.id && <Check/>}</button>)}
            </> : matches.map(({ employee,shift }) => <button key={shift.id} aria-pressed={take?.id === shift.id} onClick={() => setSelected(shift.id)}>
              <Avatar name={employee.name}/><span><strong>{summary(shift)}</strong><small>{employee.name} · {locationShort(shift.locationId)}</small></span>
              {take?.id === shift.id ? <Check/> : <small>{formatHours(shiftHours(shift))}</small>}
            </button>)}
          </div>
          {!cover && !matches.length && <p>{filter || same ? 'Clear the filters to see more options.' : 'No mutual fit for this shift. Try Find cover.'}</p>}
          <Button className="ex-mobile" disabled={missing || (!cover && !take)} onClick={send}>
            {cover ? 'Review cover' : 'Review selected swap'} <ArrowRight size={17}/>
          </Button>
          <details><summary>How matching works</summary><p>Both schedules must fit after the trade. Cadence checks roles, skills, working hours, leave, overlapping bookings and weekly limits across locations.</p></details>
        </>}
      </section>
    </div>
  </>
}

function Impact({ give,take }: { give?: Shift; take?: Shift }) {
  const hours = (take ? shiftHours(take) : 0) - (give ? shiftHours(give) : 0)
  const pay = (take ? shiftPay(take) : 0) - (give ? shiftPay(give) : 0)
  return <span className="ex-impact"><Clock3 size={17}/>{hours ? (hours > 0 ? '+' : '−') + formatHours(Math.abs(hours)) : 'Same hours'}
    <span>·</span>{pay ? (pay > 0 ? '+' : '−') + currency(Math.abs(pay),{ cents:true }) + ' est. pay' : 'Same estimated pay'}</span>
}

function Pair({ give,take,reverse }: { give: Shift; take?: Shift; reverse: boolean }) {
  return <div className="ex-pair">{[give,take].map((s,i) => s && <div key={s.id}>
    <small>{!!i === reverse ? 'You give' : 'You get'}</small><strong>{summary(s)}</strong><p>{place(s)} · {formatHours(shiftHours(s))} paid</p>
  </div>)}</div>
}

function Review({ data, command, close, done }: { data: ExchangeData; command: ExchangeCommand; close: () => void; done: () => void }) {
  const [message,setMessage] = useState('')
  const [error,setError] = useState('')
  const saving = useStore((s) => s.exchangeSaving)
  const save = useStore((s) => s.submitExchange)
  const { offer, action, actor } = command
  const give = data.shifts.find((s) => s.id === offer.shiftId)
  const take = data.shifts.find((s) => s.id === offer.returnShiftId)
  const send = action === 'send'
  const accept = action === 'accept'
  const weeks = weekImpact(data.shifts,actor,send ? give : take,send ? take : give)
  const issue = exchangeIssue(data,command)
  const title = { send:'Send offer', accept:'Accept and update roster', decline:'Decline offer', withdraw:'Withdraw offer' }[action]
  const submit = async () => {
    const problem = await save(send ? { ...command,offer:{ ...offer,message:message.trim() || undefined } } : command)
    if (problem) setError(problem)
    else done()
  }
  return <Modal open title={title} description={person(actor) + ' · ' + (offer.returnShiftId ? 'Two-way swap' : 'Shift cover')}
    onClose={() => { if (!saving) close() }} className="sm:max-w-xl">
    <div className="ex-review">
      {give && <Pair give={give} take={take} reverse={actor !== offer.fromEmployeeId}/>}
      {(send || accept) && <Impact give={send ? give : take} take={send ? take : give}/>}
      {(send || accept) && !issue && <div className="ex-week"><strong>Your scheduled hours</strong>
        {weeks.map((week) => <div key={week.monday}><span>Week of {shortDate(week.monday)}</span>
          <b>{formatHours(week.before)} → {formatHours(week.after)}</b></div>)}
      </div>}
      {send && <label>Note for {person(offer.toEmployeeId)} (optional)
        <textarea rows={3} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)}/></label>}
      <p>{send ? 'Your roster stays the same until someone accepts.' : accept ? 'This updates the roster immediately and closes competing offers for these shifts.' : 'The roster will stay unchanged.'}</p>
      {(issue || error) && <p role="alert">{issue || error}</p>}
      <div className="ex-actions"><Button variant="ghost" disabled={saving} onClick={close}>Cancel</Button>
        <Button disabled={saving || !!issue} onClick={submit}>{send && <Send size={16}/>}{saving ? 'Saving…' : title}</Button></div>
    </div>
  </Modal>
}
