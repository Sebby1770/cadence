import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Check, CheckCircle2, Circle, Clock3, MapPin, UserRound } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { getEmployee, getLocation, getPosition, positionName, shiftHours, shiftPay } from '@/data/selectors'
import type { Shift } from '@/data/types'
import { fullDate } from '@/lib/dates'
import { currency, formatHours, minutesToLabel } from '@/lib/utils'
import { pickupIssue, reviewIssue } from '@/lib/pickup'
import { useNow } from '@/hooks/useNow'
import { Button, Modal } from '@/components/ui'

export function shiftTime(shift: Shift) {
  const days = Math.floor(shift.end / 1440)
  const nextDay = days > 0 ? ` (+${days}d)` : ''
  return `${minutesToLabel(shift.start)} – ${minutesToLabel(shift.end)}${nextDay}`
}

interface PickupDialogProps {
  shiftId: string
  reviewerFor?: string
  onClose: () => void
}

export function PickupDialog({ shiftId, reviewerFor, onClose }: PickupDialogProps) {
  const shifts = useStore((s) => s.shifts)
  const leaves = useStore((s) => s.leaves)
  const currentUserId = useStore((s) => s.currentUserId)
  const role = useStore((s) => s.role)
  const pickUpShift = useStore((s) => s.pickUpShift)
  const decidePickup = useStore((s) => s.decidePickup)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const now = useNow()
  const shift = shifts.find((s) => s.id === shiftId)

  if (!shift) {
    return (
      <Modal open onClose={onClose} title="Shift unavailable">
        <p className="p-5 text-sm text-muted-foreground">This shift is no longer on the roster.</p>
      </Modal>
    )
  }

  const reviewing = Boolean(reviewerFor && role !== 'employee')
  const pending = shift.status === 'pending'
  const requestedByMe = pending && shift.employeeId === currentUserId
  const validRequest = reviewing && pending && shift.employeeId === reviewerFor
  const employee = getEmployee(reviewing ? reviewerFor : currentUserId)
  const skills = new Set(employee?.skills.map((skill) => skill.trim().toLowerCase()))
  const location = getLocation(shift.locationId)
  const rate = getPosition(shift.positionId)?.rate
  const assignmentIssue = pickupIssue(shift, shifts, currentUserId, now, leaves)
  const approvalIssue = reviewerFor ? reviewIssue(shift, shifts, reviewerFor, true, now, leaves) : null
  const problem = reviewing ? approvalIssue : requestedByMe ? null : assignmentIssue

  const submit = async (approve?: boolean) => {
    if (busy) return
    setFailed(false)
    setBusy(true)
    try {
      const saved =
        approve === undefined
          ? await pickUpShift(shiftId)
          : await decidePickup(shiftId, reviewerFor!, approve)
      if (mounted.current) {
        if (saved && approve !== undefined) onClose()
        setFailed(!saved)
      }
    } catch {
      if (mounted.current) setFailed(true)
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={positionName(shift.positionId)} description={fullDate(shift.date)}>
      <div className="space-y-5 p-4 sm:p-6">
        <dl className="grid grid-cols-2 gap-3 rounded-xl border border-primary/15 bg-primary/[0.055] p-3 sm:gap-4 sm:p-4">
          <div>
            <dt className="text-sm font-semibold text-muted-foreground">Estimated pay</dt>
            <dd className="mt-1 text-[23px] font-bold leading-tight tracking-tight tabular sm:text-3xl">
              {currency(shiftPay(shift), { cents: true })}
            </dd>
          </div>
          <div className="border-l border-primary/20 pl-3 sm:pl-4">
            <dt className="text-sm font-semibold text-muted-foreground">Paid hours</dt>
            <dd className="mt-1 text-[23px] font-bold leading-tight tracking-tight tabular sm:text-3xl">
              {formatHours(shiftHours(shift))}
            </dd>
          </div>
        </dl>
        <div className="space-y-4 text-base">
          <div className="flex gap-3">
            <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div>
              <p className="font-bold tabular">{shiftTime(shift)}</p>
              <p className="text-sm text-muted-foreground">
                {rate != null && `${currency(rate, { cents: true })}/hr · `}
                {shift.breakMin ? `${shift.breakMin} min unpaid break` : 'No unpaid break'}
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div>
              <p className="font-semibold">{location?.name ?? 'Location unavailable'}</p>
              {location?.address && <p className="text-sm text-muted-foreground">{location.address}</p>}
            </div>
          </div>
          {reviewing && (
            <div className="flex items-center gap-3">
              <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
              <p>
                Requested by <strong>{employee?.name ?? 'Team member'}</strong>
              </p>
            </div>
          )}
        </div>
        {shift.requiredSkills.length > 0 && (
          <section>
            <h3 className="mb-2 text-base font-bold">Required skills</h3>
            <ul className="space-y-3 text-sm">
              {shift.requiredSkills.map((skill) => {
                const matched = skills.has(skill.trim().toLowerCase())
                const Icon = matched ? CheckCircle2 : Circle
                return (
                  <li key={skill} className="flex items-center gap-2">
                    <Icon
                      className={matched ? 'h-4 w-4 text-primary' : 'h-4 w-4 text-muted-foreground'}
                      aria-hidden
                    />
                    <span>{skill}</span>
                    <span className="ml-auto text-sm text-muted-foreground">
                      {matched ? 'On profile' : 'Unlisted'}
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
        {shift.note && <p className="rounded-lg bg-secondary p-3 text-sm">{shift.note}</p>}
        <div className="space-y-3 border-t border-border pt-4">
          {problem && (
            <p
              role="status"
              className="rounded-lg bg-amber-100 p-3 text-sm font-semibold text-amber-950 dark:bg-amber-950 dark:text-amber-200"
            >
              {problem}
            </p>
          )}
          {failed && !problem && (
            <p role="alert" className="text-sm text-danger">
              The change could not be saved. Check the shift details and try again.
            </p>
          )}
          {reviewing ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                className="h-11 text-sm font-semibold"
                variant="outline"
                disabled={busy || !validRequest}
                onClick={() => submit(false)}
              >
                Decline request
              </Button>
              <Button
                className="h-11 text-sm font-semibold"
                disabled={busy || !validRequest || Boolean(approvalIssue)}
                onClick={() => submit(true)}
              >
                <Check className="h-4 w-4" />
                {busy ? 'Saving…' : 'Approve request'}
              </Button>
            </div>
          ) : requestedByMe ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="inline-flex items-center gap-2 text-sm font-bold text-primary">
                <CalendarDays className="h-4 w-4" />
                Awaiting manager approval
              </p>
              <Button variant="secondary" onClick={onClose}>
                Done
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {!problem && (
                <p className="text-sm text-muted-foreground">A manager will review your request.</p>
              )}
              <Button
                className="ml-auto h-11 w-full text-sm font-semibold sm:w-auto"
                disabled={busy || Boolean(assignmentIssue)}
                onClick={() => submit()}
              >
                {busy ? 'Sending request…' : 'Request shift'}
              </Button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
