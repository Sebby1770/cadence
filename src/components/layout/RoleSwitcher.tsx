import { ChevronDown } from 'lucide-react'
import { useStore } from '@/store/useStore'
import type { Role } from '@/data/types'

export function RoleSwitcher() {
  const role = useStore((s) => s.role)
  const setRole = useStore((s) => s.setRole)
  return (
    <label className="relative flex min-h-8 w-fit max-w-full items-center text-xs text-muted-foreground hover:text-foreground">
      <select aria-label="View workspace as" value={role} onChange={(event) => setRole(event.target.value as Role)}
        className="h-8 max-w-full cursor-pointer appearance-none rounded-md bg-transparent pr-5 font-medium focus-ring">
        <option value="employee">Employee view</option>
        <option value="manager">Manager view</option>
        <option value="admin">Admin view</option>
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-0" />
    </label>
  )
}
