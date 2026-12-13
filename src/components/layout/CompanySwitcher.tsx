import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronsUpDown, Coffee, Plus, LogIn, Check, ArrowRight, Copy } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { isSupabaseEnabled } from '@/lib/supabase'
import { Button, Modal } from '@/components/ui'

function CompanyGlyph({ name, accent, size = 32 }: { name: string; accent: string; size?: number }) {
  const letter = name.trim()[0]?.toUpperCase() ?? 'C'
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-lg font-bold text-white"
      style={{ width: size, height: size, background: `hsl(${accent})`, fontSize: size * 0.42 }}
    >
      {letter}
    </span>
  )
}

export function CompanySwitcher() {
  const companies = useStore((s) => s.companies)
  const activeId = useStore((s) => s.activeCompanyId)
  const switchCompany = useStore((s) => s.switchCompany)
  const [open, setOpen] = useState(false)
  const [modal, setModal] = useState<'create' | 'join' | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  const active = companies.find((c) => c.id === activeId) ?? companies[0]

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); ref.current?.querySelector('button')?.focus() }
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        aria-expanded={open}
        title={active?.name}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-secondary/60 px-2.5 py-2.5 text-left transition-colors hover:bg-secondary focus-ring"
      >
        {active?.id === 'c-demo' ? (
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#ffdbb1] text-[#774121]"><Coffee size={19} /></span>
        ) : active && <CompanyGlyph name={active.name} accent={active.accent} />}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[0.875rem] font-semibold leading-tight">{active?.name ?? 'Select workspace'}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{isSupabaseEnabled ? 'Connected workspace' : 'Demo workspace'}</p>
        </div>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-border bg-popover p-1.5 shadow-elevated"
          >
            <p className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70">Workspaces</p>
            <div className="max-h-56 space-y-0.5 overflow-y-auto">
              {companies.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setOpen(false)
                    if (c.id !== activeId) switchCompany(c.id)
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-secondary"
                >
                  <CompanyGlyph name={c.name} accent={c.accent} size={26} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{c.name}</span>
                  {c.id === activeId && <Check className="h-4 w-4 text-primary" />}
                </button>
              ))}
            </div>
            {active?.joinCode && <button
              className="mt-1 flex w-full items-center justify-between rounded-lg bg-secondary px-2 py-2 text-left text-xs focus-ring"
              aria-label={`Copy invite code ${active.joinCode}`}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(active.joinCode)
                  useStore.getState().addToast({ title: 'Invite code copied', kind: 'success' })
                } catch {
                  useStore.getState().addToast({ title: `Invite code: ${active.joinCode}`, kind: 'info' })
                }
              }}>
              Invite code <strong className="ml-auto mr-2 font-mono">{active.joinCode}</strong><Copy size={13} />
            </button>}
            <div className="my-1.5 h-px bg-border" />
            <button
              onClick={() => { setOpen(false); setModal('create') }}
              className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-[13px] font-medium transition-colors hover:bg-secondary"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/12 text-primary"><Plus className="h-4 w-4" /></span>
              Create a workspace
            </button>
            <button
              onClick={() => { setOpen(false); setModal('join') }}
              className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-[13px] font-medium transition-colors hover:bg-secondary"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-secondary text-muted-foreground"><LogIn className="h-4 w-4" /></span>
              Join with a code
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <CreateModal open={modal === 'create'} onClose={() => setModal(null)} />
      <JoinModal open={modal === 'join'} onClose={() => setModal(null)} />
    </div>
  )
}

function CreateModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const createCompany = useStore((s) => s.createCompany)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (open) setError('') }, [open])

  const submit = async () => {
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    const company = await createCompany(name.trim())
    setBusy(false)
    if (!company) {
      setError('Couldn’t create the workspace. Check your connection and try again.')
      return
    }
    setName('')
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title="Create a workspace" description="Start with a sample team and schedule.">
      <div className="space-y-4 p-5">
        <div>
          <label htmlFor="new-company-name" className="mb-1.5 block text-[13px] font-medium">Company name</label>
          <input
            id="new-company-name" autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="e.g. Northside Bakery"
            className="h-11 w-full rounded-xl border border-input bg-card px-3.5 text-sm outline-none focus-ring"
          />
        </div>
        <div className="rounded-xl bg-secondary/40 p-3 text-[13px] text-muted-foreground">
          {isSupabaseEnabled ? 'The invite code opens this workspace for anyone using the connected demo.' : 'This demo workspace and its roster will be saved in this tab.'}
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create workspace'} <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function JoinModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const joinCompany = useStore((s) => s.joinCompany)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (open) setError('') }, [open])

  const submit = async () => {
    if (busy || !code.trim()) return
    setBusy(true)
    setError('')
    const c = await joinCompany(code.trim())
    setBusy(false)
    if (c) {
      setCode('')
      onClose()
    } else {
      setError('Couldn’t join this workspace. Check the invite code and try again.')
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Join a workspace" description={isSupabaseEnabled ? 'Enter the invite code your manager shared.' : 'Enter a code for a demo workspace saved in this tab.'}>
      <div className="space-y-4 p-5">
        <div>
          <label htmlFor="join-invite-code" className="mb-1.5 block text-[13px] font-medium">Invite code</label>
          <input
            id="join-invite-code" autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="e.g. DEMO24"
            maxLength={8}
            className="h-11 w-full rounded-xl border border-input bg-card px-3.5 font-mono text-sm tracking-widest outline-none focus-ring"
          />
          <p className="mt-1.5 text-[12px] text-muted-foreground">Try <span className="font-mono font-semibold">DEMO24</span> for the demo company.</p>
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !code.trim()}>{busy ? 'Joining…' : 'Join'}</Button>
        </div>
      </div>
    </Modal>
  )
}
