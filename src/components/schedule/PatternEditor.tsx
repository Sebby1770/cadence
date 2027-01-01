import { useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { EMPLOYEES, LOCATIONS, POSITIONS } from '@/data/mock'
import { positionName } from '@/data/selectors'
import type { Shift } from '@/data/types'
import { shiftRange } from '@/components/shared/ShiftBits'
import { addDays, iso, parseISO, weekDates, weekRangeLabel } from '@/lib/dates'
import { patternIssue, rosterPattern, type Pattern } from '@/lib/weekBuilder'
import { formatHours, plural } from '@/lib/utils'
import { shiftHours } from '@/lib/staffing'
import { Button, Modal } from '@/components/ui'

const clock = (m: number) => [Math.floor(m / 60) % 24, m % 60].map((n) => String(n).padStart(2, '0')).join(':')
const minutes = (value: string) => {
  const [h, m] = value.split(':').map(Number)
  return h * 60 + m
}

export function PatternEditor({
  rows,
  index,
  save,
  close,
}: {
  rows: Pattern[]
  index: number
  save: (rows: Pattern[]) => void
  close: () => void
}) {
  const initial = rows[index]
  const [positionId, setPosition] = useState(initial?.positionId ?? POSITIONS[0]?.id ?? '')
  const [from, setFrom] = useState(clock(initial?.start ?? 540))
  const [until, setUntil] = useState(clock(initial?.end ?? 1020))
  const [pause, setPause] = useState(String(initial?.breakMin ?? 30))
  const [counts, setCounts] = useState(initial?.counts ?? [1, 1, 1, 1, 1, 0, 0])
  const [requiredSkills, setSkills] = useState(initial?.requiredSkills ?? [])
  const skills = Array.from(
    new Set([...EMPLOYEES.flatMap((e) => e.skills), ...(initial?.requiredSkills ?? [])]),
  ).sort()
  const start = minutes(from)
  const end = minutes(until) + (until < from ? 1440 : 0)
  const row = { positionId, start, end, breakMin: pause ? +pause : NaN, counts, requiredSkills }
  const next = rows.slice()
  next[index] = row
  const issue = patternIssue(next, POSITIONS)
  return (
    <Modal open title={initial ? 'Edit shift pattern' : 'Add shift pattern'} onClose={close}>
      <form
        className="wb-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!issue) save(next)
        }}
      >
        <label>
          Role
          <select value={positionId} onChange={(e) => setPosition(e.target.value)}>
            {POSITIONS.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="wb-times">
          <label>
            Start
            <input type="time" required value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            End {end >= 1440 && '(next day)'}
            <input type="time" required value={until} onChange={(e) => setUntil(e.target.value)} />
          </label>
        </div>
        <label>
          Unpaid break in minutes
          <input type="number" required min={0} value={pause} onChange={(e) => setPause(e.target.value)} />
        </label>
        {skills.length > 0 && (
          <details className="wb-skills">
            <summary>Required skills · {requiredSkills.length || 'Any'}</summary>
            <div>
              {skills.map((skill) => (
                <label key={skill}>
                  <input
                    type="checkbox"
                    checked={requiredSkills.includes(skill)}
                    onChange={(e) =>
                      setSkills(
                        e.target.checked ? [...requiredSkills, skill] : requiredSkills.filter((s) => s !== skill),
                      )
                    }
                  />
                  {skill}
                </label>
              ))}
            </div>
          </details>
        )}
        <fieldset>
          <legend>Staff per day</legend>
          <div className="wb-days">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => (
              <label key={d}>
                {d}
                <select
                  value={counts[i]}
                  onChange={(e) => setCounts(counts.map((n, j) => (i === j ? +e.target.value : n)))}
                >
                  {Array.from({ length: 13 }, (_, n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="wb-presets">
            <button type="button" onClick={() => setCounts([1, 1, 1, 1, 1, 1, 1])}>
              Every day
            </button>
            <button type="button" onClick={() => setCounts([1, 1, 1, 1, 1, 0, 0])}>
              Weekdays
            </button>
            <button type="button" onClick={() => setCounts([0, 0, 0, 0, 0, 1, 1])}>
              Weekends
            </button>
          </div>
        </fieldset>
        {issue ? (
          <p role="alert">{issue}</p>
        ) : (
          <p>
            {formatHours(shiftHours(row))} paid per shift ·{' '}
            {formatHours(shiftHours(row) * counts.reduce((a, b) => a + b, 0))} total requested
          </p>
        )}
        <footer>
          {initial && (
            <Button type="button" variant="ghost" onClick={() => save(rows.filter((_, i) => index !== i))}>
              <Trash2 size={16} />
              Remove
            </Button>
          )}
          <Button disabled={!!issue}>
            <Check size={16} />
            {initial ? 'Apply changes' : 'Add pattern'}
          </Button>
        </footer>
      </form>
    </Modal>
  )
}

export function SchedulePattern({
  shifts,
  monday,
  locationId,
  save,
  close,
}: {
  shifts: Shift[]
  monday: string
  locationId: string
  save: (rows: Pattern[]) => void
  close: () => void
}) {
  const [date, setDate] = useState(iso(addDays(parseISO(monday), -7)))
  const [site, setSite] = useState(locationId)
  const source = weekDates(parseISO(date))[0]
  const { rows, count, issue, skilled } = rosterPattern(shifts, POSITIONS, source, site)
  return (
    <Modal open title="Use a week from Schedule" onClose={close}>
      <div className="wb-form">
        <div className="wb-times">
          <label>
            Source location
            <select value={site} onChange={(e) => setSite(e.target.value)}>
              {LOCATIONS.map((l) => (
                <option value={l.id} key={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Any date in the week
            <input
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value)
              }}
            />
          </label>
        </div>
        <h3>
          {weekRangeLabel(parseISO(source))} · {plural(count, 'shift')}
        </h3>
        {issue ? (
          <p role="alert">{issue}</p>
        ) : (
          <>
            <div className="wb-source">
              {rows.map((row, i) => (
                <p key={i}>
                  <strong>{positionName(row.positionId)}</strong> · {shiftRange(row)} · {row.breakMin} min break ·{' '}
                  {plural(
                    row.counts.reduce((a, b) => a + b, 0),
                    'shift',
                  )}
                  {row.requiredSkills?.length ? ' · ' + row.requiredSkills.join(', ') : ''}
                </p>
              ))}
            </div>
            <p>
              Replace your current grid with roles, hours, breaks and daily counts from all shifts including drafts.
              Names and notes stay in Schedule. Nothing is saved yet.
            </p>
            {skilled > 0 && (
              <p>
                {plural(skilled, 'shift')} with required skills. Each role and time uses all the skills listed for it
                across the week. Select the role in the grid to change them.
              </p>
            )}
          </>
        )}
        <footer>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button disabled={!!issue} onClick={() => save(rows)}>
            Use pattern
          </Button>
        </footer>
      </div>
    </Modal>
  )
}
