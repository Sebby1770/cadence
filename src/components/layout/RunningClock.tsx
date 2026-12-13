import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useNow } from '@/hooks/useNow'
import { activeEntry, duration, totals, type TimeEntry } from '@/lib/timeClock'
import { locationName } from '@/data/selectors'

function ShiftBar({ entry }: { entry: TimeEntry }) {
  const now = useNow(1000)
  const paused = useStore((s) => s.clock.onBreak)
  const saving = useStore((s) => s.clockSaving)
  const toggleBreak = useStore((s) => s.toggleBreak)
  const { worked, rest } = totals(entry, +now)
  return <div className="flex flex-wrap items-center justify-between gap-x-2 bg-[#10204b] px-3 py-1.5 text-sm font-semibold text-white sm:px-6 lg:px-8 xl:px-10">
    <Link to="/clock" className="flex min-h-10 min-w-0 items-center gap-2 hover:underline">
      <span className={paused ? 'text-amber-200' : 'text-emerald-200'}>{paused ? 'On break' : 'Working'}</span>
      <span className="tabular-nums">{duration(paused ? rest : worked)}</span>
      <span className="hidden max-w-64 truncate font-normal text-blue-100 sm:inline">{locationName(entry.locationId)}</span>
      <ChevronRight size={16} />
    </Link>
    <button className="min-h-10 rounded-lg border border-white/30 px-3 hover:bg-white/10 disabled:opacity-60"
      disabled={saving} onClick={() => void toggleBreak()}>{paused ? 'End break' : 'Take break'}</button>
  </div>
}

export function RunningClock() {
  const entry = useStore((s) => activeEntry(s.timeEntries, s.currentUserId))
  return entry ? <ShiftBar entry={entry} /> : null
}
