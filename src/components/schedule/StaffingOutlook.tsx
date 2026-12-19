import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, Radar } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { getEmployee, locationName, positionName } from '@/data/selectors'
import { addDays, dayLabel, dayNum, fullDate, iso } from '@/lib/dates'
import { outlook } from '@/lib/outlook'
import { plural } from '@/lib/utils'
import { shiftRange } from '@/components/shared/ShiftBits'
import './outlook.css'

export function StaffingOutlook({ now, location }: { now: Date; location: string }) {
  const [simulate,setSimulate] = useState(true)
  const [day,setDay] = useState('')
  const shifts = useStore((s) => s.shifts)
  const leaves = useStore((s) => s.leaves)
  const days = Array.from({ length: 7 }, (_,i) => iso(addDays(now,i)))
  const rows = outlook(days, location ? shifts.filter((s) => s.locationId === location) : shifts, leaves, now, simulate)
  const active = rows.find((row) => row.date === day)
  const risk = rows.reduce((sum,row) => sum + row.affected,0)
  const unfilled = rows.reduce((sum,row) => sum + row.gaps.length,0) - risk
  return <section className="dash-panel outlook">
    <div className="outlook-top">
      <div>
        <h2><Radar size={21} />Staffing outlook</h2>
        <p aria-live="polite">{location ? locationName(location) + ' · ' : ''}{unfilled} unfilled{simulate && ' + ' + risk + ' at risk'} · Next 7 days</p>
      </div>
      <button className="outlook-switch" role="switch" aria-checked={simulate} onClick={() => setSimulate(!simulate)}>
        <i />Include pending time off
      </button>
    </div>
    <div className="outlook-days">
      {rows.map(({ date, gaps, affected },i) => <button key={date} aria-expanded={day === date} data-load={gaps.length === 0 ? 'none' : affected ? 'risk' : 'open'}
        onClick={() => setDay(day === date ? '' : date)}
        aria-label={fullDate(date) + ', ' + (gaps.length - affected) + ' unfilled, ' + affected + ' at risk'}>
        <span>{i === 0 ? 'Today' : dayLabel(date)} <small>{dayNum(date)}</small></span>
        <b>{gaps.length}</b><ChevronDown size={16} />
      </button>)}
    </div>
    {active && <div className="outlook-detail">
      <div><strong>{fullDate(active.date)}</strong>
        <Link to={'/schedule?' + new URLSearchParams({ date: active.date, view: 'day', location })}>Day schedule <ArrowUpRight size={16} /></Link>
      </div>
      {active.gaps.length ? active.gaps.map(({ shift, request }) => {
        const pickup = shift.status === 'pending'
        const to = request ? '/leave?tab=team&request=' + encodeURIComponent(request.id)
          : pickup ? '/marketplace?' + new URLSearchParams({ view: 'review', shift: shift.id, requester: shift.employeeId ?? '' })
          : '/planner?' + new URLSearchParams({ date: active.date, location: shift.locationId })
        return <Link key={shift.id} to={to}>
          <span><strong>{positionName(shift.positionId)} · {shiftRange(shift)}</strong>
            <small>{locationName(shift.locationId)}{request ? ' · ' + getEmployee(request.employeeId)?.name : ''}</small>
          </span>
          <span>{request ? 'Review time off' : pickup ? 'Review pickup' : 'Plan cover'} <ArrowUpRight size={16} /></span>
        </Link>
      }) : <p>No upcoming shifts need cover on this day.</p>}
      {active.affected > 0 && <p>{plural(active.affected,'shift')} could reopen if leave is approved without cover. This preview leaves the roster unchanged.</p>}
    </div>}
  </section>
}
