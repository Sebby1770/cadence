import {
  LayoutDashboard,
  CalendarDays,
  CalendarRange,
  WandSparkles,
  Store,
  Users,
  ContactRound,
  MapPin,
  MessagesSquare,
  CalendarClock,
  Plane,
  Timer,
  Bell,
  User,
  BarChart3,
  Shield,
  Sparkles,
  Repeat2,
  History,
  type LucideIcon,
} from 'lucide-react'
import type { Role } from '@/data/types'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  roles?: Role[]
  /** Show in the mobile bottom bar. */
  bottom?: boolean
  badgeKey?: 'notifications' | 'requests' | 'messages'
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const NAV: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, bottom: true },
      { to: '/schedule', label: 'Schedule', icon: CalendarDays, bottom: true },
      { to: '/builder', label: 'Week builder', icon: CalendarRange, roles: ['manager', 'admin'] },
      { to: '/planner', label: 'Coverage planner', icon: WandSparkles, roles: ['manager', 'admin'] },
      { to: '/marketplace', label: 'Marketplace', icon: Store, bottom: true },
      { to: '/swaps', label: 'Shift swaps', icon: Repeat2, badgeKey: 'requests' },
      { to: '/whos-working', label: "Who's working", icon: Users },
    ],
  },
  {
    label: 'Team',
    items: [
      { to: '/team', label: 'Team directory', icon: ContactRound },
      { to: '/locations', label: 'Locations', icon: MapPin },
      { to: '/messages', label: 'Messages', icon: MessagesSquare, bottom: true, badgeKey: 'messages' },
    ],
  },
  {
    label: 'Personal',
    items: [
      { to: '/availability', label: 'Availability', icon: CalendarClock },
      { to: '/leave', label: 'Time off', icon: Plane },
      { to: '/clock', label: 'Time clock', icon: Timer },
      { to: '/notifications', label: 'Notifications', icon: Bell, badgeKey: 'notifications' },
      { to: '/profile', label: 'Profile', icon: User, bottom: true },
    ],
  },
  {
    label: 'Manage',
    items: [
      { to: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['manager', 'admin'] },
      { to: '/activity', label: 'Activity log', icon: History, roles: ['manager', 'admin'] },
      { to: '/admin', label: 'Admin', icon: Shield, roles: ['admin'] },
    ],
  },
  {
    label: 'Assist',
    items: [{ to: '/assistant', label: 'AI Assistant', icon: Sparkles }],
  },
]

export const ALL_ITEMS: NavItem[] = NAV.flatMap((g) => g.items)

export const BOTTOM_ITEMS: NavItem[] = ALL_ITEMS.filter((i) => i.bottom)

export function visibleFor(role: Role, item: NavItem) {
  return !item.roles || item.roles.includes(role)
}
