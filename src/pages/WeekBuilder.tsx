import { useState } from 'react'
import { isMatch } from 'date-fns'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Coffee,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Sunrise,
  Trash2,
  Users,
} from 'lucide-react'
import { EMPLOYEES, LOCATIONS, POSITIONS } from '@/data/mock'
import { getEmployee, locationName, positionName } from '@/data/selectors'
import { PageShell } from '@/components/layout/PageHeader'
import { Avatar, Button, Modal } from '@/components/ui'
import { PatternEditor, SchedulePattern } from '@/components/schedule/PatternEditor'
import { shiftRange } from '@/components/shared/ShiftBits'
import { useStore } from '@/store/useStore'
import { useNow } from '@/hooks/useNow'
import { addDays, dayLabel, dayNum, fullDate, iso, parseISO, weekDates, weekRangeLabel } from '@/lib/dates'
import { currency, formatHours, plural } from '@/lib/utils'
import type { Priority } from '@/lib/coverage'
import {
  builderIndex,
  defaultPatterns,
  expandWeek,
  maxDrafts,
  maxPatterns,
  patternIssue,
  suggestWeek,
  weekIssue,
  weekTotals,
  type Pattern,
  type ProposedShift,
  type WeekInput,
} from '@/lib/weekBuilder'
import './builder.css'

interface Template {
  name: string
  rows: Pattern[]
}
function templates(key: string): Template[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]')
    return saved.filter((item: Template) => typeof item.name === 'string' && !patternIssue(item.rows, POSITIONS))
  } catch {
    return []
  }
}

function dateOffset(monday: string, by: number) {
  return iso(addDays(parseISO(monday), by * 7))
}

