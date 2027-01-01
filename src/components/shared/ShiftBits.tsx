import { ChevronRight, Clock, MapPin, UserRoundPlus } from 'lucide-react'
import { cn, currency, formatHours, minutesToLabel } from '@/lib/utils'
import {
  departmentKey,
  getEmployee,
  locationName,
  locationShort,
  positionName,
  shiftHours,
  shiftPay,
} from '@/data/selectors'
import type { DeptKey, Shift } from '@/data/types'
import { Avatar, DeptDot } from '@/components/ui'

const DEPT_BG: Record<DeptKey, string> = {
  floor: 'bg-dept-floor/10 border-dept-floor',
  kitchen: 'bg-dept-kitchen/10 border-dept-kitchen',
  bar: 'bg-dept-bar/10 border-dept-bar',
  sales: 'bg-dept-sales/10 border-dept-sales',
  support: 'bg-dept-support/10 border-dept-support',
  management: 'bg-dept-management/10 border-dept-management',
}

export const deptBg = (dept: DeptKey) => DEPT_BG[dept]

/** Calendar shorthand retains the meridiem and overnight indicator. */
export function shiftRange(shift: Pick<Shift,'start' | 'end'>) {
  const short = (minute: number) => minutesToLabel(minute).replace(':00', '').replace(' ', '').toLowerCase()
  const days = Math.floor(shift.end / 1440)
  return `${short(shift.start)} – ${short(shift.end)}${days ? ` +${days}d` : ''}`
}

export function ShiftChip({ shift, onClick, compact, movable }: { shift: Shift; onClick?: () => void; compact?: boolean; movable?: boolean }) {
  const employee = getEmployee(shift.employeeId)
  const role = positionName(shift.positionId)
  const range = shiftRange(shift)
  const status = shift.status === 'draft' || shift.status === 'pending' || shift.status === 'swap' ? shift.status : null
  const label = employee?.name ?? (shift.status === 'open' ? 'Open shift' : 'Unassigned')
  const fullLabel = [label, role, range, locationName(shift.locationId), status].filter(Boolean).join(', ')
  const surname = employee?.name.split(/\s+/).slice(1).pop()
  const name = employee ? employee.firstName + (surname ? ' ' + surname[0] + '.' : '') : label

  return (
    <button
      onClick={onClick}
      title={fullLabel}
      aria-label={fullLabel}
      className={cn(
        'relative block w-full rounded-lg border-l-[3px] px-2.5 text-left text-sm leading-5 transition-shadow hover:ring-2 hover:ring-primary/35 focus-ring',
        compact ? 'py-1.5' : 'py-2.5',
        shift.status === 'open'
          ? 'border border-dashed border-primary/60 bg-card text-primary'
          : deptBg(departmentKey(shift.departmentId)),
      )}
    >
      <span className={cn('block truncate font-bold', movable && 'pr-4')}>{name}</span>
      <span className="block font-medium tracking-tight tabular">{range}</span>
      {!compact && <span className="mt-1 block truncate text-sm text-foreground/75">{role}</span>}
      {status && <span className="mt-1 block text-xs font-bold capitalize">{status}</span>}
    </button>
  )
}

/** The day view and the narrow week roster share the same chronological rows. */
export function AgendaShift({ shift, onClick, compact }: { shift: Shift; onClick: () => void; compact: boolean }) {
  const employee = getEmployee(shift.employeeId)
  const open = shift.status === 'open'
  const status = !['confirmed', 'published', 'open'].includes(shift.status) ? shift.status : ''
  return (
    <button
      onClick={onClick}
      className={cn(
        'grid w-full min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 text-left hover:bg-secondary/50 focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-primary md:grid-cols-[minmax(9rem,0.9fr)_minmax(11rem,1.2fr)_minmax(8rem,1fr)_auto] md:px-5',
        compact ? 'py-2' : 'py-4',
      )}
    >
      <span className="flex min-w-0 items-center gap-2.5 md:col-start-2 md:row-start-1">
        {!compact && (employee ? <Avatar name={employee.name} size="sm" /> : (
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-dashed border-primary/50 text-primary"><UserRoundPlus size={16} /></span>
        ))}
        <span className="min-w-0">
          <span className={cn('block truncate font-semibold', open && 'text-primary')}>{employee?.name ?? (open ? 'Open shift' : 'Unassigned')}</span>
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><DeptDot dept={departmentKey(shift.departmentId)} /><span className="truncate">{positionName(shift.positionId)}</span></span>
        </span>
      </span>
      <span className="col-start-1 row-start-2 flex flex-wrap items-center gap-x-2 text-sm md:row-start-1 md:block">
        <span className="font-semibold tabular md:text-[15px]">{shiftRange(shift)}</span>
        {!compact && <span className="block text-muted-foreground">{formatHours(shiftHours(shift))} paid</span>}
      </span>
      <span className="col-span-2 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground md:col-span-1 md:col-start-3 md:row-start-1">
        <MapPin size={15} className="shrink-0" /><span className="truncate">{locationName(shift.locationId)}</span>
      </span>
      <span className="col-start-2 row-span-2 row-start-1 flex items-center gap-1.5 self-start text-right md:col-start-4 md:row-span-1 md:self-center">
        <span><span className="block font-semibold tabular">{currency(shiftPay(shift))}</span>
          <span className={cn('block text-sm', status ? 'font-semibold capitalize text-primary' : 'text-muted-foreground')}>{status || 'est. pay'}</span>
        </span>
        <ChevronRight size={16} className="text-muted-foreground" aria-hidden />
      </span>
    </button>
  )
}

/** Rich list row for a shift (dashboard, schedule side panel, marketplace). */
export function ShiftListItem({
  shift,
  showPay,
  right,
  onClick,
}: {
  shift: Shift
  showPay?: boolean
  right?: React.ReactNode
  onClick?: () => void
}) {
  const dept = departmentKey(shift.departmentId)
  return (
    <div
      onClick={onClick}
      className={cn(
        'flex items-center gap-3 rounded-xl border border-border bg-card p-3 transition-colors',
        onClick && 'cursor-pointer hover:bg-secondary/50',
      )}
    >
      <div className={cn('flex h-10 w-1.5 shrink-0 rounded-full', `bg-dept-${dept}`)} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{positionName(shift.positionId)}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {minutesToLabel(shift.start)}–{minutesToLabel(shift.end)}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3" />
            {locationShort(shift.locationId)}
          </span>
          <span className="inline-flex items-center gap-1">
            <DeptDot dept={dept} /> {shiftHours(shift).toFixed(1)}h
          </span>
        </div>
      </div>
      {showPay && (
        <div className="text-right">
          <p className="text-sm font-bold tabular">{currency(shiftPay(shift))}</p>
          <p className="text-[10px] text-muted-foreground">est.</p>
        </div>
      )}
      {right}
    </div>
  )
}
