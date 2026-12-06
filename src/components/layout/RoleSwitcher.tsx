import { useStore } from '@/store/useStore'
import type { Role } from '@/data/types'
import { cn } from '@/lib/utils'

const ROLES: { value: Role; label: string }[] = [
  { value: 'employee', label: 'Employee' },
  { value: 'manager', label: 'Manager' },
  { value: 'admin', label: 'Admin' },
]

export function RoleSwitcher() {
  const role = useStore((s) => s.role)
  const setRole = useStore((s) => s.setRole)
  return (
    <div>
      <p className="mb-1.5 px-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70">
        Viewing as
      </p>
      <div className="flex items-center gap-1 rounded-xl border border-border bg-secondary/50 p-1">
        {ROLES.map((r) => {
          const active = r.value === role
          return (
            <button
              key={r.value}
              aria-pressed={active}
              onClick={() => setRole(r.value)}
              className={cn(
                'flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11.5px] font-medium transition-colors',
                active ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground',
              )}
              title={`View as ${r.label}`}
            >
              {r.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
