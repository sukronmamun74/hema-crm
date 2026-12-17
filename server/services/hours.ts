import type { WorkspaceSettings } from '../db/schema'

const DAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

/** Weekday, date and HH:MM of an instant in a timezone (FR-SET-02). */
export function localParts(at: Date, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(at).map(p => [p.type, p.value]))
  return { weekday: DAY_INDEX[parts.weekday!] ?? 0, date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

/** Open if no hours are configured; closed on holidays and outside the day's range. */
export function isBusinessOpen(settings: WorkspaceSettings, at: Date, timeZone = 'Asia/Jakarta') {
  const p = localParts(at, timeZone)
  if (settings.holidays?.includes(p.date)) return false
  const hours = settings.businessHours
  if (!hours?.length) return true
  const day = hours[p.weekday]
  if (!day) return false
  return p.time >= day.open && p.time < day.close
}
