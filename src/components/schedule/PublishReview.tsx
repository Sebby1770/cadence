import { AlertTriangle, ChevronRight, Send } from 'lucide-react'
import { getEmployee, locationName, positionName, shiftHours, shiftPay } from '@/data/selectors'
import type { Shift } from '@/data/types'
import { draftIssue } from '@/lib/shiftDraft'
import { currency, formatHours, plural } from '@/lib/utils'
import { shortDate } from '@/lib/dates'
import { useStore } from '@/store/useStore'
import { Button, Modal } from '@/components/ui'
import { shiftRange } from '@/components/shared/ShiftBits'

export function PublishReview({ drafts, range, saving, onEdit, onPublish, onClose }: {
  drafts: Shift[]; range: string; saving: boolean; onEdit: (shift: Shift) => void; onPublish: () => void; onClose: () => void
}) {
  const shifts = useStore((s) => s.shifts)
  const leaves = useStore((s) => s.leaves)
  const rows = drafts.map((s) => ({ s, issue: draftIssue(s, shifts, leaves) }))
    .sort((a, b) => Number(!!b.issue) - Number(!!a.issue) || a.s.date.localeCompare(b.s.date) || a.s.start - b.s.start)
  const blocked = rows.some((r) => r.issue)
  const assigned = drafts.filter((s) => s.employeeId).length
  return <Modal open title="Review week" description={range} onClose={() => { if (!saving) onClose() }} className="sm:max-w-xl">
    <div className="space-y-2 p-5">
      <p className="font-semibold">{assigned} assigned · {drafts.length - assigned} to marketplace</p>
      <p className="text-sm text-muted-foreground">{formatHours(drafts.reduce((n,s) => n + shiftHours(s), 0))} paid · {currency(drafts.reduce((n,s) => n + shiftPay(s), 0))} estimated cost if filled</p>
      <p className="text-sm">Publishing shares all drafts for this week, including shifts hidden by filters. Select any draft to edit it first.</p>
    </div>
    {rows.map(({ s, issue }) => <button key={s.id} disabled={saving} onClick={() => onEdit(s)}
      className="flex w-full items-center gap-3 border-t px-5 py-3 text-left text-sm hover:bg-muted focus-ring">
      <span className="min-w-0 flex-1">
        <strong className="block">{shortDate(s.date)} · {shiftRange(s)} · {getEmployee(s.employeeId)?.name ?? 'Open shift'}</strong>
        <span className="text-muted-foreground">{positionName(s.positionId)} · {locationName(s.locationId)}</span>
        {issue && <span className="mt-1 flex items-center gap-1 text-danger"><AlertTriangle size={16} /> {issue}</span>}
      </span>
      <ChevronRight size={17} />
    </button>)}
    <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t bg-card p-4">
      {blocked && <p role="alert" className="text-sm text-danger">Resolve conflicts before publishing.</p>}
      <Button variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button>
      <Button disabled={blocked || saving || !rows.length} onClick={onPublish}><Send size={16} />{saving ? 'Publishing…' : 'Publish ' + plural(rows.length, 'shift')}</Button>
    </div>
  </Modal>
}
