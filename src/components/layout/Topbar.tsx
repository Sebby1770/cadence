import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Search, Bell, Sun, Moon, Menu, PanelLeft, Sparkles, ALargeSmall } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useTheme } from '@/lib/theme'
import { ALL_ITEMS } from './nav'
import { Brand } from './Brand'

interface TopbarProps {
  onOpenCommand: () => void
  onOpenMenu: () => void
  onToggleSidebar: () => void
  sidebarOpen: boolean
}

export function Topbar({ onOpenCommand, onOpenMenu, onToggleSidebar, sidebarOpen }: TopbarProps) {
  const { theme, toggle } = useTheme()
  const { pathname } = useLocation()
  const page = ALL_ITEMS.find((item) => item.to === pathname)?.label
  const unread = useStore((s) => s.notifications.filter((n) => !n.read).length)
  const [largeText, setLargeText] = useState(() => document.documentElement.hasAttribute('data-large-text'))
  function toggleSize() {
    document.documentElement.toggleAttribute('data-large-text', !largeText)
    setLargeText(!largeText)
    try { localStorage.setItem('cadence-large-text', String(!largeText)) } catch { /* session only */ }
  }
  const iconButton = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-ring'
  const sizeLabel = largeText ? 'Use standard text' : 'Enlarge text'

  return (
    <header className="sticky top-0 z-30 flex min-h-16 items-center gap-0.5 border-b border-border bg-card px-2 sm:gap-2 sm:px-5 lg:min-h-[72px] lg:px-7 xl:px-9">
      <button onClick={onOpenMenu} className={iconButton + ' lg:hidden'} aria-label="Open navigation"><Menu size={21} /></button>
      <div className="mr-auto flex lg:hidden"><Brand /></div>
      <button onClick={onToggleSidebar} title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'} aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
        aria-expanded={sidebarOpen} aria-controls="workspace-sidebar" className={iconButton + ' hidden lg:flex'}>
        <PanelLeft size={20} />
      </button>
      <span className="ml-1 mr-auto hidden truncate border-l border-border pl-5 text-base font-semibold lg:block">{page}</span>
      <button onClick={onOpenCommand} aria-label="Search workspace"
        className="flex h-10 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground hover:bg-secondary focus-ring md:w-[21vw] lg:w-10 lg:justify-center lg:px-0 xl:justify-start xl:px-3 xl:w-[min(24vw,320px)] md:border md:border-border md:bg-background md:px-3">
        <Search size={18} /><span className="hidden md:inline lg:hidden xl:inline">Search<span className="hidden xl:inline"> workspace</span></span>
        <kbd className="ml-auto hidden rounded-md border border-border bg-card px-1.5 text-xs md:inline lg:hidden xl:inline">⌘K</kbd>
      </button>
      <Link to="/assistant" className="hidden h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-accent px-3 text-sm font-semibold text-accent-foreground hover:brightness-95 focus-ring md:inline-flex">
        <Sparkles size={17} /> Ask Cadence
      </Link>
      <button onClick={toggleSize} className={iconButton + ' aria-pressed:bg-accent aria-pressed:text-accent-foreground'} title={sizeLabel} aria-label={sizeLabel} aria-pressed={largeText}>
        <ALargeSmall size={22} />
      </button>
      <button onClick={toggle} className={iconButton} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
        {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
      </button>
      <Link to="/notifications" className={iconButton + ' relative'} aria-label={`Notifications, ${unread} unread`}>
        <Bell size={20} />{unread > 0 && <span className="absolute right-2 top-1.5 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-card" />}
      </Link>
    </header>
  )
}
