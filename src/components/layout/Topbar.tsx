import { Link, useLocation } from 'react-router-dom'
import { Search, Bell, Sun, Moon, ChevronRight, Menu } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useTheme } from '@/lib/theme'
import { ALL_ITEMS } from './nav'
import { Brand } from './Brand'

export function Topbar({ onOpenCommand, onOpenMenu }: { onOpenCommand: () => void; onOpenMenu: () => void }) {
  const { theme, toggle } = useTheme()
  const { pathname } = useLocation()
  const page = ALL_ITEMS.find((item) => item.to === pathname)?.label ?? 'Page'
  const unread = useStore((s) => s.notifications.filter((n) => !n.read).length)
  const live = useStore((s) => s.backend === 'supabase')
  const iconButton = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-ring'

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur lg:px-8 xl:px-10">
      <button onClick={onOpenMenu} className={iconButton + ' lg:hidden'} aria-label="Open navigation"><Menu size={20} /></button>
      <div className="lg:hidden"><Brand /></div>
      <div className="hidden items-center gap-2 text-[13px] lg:flex">
        <span className="text-muted-foreground">Workspace</span><ChevronRight size={13} className="text-muted-foreground" />
        <span className="font-semibold">{page}</span>
      </div>
      <button onClick={onOpenCommand} aria-label="Search workspace"
        className="ml-auto flex h-9 items-center gap-2 rounded-lg px-2 text-[13px] text-muted-foreground hover:bg-secondary focus-ring sm:w-48 sm:border sm:border-border sm:bg-card sm:px-3">
        <Search size={16} /><span className="hidden sm:inline">Search workspace</span>
        <kbd className="ml-auto hidden rounded border border-border px-1 text-[10px] sm:inline">⌘K</kbd>
      </button>
      <span title={live ? 'Connected to Supabase' : 'Demo data saved in this browser tab'} className="mx-1 hidden items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground md:inline-flex">
        <span className={'h-1.5 w-1.5 rounded-full ' + (live ? 'bg-success' : 'bg-amber-600')} />{live ? 'Connected' : 'Demo'}
      </span>
      <button onClick={toggle} className={iconButton} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <Link to="/notifications" className={iconButton + ' relative'} aria-label={`Notifications, ${unread} unread`}>
        <Bell size={18} />{unread > 0 && <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-amber-600 ring-2 ring-background" />}
      </Link>
    </header>
  )
}
