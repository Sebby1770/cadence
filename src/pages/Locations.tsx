import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { isMatch } from 'date-fns'
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Clock3, Layers3, MapPin, Maximize2, Minimize2, Pause, Play, Radio, Users } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useNow } from '@/hooks/useNow'
import { LOCATIONS } from '@/data/mock'
import { getEmployee, isScheduled, positionName } from '@/data/selectors'
import { clockSnapshot, siteDay } from '@/lib/capacity'
import { currency, minutesToLabel, plural } from '@/lib/utils'
import { addDays, format, iso, parseISO, shiftTime } from '@/lib/dates'
import { Avatar, Button } from '@/components/ui'
import { PageShell } from '@/components/layout/PageHeader'
import { CapacityDialog } from '@/components/schedule/CapacityDialog'
import { shiftRange } from '@/components/shared/ShiftBits'
import './locations.css'

type Site = ReturnType<typeof siteDay>
const landmarks: Record<string,number[]> = {
  'l-marina':[15,24], 'l-flagship':[47,42], 'l-bayview':[81,46], 'l-uptown':[23,69], 'l-airport':[78,79],
}
const hours = Array.from({length:24},(_,i) => i)
const hour = (i:number) => minutesToLabel(i*60).replace(':00 ','').toLowerCase()
const schedule = (location:string,date:string,scope='') => '/schedule?' + new URLSearchParams({location,date,view:'day',scope})
const gapLabel = (count:number) => plural(count,'unfilled shift')

export default function Locations() {
  const workspace = useStore((s) => s.activeCompanyId)
  if (!LOCATIONS.length) return <PageShell><h1>Locations</h1><p>This workspace has no locations yet.</p></PageShell>
  return <City key={workspace}/>
}

