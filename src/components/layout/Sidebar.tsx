import { incomingCount } from '@/lib/exchange'
import { useNow } from '@/hooks/useNow'
import { NavLink } from 'react-router-dom'
import { useStore } from '@/store/useStore'
import { getEmployee } from '@/data/selectors'
import { cn } from '@/lib/utils'
import { Avatar } from '@/components/ui'
import { NAV, visibleFor } from './nav'
import { Brand } from './Brand'
import { RoleSwitcher } from './RoleSwitcher'
import { CompanySwitcher } from './CompanySwitcher'

export function WorkspaceNavigation({ onNavigate }: { onNavigate?: () => void }) {
  const role = useStore((s) => s.role)
  const me = getEmployee(useStore((s) => s.currentUserId))
  const now = useNow(60000)
  const requests = useStore((s) => incomingCount(s.swaps, s.shifts, s.currentUserId, now))
  const messages = useStore((s) => s.threads.reduce((a, t) => a + t.unread, 0))
  const counts = { requests, messages, notifications: 0 }

  return (
    <>
      <div className="relative z-10 px-4"><CompanySwitcher /></div>
      <nav aria-label="Workspace navigation" className="workspace-links min-h-0 flex-1 space-y-5 overflow-y-auto px-3.5 py-5">
        {NAV.map((group) => {
          // Profile and notifications have permanent shortcuts in the shell.
          const items = group.items.filter((item) => visibleFor(role, item)
            && item.to !== '/profile' && item.to !== '/notifications' && (item.to !== '/assistant' || onNavigate))
          if (!items.length) return null
          return (
            <div key={group.label}>
              <p className="px-3 pb-2 text-[0.72rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">{group.label}</p>
              {items.map((item) => {
                const count = item.badgeKey && counts[item.badgeKey]
                return (
                  <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={onNavigate}
                    className={({ isActive }) => cn(
                      'my-0.5 flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-ring',
                      isActive ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-secondary',
                    )}>
                    <item.icon size={19} strokeWidth={1.85} aria-hidden="true" />
                    <span className="flex-1">{item.label}</span>
                    {!!count && <span className="rounded-md bg-secondary px-1.5 text-xs font-semibold tabular text-secondary-foreground">{count}</span>}
                  </NavLink>
                )
              })}
            </div>
          )
        })}
      </nav>
      {me && <div className="flex shrink-0 items-center gap-3 border-t border-border px-5 py-3">
        <NavLink aria-label="My profile" to="/profile" onClick={onNavigate} className="rounded-full focus-ring">
          <Avatar name={me.name} />
        </NavLink>
        <div className="min-w-0 flex-1">
          <NavLink to="/profile" onClick={onNavigate} className="block truncate rounded text-sm font-semibold hover:underline focus-ring">
            {me.name}
          </NavLink>
          <RoleSwitcher />
        </div>
      </div>}
    </>
  )
}

export function Sidebar() {
  return (
    <aside id="workspace-sidebar" className="workspace-rail fixed inset-y-0 left-0 z-40 hidden w-[var(--rail-width)] flex-col lg:flex">
      <div className="flex h-20 shrink-0 items-center px-6"><Brand /></div>
      <WorkspaceNavigation />
    </aside>
  )
}
