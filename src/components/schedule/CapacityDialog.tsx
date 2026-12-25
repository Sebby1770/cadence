import { useState } from 'react'
import { ArrowRight, Check, Layers3 } from 'lucide-react'
import { LOCATIONS, POSITIONS } from '@/data/mock'
import { useStore } from '@/store/useStore'
import { capacity, capacityIssue, windowIssue, type CapacityPlan } from '@/lib/capacity'
import { addDays, fullDate, iso } from '@/lib/dates'
import { currency, formatHours, minutesToLabel, plural } from '@/lib/utils'
import { Button, Modal } from '@/components/ui'
import { useNow } from '@/hooks/useNow'

const slots = Array.from({length:49},(_,i) => i*30)
const time = (minute: number) => minute === 1440 ? 'Midnight' : minutesToLabel(minute)
interface Props {
  site: string
  date: string
  minute: number
  close: () => void
  saved: (plan: CapacityPlan) => void
}

export function CapacityDialog({site,date,minute,close,saved}: Props) {
  const now = useNow(15000)
  const today = iso(now)
  const next = Math.ceil((now.getHours()*60+now.getMinutes()+1)/30)*30
  const tomorrow = date < today || (date === today && next >= 1440)
  const initial = tomorrow ? 540 : Math.max(date === today ? next : 0,Math.min(1410,Math.floor(minute/30)*30))
  const [day,setDay] = useState(tomorrow ? iso(addDays(now,1)) : date)
  const [start,setStart] = useState(initial)
  const [end,setEnd] = useState(Math.min(1440,initial+360))
  const [locationId,setLocation] = useState(site)
  const loc = LOCATIONS.find((l) => l.id === locationId)!
  const [target,setTarget] = useState(Math.min(12,Math.max(1,loc.headcountTarget)))
  const shifts = useStore((s) => s.shifts)
  const save = useStore((s) => s.createCapacity)
  const busy = useStore((s) => s.creatingCapacity)
  const [positionId,setPosition] = useState('')
  const position = POSITIONS.find((p) => p.id === positionId)
  const [review,setReview] = useState<CapacityPlan | null>(null)
  const [error,setError] = useState('')
  const input = { locationId,date:day,start,end,target }
  const invalid = windowIssue(input,now)
  const estimate = invalid ? null : capacity(shifts,input)
  const reason = review ? capacityIssue(review,shifts,now) : invalid
  const added = (review?.drafts ?? estimate?.drafts ?? []).reduce((n,s) => n+s.end-s.start,0)
  const cost = (value: number) => currency(value*(position?.rate ?? 0)/60,{ cents:true })
  const confirm = async () => {
    if (busy || reason || !position || !estimate?.drafts.length) return
    if (!review) {
      setReview({ ...input, positionId, rate:position.rate, drafts:estimate.drafts })
      return
    }
    const problem = await save(review)
    if (problem) setError(problem)
    else saved(review)
  }
  return <Modal open title={review ? 'Review draft shifts' : 'Plan staffing'} className="sm:max-w-xl"
    description={review ? loc.name + ' · ' + fullDate(day) : 'Set a minimum team size for a single window. Existing shifts of any role count toward the target.'}
    onClose={() => { if (!busy) close() }}>
    <section className="capacity">
      {!review ? <div className="cap-form">
        <label>Location<select value={locationId} onChange={(e) => { setLocation(e.target.value); setPosition('') }}>
          {LOCATIONS.map((l) => <option value={l.id} key={l.id}>{l.name}</option>)}
        </select></label>
        <label>Date<input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)}/></label>
        <label>Start<select value={start} onChange={(e) => setStart(+e.target.value)}>
          {slots.slice(0,-1).map((m) => <option value={m} key={m}>{time(m)}</option>)}
        </select></label>
        <label>End<select value={end} onChange={(e) => setEnd(+e.target.value)}>
          {slots.slice(1).map((m) => <option value={m} key={m}>{time(m)}</option>)}
        </select></label>
        <label>Minimum staff<select value={target} onChange={(e) => setTarget(+e.target.value)}>
          {Array.from({length:12},(_,i) => <option key={i} value={i+1}>{i+1}</option>)}
        </select></label>
        <label>Role for new shifts<select value={positionId} onChange={(e) => setPosition(e.target.value)}>
          <option value="">Choose a role</option>
          {POSITIONS.map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}
        </select></label>
      </div> : <strong>{position?.name} · {time(start)} – {time(end)} · Target {target}</strong>}
      {estimate && !reason && <>
        <div className="cap-summary" aria-live="polite">
          <strong><Layers3 size={19}/>{plural(estimate.drafts.length,'new draft')} · {formatHours(added/60)}</strong>
          {position ? <b>{cost(added)} est.</b> : !!added && <p>Choose a role to estimate labour cost.</p>}
          {!review && <div className="cap-forecast">
            <div className="cap-bar" aria-hidden="true">
              {estimate.bands.map((band) => {
                const count = estimate.drafts.filter((d) => d.start <= band.start && d.end > band.start).length
                const segment = time(band.start) + ' – ' + time(band.end)
                return <div key={band.start} style={{width:(band.end-band.start)/(end-start)*100+'%'}}
                  title={segment + ' · ' + band.scheduled + ' scheduled, ' + band.reserved + ' reserved, ' + count + ' new'}>
                  {[band.scheduled,band.reserved,count].map((n,i) => <i key={i} style={{height:n/target*100+'%'}}/>)}
                </div>
              })}
            </div>
            <div className="cap-axis"><span>{time(start)}</span><span>{time(end)}</span></div>
            <div className="cap-legend"><span>Scheduled</span><span>Reserved</span><span>New drafts</span></div>
          </div>}
          <p>{formatHours(estimate.shortage/60)} without scheduled staff · {formatHours(estimate.existing/60)} reserved by open shifts, pending pickups or drafts</p>
        </div>
        {!!estimate.skipped && <p>{formatHours(estimate.skipped/60)} excluded in gaps shorter than 30 minutes.</p>}
        {review && <div className="cap-rows">{review.drafts.map((d,i) =>
          <div key={i}><strong>{time(d.start)} – {time(d.end)}</strong><span>{formatHours((d.end-d.start)/60)}</span><b>{cost(d.end-d.start)}</b></div>)}</div>}
        <p>{estimate.drafts.length ? 'Drafts start unassigned with no unpaid breaks. Adjust them in Schedule before publishing.' :
          'No new drafts needed for this window. Check the roster for existing shifts that still need an assignment.'}</p>
      </>}
      {(reason || error) && <p role="alert">{reason || error}</p>}
      <footer>
        <Button disabled={busy} variant="outline" onClick={() => { if (review) { setReview(null); setError('') } else close() }}>{review ? 'Back' : 'Cancel'}</Button>
        <Button disabled={busy || !!reason || !position || !estimate?.drafts.length} onClick={confirm}>
          {busy ? 'Saving…' : review ? 'Save drafts' : 'Review drafts'}{review ? <Check size={17}/> : <ArrowRight size={17}/>}
        </Button>
      </footer>
    </section>
  </Modal>
}
