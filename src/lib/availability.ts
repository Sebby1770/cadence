import { isMatch } from 'date-fns'
import type { Availability, Location } from '@/data/types'
import { iso } from './dates'

export function validDayOff(date: string, today: string, existing: string[] = []) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && isMatch(date, 'yyyy-MM-dd') && (date >= today || existing.includes(date))
}

export function availabilityIssue(value: Availability, locations: Location[], previous: Availability): string | null {
  const { min, max, preferred, windows, unavailableDates, vacationMode, preferredLocationIds } = value
  if (![min, preferred, max].every((n) => Number.isFinite(n) && n >= 0 && n <= 168)) {
    return 'Enter weekly hours between 0 and 168.'
  }
  if (preferred < min || preferred > max) return 'Preferred hours must fall between your minimum and maximum.'
  if (!windows || Array.isArray(windows) || typeof windows !== 'object' || typeof vacationMode !== 'boolean') {
    return 'Check your weekly availability.'
  }
  for (const [day, window] of Object.entries(windows)) {
    if (!/^[0-6]$/.test(day)) return 'Check the days in your weekly availability.'
    if (window === null) continue
    if (!Array.isArray(window) || window.length !== 2 || !window.every(Number.isInteger) ||
      window[0] < 0 || window[1] > 1440 || window[1] - window[0] < 60) {
      return 'Each available day needs at least one hour between the start and end times.'
    }
  }
  const today = iso(new Date())
  if (!Array.isArray(unavailableDates) || new Set(unavailableDates).size !== unavailableDates.length ||
    unavailableDates.some((date) => !validDayOff(date, today, previous.unavailableDates))) {
    return 'Choose a valid date from today onward and add it only once.'
  }
  if (!Array.isArray(preferredLocationIds) || new Set(preferredLocationIds).size !== preferredLocationIds.length ||
    preferredLocationIds.some((id) => !locations.some((location) => location.id === id))) {
    return 'Choose preferred locations from this workspace.'
  }
  return null
}