function City() {
  const shifts = useStore((s) => s.shifts)
  const me = useStore((s) => s.currentUserId)
  const manager = useStore((s) => s.role !== 'employee') && ['manager','admin'].includes(getEmployee(me)?.role ?? '')
  const now = useNow(15000)
  const [params,setParams] = useSearchParams()
  const navigate = useNavigate()
  const today = iso(now)
  const raw = params.get('date') ?? ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) && isMatch(raw,'yyyy-MM-dd') ? raw : today
  const [cursor,setCursor] = useState([0,0])
  const [playing,setPlaying] = useState(false)
  const [expanded,setExpanded] = useState(false)
  const [planning,setPlanning] = useState(false)
  const [manual,setManual] = useState<number|null>(() => {
    const value = params.get('minute')
    return value && /^\d+$/.test(value) && +value < 1440 ? +value : null
  })
  const live = date === today && manual === null
  const minute = manual ?? (live ? now.getHours()*60+now.getMinutes() : 720)
  const instant = live ? +now : shiftTime({date},minute)
  const sites = useMemo(() => LOCATIONS.map((l) => siteDay(l,date,shifts,manager)),[date,shifts,manager])
  const selected = sites.find(({loc}) => loc.id === params.get('focus')) ?? sites[0]
  const id = selected.loc.id
  function pick(site:string,day=date,point=manual) {
    setParams({focus:site,...(day !== today && {date:day}),...(point !== null && {minute:String(point)})},{replace:true})
  }
  function inspect(point: number | null,day=date,site=id) {
    setPlaying(false)
    setManual(point)
    pick(site,day,point)
  }
  function move(by:number) {
    inspect(minute,iso(addDays(parseISO(date),by)))
  }
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      if (minute >= 1439) setPlaying(false)
      else setManual(Math.min(1439,minute+30))
    },850)
    return () => window.clearInterval(timer)
  },[playing,minute])

  const snapshots = sites.map((site) => ({ site,...site.at(minute) }))
  const active = new Set(snapshots.flatMap(({assigned}) => assigned.map((s) => s.employeeId))).size
  const unfilled = snapshots.reduce((sum,item) => sum+item.gaps.length,0)
  const plan = () => { setPlaying(false); setPlanning(true) }
  return <PageShell className="city">
    <div className="city-head">
      <div><h1>Locations</h1><p>{plural(sites.length,'site')} · {active} scheduled · {unfilled} unfilled at {minutesToLabel(minute)}</p></div>
      <div className="city-actions">
        <div className="city-date">
          <button aria-label="Previous day" onClick={() => move(-1)}><ChevronLeft size={18}/></button>
          <label><CalendarDays size={17}/>{format(parseISO(date),'EEE, MMM d')}
            <input type="date" aria-label="View date" value={date} onChange={(e) => {
              if (e.target.value) inspect(minute,e.target.value)
            }}/>
          </label>
          <button aria-label="Next day" onClick={() => move(1)}><ChevronRight size={18}/></button>
        </div>
        {manager && <Button onClick={plan}><Layers3 size={17}/>Plan staffing</Button>}
      </div>
    </div>
    <div className="city-layout" data-wide={expanded}>
      <section className="city-card city-main" aria-label="City map and staffing time">
        <div className="city-map" data-light={minute < 360 || minute >= 1200 ? 'night' : minute < 480 || minute >= 1050 ? 'dusk' : 'day'}>
          <img src="/images/city.webp" alt="" draggable={false}/>
          <button className="city-expand" onClick={() => setExpanded(!expanded)} aria-label={expanded ? 'Collapse map' : 'Expand map'}>
            {expanded ? <Minimize2 size={18}/> : <Maximize2 size={18}/>}
          </button>
          {snapshots.map(({site:{loc},assigned,gaps}) => {
            const [x,y] = landmarks[loc.id] ?? [loc.map.x,loc.map.y]
            return <button className="city-pin" key={loc.id} data-gap={!!gaps.length}
              aria-label={loc.name + ', ' + assigned.length + ' scheduled, ' + gapLabel(gaps.length)}
              aria-pressed={loc.id === id} onClick={() => pick(loc.id)}
              style={{left:Math.min(84,Math.max(16,x))+'%',top:Math.min(86,Math.max(22,y))+'%'}}>
              <span>{loc.short}<b>{assigned.length}</b></span><i/>
            </button>
          })}
          <div className="city-key"><span><i/>Staff count</span><span><i/>Has openings</span></div>
        </div>
        <div className="city-time">
          <div className="city-actions">
            <button className="city-play" aria-label={playing ? 'Pause day' : 'Play day'} onClick={() => {
              if (playing) pick(id,date,minute)
              else setManual(minute >= 1439 ? 0 : minute)
              setPlaying(!playing)
            }}>{playing ? <Pause size={17} fill="currentColor"/> : <Play size={16} fill="currentColor"/>}</button>
            <strong>{minutesToLabel(minute)}</strong>
            <button className="city-now" aria-pressed={live} onClick={() => inspect(null,today)}><Radio size={16}/>{live ? 'Live' : 'Now'}</button>
          </div>
          <div className="city-track">
            <input aria-label="Explore time" aria-valuetext={minutesToLabel(minute)} type="range" min={0} max={1439}
              value={minute} onChange={(e) => inspect(+e.target.value)}/>
            <div>{[0,6,12,18,24].map((h) => <button key={h} onClick={() => inspect(Math.min(1439,h*60))}>{h === 24 ? '11:59pm' : hour(h)}</button>)}</div>
          </div>
        </div>
      </section>
      <Details key={id} site={selected} minute={minute} instant={instant} date={date} manager={manager} pick={pick} live={live} future={instant>+now} />
    </div>
    <section className="city-card city-grid">
      <div className="city-head"><div><h2>Staffing by hour</h2><p>Scheduled at the start of each hour. Select a cell to explore.</p></div>
        <div className="city-legend">{['None','1','2','3+','Unfilled'].map((s,i) => <span key={s}><i data-band={i}/>{s}</span>)}</div>
      </div>
      <div className="city-scroll">
        <div className="city-hours" role="group" aria-label="Hourly schedule. Use arrow keys to move and Enter to select.">
          <div className="city-axis"><span>Location</span>{hours.map((h) => <span key={h}>{h%3===0 ? hour(h) : ''}</span>)}</div>
          {sites.map(({loc,hourly},row) => <div key={loc.id} className="city-line">
            <button aria-pressed={loc.id === id} onClick={() => pick(loc.id)}>{loc.short}</button>
            {hourly.map(({assigned,gaps},h) => {
              const label = loc.short + ' at ' + hour(h) + ', ' + assigned.length + ' scheduled, ' + gapLabel(gaps.length)
              return <button key={h} data-band={Math.min(3,assigned.length)} data-gap={!!gaps.length}
                aria-pressed={loc.id===id && Math.floor(minute/60)===h} title={label} aria-label={label}
                tabIndex={cursor[0]===row && cursor[1]===h ? 0 : -1}
                onFocus={() => setCursor([row,h])}
                onKeyDown={(e) => {
                  const offsets: Record<string,number[]> = {ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}
                  const delta = offsets[e.key]
                  if (!delta) return
                  e.preventDefault()
                  const r = row+delta[0], col = h+delta[1]
                  if (!sites[r] || col<0 || col>23) return
                  e.currentTarget.closest('.city-hours')?.querySelectorAll<HTMLButtonElement>('[data-band]')[24*r+col]?.focus()
                }}
                onClick={() => inspect(h*60,date,loc.id)}>{assigned.length || ''}</button>
            })}
          </div>)}
        </div>
      </div>
    </section>
    <DayRoster site={selected} manager={manager} date={date}/>
    {planning && manager && <CapacityDialog site={id} date={date} minute={minute} close={() => setPlanning(false)}
      saved={(p) => navigate(schedule(p.locationId,p.date,'draft'))}/>}
  </PageShell>
}

