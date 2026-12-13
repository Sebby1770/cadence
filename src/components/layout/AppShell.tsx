import { Suspense, useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { PageBoundary } from './PageBoundary'
import { Sidebar, WorkspaceNavigation } from './Sidebar'
import { RunningClock } from './RunningClock'
import { Topbar } from './Topbar'
import { BottomNav } from './BottomNav'
import { CommandPalette } from './CommandPalette'
import { Button, Modal, Toaster, Skeleton } from '@/components/ui'
import { useStore } from '@/store/useStore'
import { ALL_ITEMS, visibleFor } from './nav'

function PageFallback() {
  return <div aria-label="Loading workspace" aria-busy="true" className="mx-auto w-full max-w-[1400px] space-y-6">
    <Skeleton className="h-10 w-64" /><Skeleton className="h-72" />
  </div>
}

export function AppShell() {
  const [cmdOpen, setCmdOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const { pathname } = useLocation()
  const hydrate = useStore((s) => s.hydrate)
  const stopRealtime = useStore((s) => s.stopRealtime)
  const activeCompanyId = useStore((s) => s.activeCompanyId)
  const hydrated = useStore((s) => s.hydrated)
  const loadError = useStore((s) => s.loadError)
  const role = useStore((s) => s.role)
  const page = ALL_ITEMS.find((item) => item.to === pathname)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        setCmdOpen((o) => !o)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    void hydrate()
    return stopRealtime
  }, [hydrate, stopRealtime])

  useEffect(() => {
    document.title = (ALL_ITEMS.find((item) => item.to === pathname)?.label ?? 'Page') + ' · Cadence'
    window.scrollTo({ top: 0, behavior: 'instant' })
    setMenuOpen(false)
  }, [pathname])

  if (!hydrated) return <main className="mx-auto max-w-3xl px-5 py-20">
    {loadError ? <section role="alert" className="card-base space-y-3 p-6">
      <h1 className="font-display text-3xl">Workspace unavailable</h1>
      <p className="text-muted-foreground">{loadError}</p>
      <Button onClick={() => void hydrate()}>Try again</Button>
    </section> : <PageFallback />}
  </main>

  return (
    <div className="min-h-screen bg-background">
      <a href="#main-content" className="sr-only z-50 rounded-lg bg-card p-3 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      {sidebarOpen && <Sidebar />}
      <div className={sidebarOpen ? 'min-w-0 lg:pl-[var(--rail-width)]' : 'min-w-0'}>
        <Topbar
          onOpenCommand={() => setCmdOpen(true)} onOpenMenu={() => setMenuOpen(true)}
          sidebarOpen={sidebarOpen} onToggleSidebar={() => setSidebarOpen((open) => !open)}
        />
        {pathname !== '/clock' && <RunningClock />}
        <main id="main-content" tabIndex={-1} className="min-w-0 px-4 pb-28 pt-6 outline-none sm:px-6 lg:px-8 lg:pb-12 lg:pt-8 xl:px-10">
          <PageBoundary key={activeCompanyId + pathname}>
            <Suspense fallback={<PageFallback />}>
              {page && !visibleFor(role, page) ? <Navigate to="/" replace /> : <Outlet />}
            </Suspense>
          </PageBoundary>
        </main>
      </div>
      <BottomNav />
      <Modal open={menuOpen} onClose={() => setMenuOpen(false)} title="Workspace menu">
        <div className="flex max-h-[68dvh] flex-col pt-3"><WorkspaceNavigation onNavigate={() => setMenuOpen(false)} /></div>
      </Modal>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <Toaster />
    </div>
  )
}
