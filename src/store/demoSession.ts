import type { OperationalData } from '@/data/remote'
import type { AuditEntry, Company, ReferenceData } from '@/data/types'
import type { ClockState } from '@/lib/timeClock'

export interface DemoWorkspace extends OperationalData {
  company: Company
  reference: ReferenceData
  audit: AuditEntry[]
  clock: ClockState
}

interface DemoSession {
  activeId: string
  workspaces: Record<string, DemoWorkspace>
}

const key = 'cadence-demo-session-v1'
const emptySession = (): DemoSession => ({ activeId: 'c-demo', workspaces: {} })

function readSession(): DemoSession {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return emptySession()
    const saved = JSON.parse(raw) as DemoSession
    if (typeof saved.activeId !== 'string' || !saved.workspaces) return emptySession()
    return saved
  } catch {
    return emptySession()
  }
}

export const demoSession = readSession()

export function saveDemoWorkspace(workspace: DemoWorkspace, requireStorage = false) {
  const activeId = workspace.company.id
  const workspaces = { ...demoSession.workspaces, [activeId]: workspace }
  try {
    sessionStorage.setItem(key, JSON.stringify({ activeId, workspaces }))
  } catch (error) {
    if (requireStorage) throw error
    // The current tab can still switch workspaces if browser storage is unavailable.
  }
  demoSession.activeId = activeId
  demoSession.workspaces = workspaces
}