function Details({site,minute,instant,date,manager,live,future,pick}: {
  site:Site; minute:number; instant:number; date:string; manager:boolean; live:boolean; future:boolean; pick:(id:string)=>void
}) {
  const { loc } = site
  const entries = useStore((s) => s.timeEntries)
  const unavailable = useStore((s) => s.clockUnavailable)
  const { assigned,gaps } = site.at(minute)
  const { paused,working } = clockSnapshot(entries,loc.id,instant)
  const clocks = manager && !unavailable && !future
  const people = new Set([...assigned.map((s) => s.employeeId!),...(clocks ? [...working,...paused].map((e) => e.employeeId) : [])])
  const team = '/whos-working?' + new URLSearchParams({location:loc.id,date,...(!live && {minute:String(minute)})})
  return <section className="city-card city-side">
    <div className="city-title">
      <label><MapPin size={17}/>{loc.region || 'Selected site'}
        <select aria-label="Selected location" value={loc.id} onChange={(e) => pick(e.target.value)}>{LOCATIONS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      </label>
      <h2>{loc.name}</h2><p>{loc.address}</p>
    </div>
    <dl>
      <div><dt>Scheduled</dt><dd>{assigned.length}</dd></div>
      {clocks && <div><dt>Working</dt><dd>{working.length}</dd></div>}
      <div><dt>Unfilled</dt><dd>{gaps.length}</dd></div>
    </dl>
    <div className="city-sub"><h3>Team at {minutesToLabel(minute)}</h3><Link to={team}>Timeline <ArrowUpRight size={15}/></Link></div>
    <div className="city-people" role="region" aria-label="Staff at selected time" tabIndex={people.size > 2 ? 0 : undefined}>
      {!people.size && <div className="city-empty"><Users size={22}/><p>No one scheduled at this time</p></div>}
      {Array.from(people).map((id) => {
        const employee = getEmployee(id)
        const shift = assigned.find((s) => s.employeeId===id)
        const name = employee?.name ?? 'Team member'
        const status = !clocks ? 'Scheduled' : working.some((e) => e.employeeId===id) ? 'Working' :
          paused.some((e) => e.employeeId===id) ? 'On break' : 'No clock-in'
        return <div key={id}><Avatar name={name} size="sm"/>
          <div><strong>{name}</strong><p>{shift ? positionName(shift.positionId) : 'Off roster'}</p></div>
          <span data-working={status==='Working'}>{status}</span></div>
      })}
    </div>
    <div className="city-bottom">
      <div><Clock3 size={17}/>{site.scheduled.length} assigned · {site.open.length} unfilled for the day</div>
      {manager && <p>{currency(site.cost)} scheduled labour · shifts starting {format(parseISO(date),'MMM d')}</p>}
      <Link to={schedule(loc.id,date)}>Open daily schedule <ArrowUpRight size={17}/></Link>
    </div>
  </section>
}

function DayRoster({site,date,manager}:{site:Site;date:string;manager:boolean}) {
  const {loc,roster} = site
  return <section className="city-card city-roster">
    <div className="city-head"><div><h2>{loc.short} roster</h2><p>{format(parseISO(date),'EEEE, MMMM d')} · Includes overnight shifts</p></div>
      {manager && <Link to={'/planner?' + new URLSearchParams({location:loc.id,date})}>Find cover <ArrowUpRight size={16}/></Link>}
    </div>
    {!roster.length && <p>No shifts for this date.</p>}
    {roster.map((s) => <Link key={s.id} to={schedule(loc.id,s.date,s.status==='draft'?'draft':isScheduled(s)?'filled':'unfilled')}>
      <strong>{s.date !== date && 'Previous day · '}{shiftRange(s)}</strong>
      <span>{positionName(s.positionId)}</span>
      <b>{isScheduled(s) ? getEmployee(s.employeeId)?.name ?? 'Assigned' : s.status === 'pending' ? 'Pending pickup' : s.status === 'draft' ? 'Draft' : 'Open'}</b>
      <ChevronRight size={17}/>
    </Link>)}
  </section>
}
