import { useMemo, useState } from 'react'
import { AlertTriangle, Check, Clock3, Plus, UserRoundPlus } from 'lucide-react'
import { EMPLOYEES, LOCATIONS, POSITIONS } from '@/data/mock'
import { getPosition, positionName, shiftHours, shiftPay } from '@/data/selectors'
import type { Shift } from '@/data/types'
import { addDays, iso } from '@/lib/dates'
import { hasShiftStarted } from '@/lib/pickup'
import { assignmentOptions, draftIssue } from '@/lib/shiftDraft'
import { cn, currency, formatHours } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import { Avatar, Button, Modal } from '@/components/ui'

const field = 'mt-1.5 block h-11 min-w-0 w-full rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground focus-ring'
const time = (mins: number) => [Math.floor(mins / 60) % 24, mins % 60].map((n) => String(n).padStart(2, '0')).join(':')
const minutes = (value: string) => {
  const [hours, mins] = value.split(':').map(Number)
  return hours * 60 + mins
}

interface Props {
  date: string
  original?: Shift
  locationId?: string
  onClose: () => void
  onSaved: (date: string) => void
}

export function ShiftEditor({ date, original, locationId, onClose, onSaved }: Props) {
  const shifts = useStore((s) => s.shifts)
  const leaves = useStore((s) => s.leaves)
  const saveDraft = useStore((s) => s.saveDraft)
  const now = new Date()
  const nextHour = date === iso(now) ? Math.max(9, now.getHours() + 1) : 9
  const defaultStart = nextHour === 24 ? 540 : nextHour * 60
  const [day, setDay] = useState(original?.date ?? (nextHour === 24 ? iso(addDays(now, 1)) : date))
  const [role, setRole] = useState(original?.positionId ?? POSITIONS[0]?.id ?? '')
  const [place, setPlace] = useState(original?.locationId ?? (locationId || LOCATIONS[0]?.id || ''))
  const [start, setStart] = useState(time(original?.start ?? defaultStart))
  const [end, setEnd] = useState(time(original?.end ?? defaultStart + 480))
  const [pause, setPause] = useState(String(original ? original.breakMin ?? 0 : 30))
  const [employeeId, setEmployeeId] = useState(original?.employeeId ?? '')
  const [note, setNote] = useState(original?.note ?? '')
  const [removing, setRemoving] = useState(false)
  const discard = useStore((s) => s.discardDraft)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const draft = useMemo<Shift>(() => ({
    id: original?.id ?? '', date: day, locationId: place, positionId: role,
    departmentId: getPosition(role)?.departmentId ?? '', employeeId: employeeId || null,
    start: minutes(start), end: minutes(end) + (end < start ? 1440 : 0),
    breakMin: pause === '' ? NaN : Number(pause), status: 'draft', requiredSkills: [],
  }), [original, day, place, role, employeeId, start, end, pause])
  const options = useMemo(() => assignmentOptions(draft, EMPLOYEES, shifts, leaves), [draft, shifts, leaves])
  const choice = options.find((o) => o.employee.id === employeeId)
  const issue = draftIssue(draft, shifts, leaves)
  const suggested = options.filter((o) => !o.issue && !o.warnings.length && o.employee.positionId === role).slice(0, 3)
  const close = () => { if (!saving) onClose() }
  const save = async () => {
    if (saving || issue || removing) return
    setSaving(true)
    setError('')
    const problem = await saveDraft({ ...draft, note }, original)
    setSaving(false)
    if (problem) setError(problem)
    else onSaved(day)
  }

  return (
    <Modal open title={original ? 'Edit draft' : 'New shift'} onClose={close} className="sm:max-w-xl">
      <form onSubmit={(e) => { e.preventDefault(); void save() }} onChange={() => setError('')}>
        <fieldset disabled={saving || removing} className="min-w-0 space-y-4 p-5 text-sm font-semibold">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="min-w-0">Role
              <select className={field} required value={role} onChange={(e) => setRole(e.target.value)}>
                {POSITIONS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="min-w-0">Location
              <select className={field} required value={place} onChange={(e) => setPlace(e.target.value)}>
                {LOCATIONS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="min-w-0">Date<input type="date" required className={field} value={day} onChange={(e) => setDay(e.target.value)} /></label>
            <label className="min-w-0">Break (min)<input type="number" min="0" required className={field} value={pause} onChange={(e) => setPause(e.target.value)} /></label>
            <label className="min-w-0">Start<input type="time" className={field} required value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label className="min-w-0">End {end && end < start && <span className="text-primary">· Next day</span>}<input type="time" className={field} required value={end} onChange={(e) => setEnd(e.target.value)} /></label>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-accent px-3 py-3 text-accent-foreground" aria-live="polite">
            <Clock3 size={17} />
            {options.length ? <><span>{formatHours(shiftHours(draft))} paid</span>
              <span className="ml-auto">{currency(shiftPay(draft), { cents: true })} est. pay</span></> : 'Check shift details'}
          </div>
          <label className="block">Assign to
            <select className={field} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">Unassigned · Open when published</option>
              {options.map(({ employee, issue, warnings }) => (
                <option key={employee.id} value={employee.id} disabled={!!issue}>
                  {employee.name} · {issue ?? warnings[0] ?? positionName(employee.positionId)}
                </option>
              ))}
            </select>
          </label>
          {!employeeId && !issue && hasShiftStarted(draft) && <p className="text-warning">This start time has passed. The marketplace only lists upcoming shifts.</p>}
          {choice && !issue && <div className="space-y-1 text-sm font-medium text-muted-foreground">
            <p>{formatHours(choice.projected)} this week including this draft</p>
            {choice.warnings.map((warning) => <p key={warning} className="flex items-center gap-2 text-warning"><AlertTriangle size={15} />{warning}</p>)}
          </div>}
          {!employeeId && suggested.length > 0 && <div>
            <p className="mb-2 flex items-center gap-2 text-xs text-muted-foreground"><UserRoundPlus size={15} /> Available for this role</p>
            <div className="flex flex-wrap gap-2">
              {suggested.map(({ employee }) => <button type="button" key={employee.id} onClick={() => setEmployeeId(employee.id)}
                className="flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs hover:bg-accent focus-ring">
                <Avatar name={employee.name} size="xs" />{employee.name}<Plus size={13} />
              </button>)}
            </div>
          </div>}
          <label className="block">Shift note <span className="font-normal text-muted-foreground">(optional)</span>
            <textarea rows={2} className={cn(field, 'h-auto py-2')} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add instructions for the team" />
          </label>
        </fieldset>
        <footer className="sticky bottom-0 space-y-2 border-t bg-card p-4">
          {(error || issue) && <p role="alert" className="text-sm font-medium text-danger">{error || issue}</p>}
          {removing && original ? <>
            <p className="text-sm font-medium">Remove this draft from the roster? This cannot be undone.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" disabled={saving} onClick={() => setRemoving(false)}>Keep draft</Button>
              <Button type="button" variant="danger" disabled={saving} onClick={async () => {
                setSaving(true)
                const problem = await discard(original)
                setSaving(false)
                if (problem) setError(problem)
                else onClose()
              }}>Confirm removal</Button>
            </div>
          </> : <div className="flex flex-wrap justify-end gap-2">
            {original && <Button variant="ghost" type="button" disabled={saving} className="mr-auto text-danger" onClick={() => setRemoving(true)}>Remove draft</Button>}
            <Button variant="ghost" type="button" onClick={close} disabled={saving}>Cancel</Button>
            <Button disabled={saving || !!issue} type="submit"><Check size={17} />{saving ? 'Saving…' : 'Save draft'}</Button>
          </div>}
        </footer>
      </form>
    </Modal>
  )
}
