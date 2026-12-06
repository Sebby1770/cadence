import { ChevronRight } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useStore } from '@/store/useStore'
import { getEmployee, positionName } from '@/data/selectors'
import { cn } from '@/lib/utils'
import { Avatar } from '@/components/ui'
import { NAV, visibleFor } from './nav'
import { Brand } from './Brand'
import { RoleSwitcher } from './RoleSwitcher'
import { CompanySwitcher } from './CompanySwitcher'

export function WorkspaceNavigation({ onNavigate }: { onNavigate?: () => void }) {
  const role = useStore((s) => s.role)
  const me = getEmployee(useStore((s) => s.currentUserId))
  const notifications = useStore((s) => s.notifications.filter((n) => !n.read).length)
  const requests = useStore((s) => s.swaps.filter((x) => x.status === 'pending').length)
  const messages = useStore((s) => s.threads.reduce((a, t) => a + t.unread, 0))
  const counts = { notifications, requests, messages }

  return (
    <>
      <div className="relative z-10 px-3 pb-2"><CompanySwitcher /></div>
      <nav aria-label="Workspace navigation" className="no-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-4 pt-3">
        {NAV.map((group) => {
          const items = group.items.filter((item) => visibleFor(role, item))
          if (!items.length) return null
          return (
            <div key={group.label}>
              <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{group.label}</p>
              {items.map((item) => {
                const count = item.badgeKey && counts[item.badgeKey]
                return (
                  <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={onNavigate}
                    className={({ isActive }) => cn(
                      'flex items-center gap-2.5 rounded-lg px-3 py-[7px] text-[13px] font-medium focus-ring',
                      isActive ? 'bg-accent font-bold text-accent-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                    )}>
                    <item.icon size={17} strokeWidth={1.7} aria-hidden="true" />
                    <span className="flex-1">{item.label}</span>
                    {!!count && <span className="rounded-md bg-secondary px-1.5 text-[10px] font-semibold tabular text-secondary-foreground">{count}</span>}
                  </NavLink>
                )
              })}
            </div>
          )
        })}
      </nav>
      <div className="shrink-0 border-t border-border px-3 py-3">
        <RoleSwitcher />
        {me && <NavLink to="/profile" onClick={onNavigate} className="mt-2 flex items-center gap-2.5 rounded-lg p-1.5 hover:bg-secondary focus-ring">
          <Avatar name={me.name} size="sm" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[13px] font-semibold">{me.name}</p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{positionName(me.positionId)}</p>
          </div>
          <ChevronRight size={14} className="text-muted-foreground" />
        </NavLink>}
      </div>
    </>
  )
}

export function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[236px] flex-col border-r border-border bg-card lg:flex">
      <div className="flex h-[74px] shrink-0 items-center px-6"><Brand /></div>
      <WorkspaceNavigation />
    </aside>
  )
}
