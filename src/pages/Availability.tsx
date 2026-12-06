import { useState } from 'react'
import { CalendarMinus, Check, Clock3, Loader2, MapPin, Plane, Plus, X } from 'lucide-react'
import { useStore } from '@/store/useStore'
import type { Availability as Preferences } from '@/data/types'
import { LOCATIONS } from '@/data/mock'
import { getEmployee } from '@/data/selectors'
import { availabilityIssue, validDayOff } from '@/lib/availability'
import { iso } from '@/lib/dates'
import { cn, formatHours, minutesToLabel } from '@/lib/utils'
import { Button, Card } from '@/components/ui'
import { PageHeader, PageShell } from '@/components/layout/PageHeader'

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const dayOrder = [1, 2, 3, 4, 5, 6, 0]
const halfHours = Array.from({ length: 49 }, (_, index) => index * 30)
const hourLabels = { min: 'Minimum', preferred: 'Preferred', max: 'Maximum' } as const
const inputClass = 'h-11 min-w-0 rounded-lg border border-input bg-card px-2 text-[0.9375rem] font-medium tabular text-foreground focus-ring'

export default function Availability() {
  const saved = useStore((s) => getEmployee(s.currentUserId)!.availability)
  const saveAvailability = useStore((s) => s.saveAvailability)
  const saving = useStore((s) => s.availabilitySaving)
  const [draft, setDraft] = useState<Preferences | null>(null)
  const [error, setError] = useState('')
  const [date, setDate] = useState('')
  const current = draft ?? saved
  const { windows, vacationMode, unavailableDates, preferredLocationIds } = current
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved)
  const issue = availabilityIssue(current, LOCATIONS, saved)
  const today = iso(new Date())
  const dateError = date && !validDayOff(date, today) ? 'Choose today or a future date.'
    : unavailableDates.includes(date) ? 'This date is already on the list.' : ''
  const weeklyMinutes = Object.values(windows).reduce((sum, range) => sum + (range ? range[1] - range[0] : 0), 0)

  const change = (patch: Partial<Preferences>) => {
    setDraft({ ...current, ...patch })
    setError('')
  }

  const changeWindow = (day: number, value: [number, number] | null) => {
    change({ windows: { ...windows, [day]: value } })
  }

  const save = async () => {
    setError('')
    const problem = await saveAvailability(current)
    if (problem) setError(problem)
    else setDraft(null)
  }

  return (
    <PageShell className="text-[0.9375rem]">
      <PageHeader
        title="Availability"
        subtitle="Set your usual working hours and make exceptions for specific dates."
        actions={
          <>
            {dirty && (
              <Button variant="ghost" className="text-[0.9375rem]" disabled={saving}
                onClick={() => { setDraft(null); setDate(''); setError('') }}>
                Discard
              </Button>
            )}
            <Button disabled={saving || !dirty || !!issue} onClick={save} className="text-[0.9375rem]">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </>
        }
      />
      {(error || issue) && (
        <p role="alert" className="rounded-xl border border-danger/50 bg-danger/5 px-4 py-3 font-medium">
          {error || issue}
        </p>
      )}
      <fieldset disabled={saving} className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(340px,1fr)]" aria-busy={saving}>
        <legend className="sr-only">Working hours and preferences</legend>
        <Card className="min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-5">
            <h2 className="text-lg font-semibold tracking-tight">Weekly availability</h2>
            <span className="inline-flex items-center gap-2 font-medium text-primary">
              <Clock3 className="h-4 w-4" /> {formatHours(weeklyMinutes / 60)} total
            </span>
          </div>
          <div className="divide-y divide-border px-4 sm:px-5">
            {dayOrder.map((day) => {
              const range = windows[day]
              return (
                <div key={day} className="flex min-h-[74px] flex-wrap items-center justify-between gap-x-4 gap-y-3 py-3">
                  <div className="flex items-center gap-3 font-medium">
                    <Toggle label={days[day]} on={!!range} onClick={() => changeWindow(day, range ? null : [540, 1020])} />
                    {days[day]}
                  </div>
                  {range ? (
                    <div className="grid w-full min-w-0 grid-cols-[1fr_auto_1fr] items-center gap-2 sm:w-[17.8125rem]">
                      <TimeSelect label={days[day] + ' start time'} value={range[0]} min={0} max={1380}
                        onChange={(start) => changeWindow(day, [start, Math.max(start + 60, range[1])])} />
                      <span className="text-muted-foreground">to</span>
                      <TimeSelect label={days[day] + ' end time'} value={range[1]} min={range[0] + 60} max={1440}
                        onChange={(end) => changeWindow(day, [range[0], end])} />
                    </div>
                  ) : <span className="text-muted-foreground sm:w-[17.8125rem]">Unavailable</span>}
                </div>
              )
            })}
          </div>
          <div className="flex items-center gap-4 border-t border-border bg-secondary/40 p-5">
            <Plane className="h-5 w-5 shrink-0 text-primary" />
            <div className="flex-1">
              <h2 className="font-semibold">Vacation mode</h2>
              <p className="mt-1 text-muted-foreground">Mark yourself away and keep your weekly hours for when you return.</p>
            </div>
            <Toggle label="Vacation mode" on={vacationMode} onClick={() => change({ vacationMode: !vacationMode })} />
          </div>
        </Card>

        <div className="grid min-w-0 gap-5">
          <Card className="p-4 sm:p-5">
            <h2 className="mb-4 text-lg font-semibold tracking-tight">Hours per week</h2>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(5rem,1fr))] gap-2">
              {(['min', 'preferred', 'max'] as const).map((field) => (
                <label key={field} className="flex min-w-0 flex-col gap-2 font-medium">
                  {hourLabels[field]}
                  <input type="number" min={0} max={168} step="any" inputMode="decimal"
                    className={cn(inputClass, 'w-full text-base')}
                    value={Number.isFinite(current[field]) ? current[field] : ''}
                    onChange={(event) => change({ [field]: event.currentTarget.valueAsNumber })} />
                </label>
              ))}
            </div>
          </Card>

          <Card className="p-4 sm:p-5">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold tracking-tight">
              <MapPin className="h-5 w-5 text-primary" /> Preferred locations
            </h2>
            <div className="flex flex-wrap gap-2">
              {LOCATIONS.map(({ id, name }) => {
                const selected = preferredLocationIds.includes(id)
                return (
                  <button key={id} aria-pressed={selected}
                    className={cn('inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-left font-medium focus-ring',
                      selected ? 'border-primary/50 bg-primary/10 text-primary' : 'border-border hover:bg-secondary')}
                    onClick={() => change({ preferredLocationIds: selected
                      ? preferredLocationIds.filter((location) => location !== id) : [...preferredLocationIds, id] })}>
                    {selected && <Check className="h-4 w-4 shrink-0" />} {name}
                  </button>
                )
              })}
            </div>
          </Card>

          <Card className="p-4 sm:p-5">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold tracking-tight">
              <CalendarMinus className="h-5 w-5 text-primary" /> Specific dates off
            </h2>
            <form className="flex gap-2" onSubmit={(event) => {
              event.preventDefault()
              if (!date || dateError) return
              change({ unavailableDates: [...unavailableDates, date].sort() })
              setDate('')
            }}>
              <input type="date" aria-label="Date off" min={today} value={date}
                className={cn(inputClass, 'w-0 flex-1')} onChange={(event) => setDate(event.target.value)} />
              <Button variant="outline" type="submit" className="h-11 text-[0.9375rem]" disabled={!date || !!dateError}>
                <Plus className="h-4 w-4" /> Add
              </Button>
            </form>
            {dateError && <p role="alert" className="mt-2 font-medium text-danger">{dateError}</p>}
            {unavailableDates.map((day) => (
              <div key={day} className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
                <time dateTime={day}>{new Date(day + 'T00:00').toLocaleDateString('en-US', { dateStyle: 'medium' })}</time>
                <Button size="icon" variant="ghost" aria-label={'Remove ' + day}
                  onClick={() => change({ unavailableDates: unavailableDates.filter((other) => other !== day) })}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </Card>
        </div>
      </fieldset>
    </PageShell>
  )
}

interface TimeSelectProps {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}

function TimeSelect({ label, value, min, max, onChange }: TimeSelectProps) {
  // Keep minute-precise values already stored in older rosters.
  const times = value % 30 === 0 ? halfHours : [...halfHours, value].sort((a, b) => a - b)
  return (
    <select aria-label={label} className={inputClass} value={value} onChange={(event) => onChange(Number(event.target.value))}>
      {times.filter((time) => time >= min && time <= max).map((time) => (
        <option key={time} value={time}>{time === 1440 ? 'Midnight' : minutesToLabel(time)}</option>
      ))}
    </select>
  )
}

function Toggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-label={label} aria-checked={on} onClick={onClick}
      className={cn('flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors focus-ring',
        on ? 'bg-primary' : 'bg-muted-foreground/60')}>
      <span className={cn('h-5 w-5 rounded-full bg-white shadow-sm transition-transform', on && 'translate-x-5')} />
    </button>
  )
}
