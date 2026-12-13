import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, CornerDownLeft } from 'lucide-react'
import { EMPLOYEES, LOCATIONS } from '@/data/mock'
import { positionName } from '@/data/selectors'
import { useStore } from '@/store/useStore'
import { cn } from '@/lib/utils'
import { Avatar, Modal } from '@/components/ui'
import { ALL_ITEMS, visibleFor } from './nav'

interface Cmd {
  id: string
  label: string
  hint?: string
  section: string
  to: string
  icon?: React.ReactNode
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const role = useStore((s) => s.role)
  const activeCompanyId = useStore((s) => s.activeCompanyId)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const commands = useMemo<Cmd[]>(() => {
    const nav = ALL_ITEMS.filter((i) => visibleFor(role, i)).map((i) => ({
      id: `nav-${i.to}`,
      label: i.label,
      section: 'Navigate',
      to: i.to,
      icon: <i.icon className="h-4 w-4" />,
    }))
    const people = EMPLOYEES.map((e) => ({
      id: `emp-${e.id}`,
      label: e.name,
      hint: positionName(e.positionId),
      section: 'People',
      to: `/team?focus=${e.id}`,
      icon: <Avatar src={e.avatar} name={e.name} size="xs" />,
    }))
    const places = LOCATIONS.map((l) => ({
      id: `loc-${l.id}`,
      label: l.name,
      hint: l.region,
      section: 'Locations',
      to: `/locations?focus=${l.id}`,
    }))
    return [...nav, ...people, ...places]
  }, [role, activeCompanyId])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    return commands.filter((c) => (c.label + ' ' + (c.hint ?? '')).toLowerCase().includes(q))
  }, [commands, query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
    }
  }, [open])

  useEffect(() => {
    if (open && inputRef.current === document.activeElement) {
      document.getElementById('command-option-' + active)?.scrollIntoView({ block: 'nearest' })
    }
  }, [active, open])

  function select(command: Cmd) {
    onClose()
    navigate(command.to)
  }

  const grouped = useMemo(() => {
    const map = new Map<string, Cmd[]>()
    filtered.forEach((c) => {
      if (!map.has(c.section)) map.set(c.section, [])
      map.get(c.section)!.push(c)
    })
    return [...map.entries()]
  }, [filtered])

  let flatIndex = -1

  return (
    <Modal open={open} onClose={onClose} hideClose label="Search workspace" className="sm:max-w-xl">
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search className="h-4.5 w-4.5 text-muted-foreground" />
        <input
          autoFocus ref={inputRef}
          value={query} role="combobox" aria-label="Search pages, people, and locations"
          aria-expanded aria-controls="command-results" aria-autocomplete="list"
          aria-activedescendant={filtered[active] ? 'command-option-' + active : undefined}
          onChange={(e) => { setQuery(e.target.value); setActive(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const step = e.key === 'ArrowDown' ? 1 : -1
              setActive((i) => Math.max(0, Math.min(filtered.length - 1, i + step)))
            } else if (e.key === 'Enter' && filtered[active]) {
              e.preventDefault()
              select(filtered[active])
            }
          }}
          placeholder="Search pages, people, and locations…"
          className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
        />
        <kbd className="rounded-md border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          esc
        </kbd>
      </div>
      <div id="command-results" role="listbox" aria-label="Workspace results" className="max-h-[52vh] overflow-y-auto p-2">
        {grouped.length === 0 && (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">No results for “{query}”.</p>
        )}
        {grouped.map(([section, items]) => (
          <div key={section} role="group" aria-label={section} className="mb-1">
            <p className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">
              {section}
            </p>
            {items.map((c) => {
              flatIndex++
              const idx = flatIndex
              return (
                <button
                  key={c.id} id={'command-option-' + idx} role="option" aria-selected={active === idx} tabIndex={-1}
                  onMouseEnter={() => setActive(idx)}
                  onClick={() => select(c)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm',
                    idx === active ? 'bg-secondary' : 'hover:bg-secondary/60',
                  )}
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
                    {c.icon ?? <Search className="h-3.5 w-3.5" />}
                  </span>
                  <span className="flex-1 font-medium">{c.label}</span>
                  {c.hint && <span className="text-xs text-muted-foreground">{c.hint}</span>}
                  {idx === active && <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground" />}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </Modal>
  )
}