export default function WeekBuilder() {
  const [params, setParams] = useSearchParams()
  const now = useNow(30000)
  const company = useStore((s) => s.activeCompanyId)
  const storageKey = 'cadence-patterns-v1-' + company
  const shifts = useStore((s) => s.shifts)
  const leaves = useStore((s) => s.leaves)
  const locationId = LOCATIONS.find((l) => l.id === params.get('location'))?.id ?? LOCATIONS[0]?.id
  const [start] = useState(() => {
    const next = weekDates(addDays(new Date(), 7))[0]
    // Start on a clear week when possible so the sample does not duplicate an active roster.
    for (let i = 0; i < 6; i++) {
      const monday = dateOffset(next, i)
      const end = dateOffset(monday, 1)
      if (!shifts.some((s) => s.locationId === locationId && s.date >= monday && s.date < end)) return monday
    }
    return next
  })
  const raw = params.get('date') ?? ''
  const monday = /^\d{4}-\d{2}-\d{2}$/.test(raw) && isMatch(raw, 'yyyy-MM-dd') ? weekDates(parseISO(raw))[0] : start
  const week = weekDates(parseISO(monday))
  const [rows, setRows] = useState(() => defaultPatterns(POSITIONS))
  const [library, setLibrary] = useState(() => templates(storageKey))
  const [name, setName] = useState('')
  const [importing, setImporting] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [budget, setBudget] = useState('')
  const [priority, setPriority] = useState<Priority>('fit')
  const [review, setReview] = useState<ProposedShift[] | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [problem, setProblem] = useState('')
  const busy = useStore((s) => s.creatingCapacity)
  const save = useStore((s) => s.createCapacity)
  const toast = useStore((s) => s.addToast)
  const navigate = useNavigate()
  const data: WeekInput = { monday, locationId, positions: POSITIONS, employees: EMPLOYEES, shifts, leaves, now }
  const expanded = expandWeek(data, rows)
  const drafts = review ?? expanded.rows
  const totals = weekTotals(drafts)
  const byDay = week.map((date) => drafts.filter((s) => s.date === date))
  const peak = Math.max(1, ...byDay.map((day) => day.length))
  const over = !!budget && totals.cost > +budget
  const issue = review
    ? weekIssue(data, review)
    : drafts.length > maxDrafts
      ? 'Reduce the plan to 140 new shifts or fewer.'
      : null
  const change = (date: string, location = locationId) => setParams({ date, location })
  const apply = (next: Pattern[]) => {
    setRows(next)
    setEditing(null)
  }
  const suggest = (mode: Priority) => {
    setPriority(mode)
    setReview(suggestWeek(data, expanded.rows, mode))
    setProblem('')
  }
  const store = (next: Template[]) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setLibrary(next)
      setMessage('')
      return true
    } catch {
      setMessage('Could not update browser storage. Your current pattern is still available.')
      return false
    }
  }
  const submit = async () => {
    if (!review || busy || issue) return
    const failure = await save({ monday, locationId, rows: review })
    if (failure) {
      setProblem(failure)
      setConfirm(false)
      return
    }
    navigate('/schedule?' + new URLSearchParams({ date: monday, view: 'week', scope: 'draft', location: locationId }))
  }
  if (!locationId || !POSITIONS.length)
    return (
      <PageShell>
        <h1>Week builder</h1>
        <p>Add a location and a role to start planning.</p>
      </PageShell>
    )
  return (
    <PageShell className="wb">
      <header className="wb-head">
        <h1>Week builder</h1>
        <div className="wb-tools">
          <select
            aria-label="Build at location"
            disabled={!!review}
            value={locationId}
            onChange={(e) => change(monday, e.target.value)}
          >
            {LOCATIONS.map((l) => (
              <option value={l.id} key={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <div className="wb-week">
            <button aria-label="Previous week" disabled={!!review} onClick={() => change(dateOffset(monday, -1))}>
              <ChevronLeft size={17} />
            </button>
            <label>
              <CalendarDays size={17} />
              {weekRangeLabel(parseISO(monday))}
              <input
                aria-label="Choose week"
                type="date"
                disabled={!!review}
                value={monday}
                onChange={(e) => {
                  if (e.target.value) change(e.target.value)
                }}
              />
            </label>
            <button aria-label="Next week" disabled={!!review} onClick={() => change(dateOffset(monday, 1))}>
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </header>
      <div className="wb-layout">
        <div className="wb-content">
          <section className="wb-card">
            <div className="wb-head">
              <div>
                <h2>{review ? 'Review assignments' : 'Staffing pattern'}</h2>
                <p>
                  {review
                    ? 'Only matching roles are suggested. Unassigned drafts can be filled later.'
                    : 'Select a role to edit hours. Set headcounts by day.'}
                </p>
              </div>
              {!review && (
                <div className="wb-tools">
                  <Button
                    variant="outline"
                    disabled={!rows.length}
                    onClick={() => {
                      setName('')
                      setMessage('')
                      setSaving(true)
                    }}
                  >
                    <Bookmark size={16} />
                    Save pattern
                  </Button>
                </div>
              )}
            </div>
            {review ? (
              <>
                <div className="wb-presets">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setReview(null)
                      setProblem('')
                    }}
                  >
                    <ArrowLeft size={16} />
                    Edit pattern
                  </Button>
                  <Button variant="outline" onClick={() => suggest(priority)}>
                    <RefreshCw size={15} />
                    Rebuild
                  </Button>
                  <button className="wb-text wb-jump" onClick={() => document.getElementById('wb-budget')?.focus()}>
                    {drafts.length - totals.assigned} unassigned · Jump to totals
                  </button>
                </div>
                {(issue || problem) && <p role="alert">{issue || problem}</p>}
                <Assignments
                  data={data}
                  rows={review}
                  priority={priority}
                  change={(next) => {
                    setProblem('')
                    setReview(next)
                  }}
                />
              </>
            ) : (
              <>
                <div className="wb-matrix">
                  <div className="wb-line wb-dates">
                    <span>Role &amp; hours</span>
                    {week.map((d) => (
                      <span key={d}>
                        {dayLabel(d)}
                        <b>{dayNum(d)}</b>
                      </span>
                    ))}
                  </div>
                  {rows.map((r, i) => {
                    const Icon = r.start < 540 ? Sunrise : r.start < 720 ? Coffee : r.start < 1020 ? Sun : Moon
                    const label = positionName(r.positionId) + ' ' + shiftRange(r)
                    return (
                      <div key={i} className="wb-line wb-pattern" data-tone={i % 5}>
                        <button className="wb-role" aria-label={'Edit ' + label} onClick={() => setEditing(i)}>
                          <i>
                            <Icon size={18} />
                          </i>
                          <span>
                            <b>{positionName(r.positionId)}</b>
                            <small>{shiftRange(r)}</small>
                            {!!r.requiredSkills?.length && <small>{plural(r.requiredSkills.length, 'skill')}</small>}
                          </span>
                        </button>
                        {r.counts.map((n, j) => (
                          <label key={j} className="wb-slot" data-empty={!n}>
                            <small>{dayLabel(week[j])}</small>
                            <span>{n || '–'}</span>
                            <select
                              value={n}
                              aria-label={label + ' ' + fullDate(week[j])}
                              onChange={(e) =>
                                apply(
                                  rows.map((x, k) =>
                                    i !== k
                                      ? x
                                      : {
                                          ...x,
                                          counts: x.counts.map((v, d) => (d === j ? +e.target.value : v)),
                                        },
                                  ),
                                )
                              }
                            >
                              {Array.from({ length: 13 }, (_, v) => (
                                <option value={v} key={v}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    )
                  })}
                  <div className="wb-line wb-total">
                    <strong>New shifts</strong>
                    {byDay.map((d, i) => (
                      <b key={i}>{d.length}</b>
                    ))}
                  </div>
                </div>
                <div className="wb-head">
                  <Button
                    variant="outline"
                    disabled={rows.length >= maxPatterns}
                    onClick={() => setEditing(rows.length)}
                  >
                    <Plus size={17} />
                    Add shift pattern
                  </Button>
                  <button
                    className="wb-text"
                    onClick={() => apply(rows.map((r) => ({ ...r, counts: r.counts.map(() => 0) })))}
                  >
                    Clear counts
                  </button>
                </div>
                {(expanded.existing > 0 || expanded.past > 0) && (
                  <p className="wb-note">
                    {expanded.existing} already on the roster · {expanded.past} past starts skipped. Existing shifts
                    stay unchanged.
                  </p>
                )}
                {issue && <p role="alert">{issue}</p>}
              </>
            )}
          </section>
          {!review && (
            <section className="wb-card">
              <div className="wb-head">
                <h2>Pattern library</h2>
                <Button variant="outline" onClick={() => setImporting(true)}>
                  <CalendarDays size={16} />
                  From schedule
                </Button>
              </div>
              <p>Save patterns in this browser for other weeks and locations.</p>
              <div className="wb-library">
                {[{ name: 'Standard week', rows: defaultPatterns(POSITIONS) }, ...library].map((item, i) => (
                  <div key={item.name}>
                    <button onClick={() => apply(item.rows)}>
                      <CalendarDays size={20} />
                      <span>
                        <b>{item.name}</b>
                        <small>
                          {plural(item.rows.length, 'pattern')} ·{' '}
                          {plural(
                            item.rows.flatMap((r) => r.counts).reduce((a, b) => a + b, 0),
                            'shift',
                          )}
                        </small>
                      </span>
                    </button>
                    {!!i && (
                      <button aria-label={'Remove ' + item.name} onClick={() => setRemoving(item.name)}>
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {message && !saving && <p role="alert">{message}</p>}
            </section>
          )}
        </div>
        <aside className="wb-card wb-estimate">
          <div className="wb-forecast">
            <span>
              <CircleDollarSign size={18} />
              Added labour
            </span>
            <strong>{currency(totals.cost, { cents: true })}</strong>
            <p>
              {plural(drafts.length, 'new shift')} · {formatHours(totals.hours)} paid
            </p>
            <div className="wb-bars">
              {byDay.map((day, i) => (
                <div key={i} title={currency(weekTotals(day).cost)}>
                  <b>{day.length}</b>
                  <i style={{ height: day.length ? (day.length / peak) * 70 + '%' : '2px' }} />
                  <span>{dayLabel(week[i])}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="wb-settings">
            <label>
              Budget for new drafts
              <input
                id="wb-budget"
                type="number"
                min={0}
                step="0.01"
                placeholder="Optional · USD"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </label>
            {!!budget && (
              <p data-over={over}>
                {currency(Math.abs(+budget - totals.cost), { cents: true })} {over ? 'over budget' : 'remaining'}
              </p>
            )}
            {review ? (
              <>
                <h3>
                  <Users size={17} />
                  Proposed assignments
                </h3>
                <div className="wb-counts">
                  <div>
                    <b>{totals.assigned}</b>Assigned
                  </div>
                  <div>
                    <b>{drafts.length - totals.assigned}</b>Unassigned
                  </div>
                </div>
                <Button disabled={busy || !!issue} onClick={() => setConfirm(true)}>
                  Save drafts <ArrowRight size={17} />
                </Button>
                <p>Saving keeps shifts unpublished.</p>
              </>
            ) : (
              <>
                <label>
                  Suggest staff by
                  <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                    <option value="fit">Best fit</option>
                    <option value="hours">Fewest hours</option>
                  </select>
                </label>
                <Button
                  disabled={!drafts.length || !!issue}
                  onClick={() => {
                    suggest(priority)
                    window.scrollTo({ top: 0, behavior: 'instant' })
                  }}
                >
                  Review assignments <ArrowRight size={17} />
                </Button>
                <p>Estimates include all new shifts at base rates, even if unassigned.</p>
              </>
            )}
            <Link to={'/schedule?' + new URLSearchParams({ date: monday, location: locationId })}>
              View existing schedule
            </Link>
          </div>
        </aside>
      </div>
      {importing && (
        <SchedulePattern
          shifts={shifts}
          monday={monday}
          locationId={locationId}
          close={() => setImporting(false)}
          save={(next) => {
            setImporting(false)
            apply(next)
            window.scrollTo({ top: 0, behavior: 'instant' })
          }}
        />
      )}
      {editing !== null && <PatternEditor rows={rows} index={editing} save={apply} close={() => setEditing(null)} />}
      {removing && (
        <Modal open title="Remove saved pattern?" onClose={() => setRemoving(null)}>
          <div className="wb-form">
            <p>Remove “{removing}” from this browser? Your current plan and roster will stay unchanged.</p>
            <footer>
              <Button variant="ghost" onClick={() => setRemoving(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  store(library.filter((v) => v.name !== removing))
                  setRemoving(null)
                }}
              >
                Remove pattern
              </Button>
            </footer>
          </div>
        </Modal>
      )}
      {saving && (
        <Modal
          open
          title="Save staffing pattern"
          description="Reuse these roles, times and counts for another week or location in this workspace."
          onClose={() => setSaving(false)}
        >
          <form
            className="wb-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim()) return
              if (
                ['Standard week', ...library.map((t) => t.name)].some(
                  (n) => n.toLowerCase() === name.trim().toLowerCase(),
                )
              ) {
                setMessage('That name is already in use. Choose another.')
                return
              }
              if (store([{ name: name.trim(), rows }, ...library])) {
                setSaving(false)
                toast({ title: 'Pattern saved', kind: 'success' })
              }
            }}
          >
            <label>
              Pattern name
              <input
                autoFocus
                placeholder="Weekend brunch"
                maxLength={48}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {message && <p role="alert">{message}</p>}
            <footer>
              <Button type="button" variant="ghost" onClick={() => setSaving(false)}>
                Cancel
              </Button>
              <Button disabled={!name.trim()}>Save pattern</Button>
            </footer>
          </form>
        </Modal>
      )}
      {confirm && (
        <Modal
          open
          title="Add drafts to Schedule?"
          description={locationName(locationId) + ' · ' + weekRangeLabel(parseISO(monday))}
          onClose={() => {
            if (!busy) setConfirm(false)
          }}
        >
          <div className="wb-form">
            <h3>
              {plural(drafts.length, 'draft')} · {formatHours(totals.hours)} ·{' '}
              {currency(totals.cost, { cents: true })}
            </h3>
            <p>
              {totals.assigned} assigned · {drafts.length - totals.assigned} unassigned. Existing shifts stay
              unchanged. Review the full week in Schedule before publishing.
            </p>
            {over && (
              <p role="alert">{currency(totals.cost - Number(budget), { cents: true })} over your draft budget.</p>
            )}
            {issue && <p role="alert">{issue}</p>}
            <footer>
              <Button variant="ghost" disabled={busy} onClick={() => setConfirm(false)}>
                Back
              </Button>
              <Button disabled={busy || !!issue} onClick={submit}>
                <Check size={17} />
                {busy ? 'Saving…' : 'Confirm drafts'}
              </Button>
            </footer>
          </div>
        </Modal>
      )}
    </PageShell>
  )
}

function Assignments({
  data,
  rows,
  priority,
  change,
}: {
  data: WeekInput
  rows: ProposedShift[]
  priority: Priority
  change: (rows: ProposedShift[]) => void
}) {
  const [filter, setFilter] = useState(false)
  const index = builderIndex(data)
  const plan = rows.flatMap((shift) => (shift.employeeId ? [{ shift, employeeId: shift.employeeId }] : []))
  return (
    <div className="wb-review">
      <label>
        <input type="checkbox" checked={filter} onChange={(e) => setFilter(e.target.checked)} /> Only unassigned
      </label>
      {filter && plan.length === rows.length && <p>Every draft has a suggested teammate.</p>}
      {weekDates(parseISO(data.monday)).map((date) => {
        const day = rows.filter((row) => row.date === date && (!filter || !row.employeeId))
        return (
          day.length > 0 && (
            <section key={date}>
              <h3>{fullDate(date)}</h3>
              {day.map((row) => {
                const { people, blocked } = index.options(row, priority, plan)
                const person = getEmployee(row.employeeId)
                return (
                  <div className="wb-assignment" key={row.id}>
                    <div>
                      <b>{positionName(row.positionId)}</b>
                      <small>
                        {shiftRange(row)} · {row.breakMin || 0} min break
                      </small>
                      {row.requiredSkills.length > 0 && <small>{row.requiredSkills.join(', ')}</small>}
                      {!people.length && (
                        <small className="wb-reasons">
                          {blocked.size
                            ? Array.from(
                                blocked,
                                ([reason, count]) =>
                                  (reason === 'On leave' ? 'Time off' : reason) + ' (' + count + ')',
                              ).join(' · ')
                            : 'No team members in this role'}
                        </small>
                      )}
                    </div>
                    <label>
                      {person && <Avatar name={person.name} size="sm" />}
                      <select
                        aria-label={
                          positionName(row.positionId) + ' ' + shiftRange(row) + ' ' + date + ' #' + row.ordinal
                        }
                        value={row.employeeId ?? ''}
                        onChange={(e) =>
                          change(
                            rows.map((s) => (s.id !== row.id ? s : { ...s, employeeId: e.target.value || null })),
                          )
                        }
                      >
                        <option value="">{people.length ? 'Unassigned' : 'No eligible staff'}</option>
                        {row.employeeId && !people.some((p) => p.employee.id === row.employeeId) && (
                          <option disabled value={row.employeeId}>
                            {person?.name} · unavailable
                          </option>
                        )}
                        {people.map((p) => (
                          <option key={p.employee.id} value={p.employee.id}>
                            {p.employee.name} · {formatHours(p.after)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )
              })}
            </section>
          )
        )
      })}
    </div>
  )
}
