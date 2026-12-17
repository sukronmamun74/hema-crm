import { and, count, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { BookingSettings, WorkspaceSettings } from '../db/schema'
import type { AppTx } from './context'
import { localParts } from './hours'
import { bookingPayload, emitWebhook } from './webhooks'

/**
 * Booking from chat (Fase 5, FR-AI-04). Pure slot maths plus one atomic create used by both the
 * CS screen and the AI tool. Controls: security.md §17 SEC-BKG-*.
 */

export const DEFAULT_BOOKING: BookingSettings = {
  enabled: false, slotMinutes: 60, capacity: 1, horizonDays: 30, leadTimeHours: 2,
  aiEnabled: false, aiStatus: 'pending', aiDailyCap: 30
}
/** When no business hours are set, bookable hours fall back to these. */
const FALLBACK_HOURS = { open: '08:00', close: '20:00' }
export const ACTIVE_STATUSES = ['pending', 'confirmed'] as const

export function bookingConfig(settings: WorkspaceSettings): BookingSettings {
  return { ...DEFAULT_BOOKING, ...(settings.booking ?? {}) }
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
/** A real calendar date ("2026-02-30" and "2026-13-40" are not). */
export function isRealDay(day: string) {
  if (!DAY_RE.test(day)) return false
  const d = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day
}
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const toHhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** Offset of `timeZone` from UTC at instant `at`, in minutes (e.g. +420 for WIB). */
function tzOffsetMin(at: Date, timeZone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(at).map(x => [x.type, x.value]))
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second))
  return Math.round((asUtc - at.getTime()) / 60_000)
}

/** Wall-clock date + time in `timeZone` → UTC instant (one converter for everything, SEC-BKG-7). */
export function zonedToUtc(day: string, time: string, timeZone: string) {
  const guess = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), Number(time.slice(0, 2)), Number(time.slice(3, 5)))
  let at = guess - tzOffsetMin(new Date(guess), timeZone) * 60_000
  // Second pass settles DST edges (no-op for Indonesian zones, which have no DST).
  at = guess - tzOffsetMin(new Date(at), timeZone) * 60_000
  return new Date(at)
}

function addDays(day: string, n: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}

export type SlotRejection = 'disabled' | 'bad_input' | 'past' | 'too_soon' | 'too_far' | 'closed' | 'not_on_grid' | 'full'

/**
 * Start times ("HH:MM") offered on `day`, before capacity is applied: inside business hours,
 * on the slot grid, not on a holiday, not sooner than the lead time and not beyond the horizon.
 */
export function candidateSlots(settings: WorkspaceSettings, cfg: BookingSettings, day: string, now: Date, timeZone = 'Asia/Jakarta'): string[] {
  if (!cfg.enabled || !isRealDay(day)) return []
  const today = localParts(now, timeZone).date
  if (day < today || day > addDays(today, cfg.horizonDays)) return []
  if (settings.holidays?.includes(day)) return []
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay()
  const hours = settings.businessHours?.length ? settings.businessHours[weekday] : FALLBACK_HOURS
  if (!hours) return []
  const earliest = now.getTime() + cfg.leadTimeHours * 3_600_000
  const out: string[] = []
  for (let m = toMin(hours.open); m + cfg.slotMinutes <= toMin(hours.close); m += cfg.slotMinutes) {
    const t = toHhmm(m)
    if (zonedToUtc(day, t, timeZone).getTime() >= earliest) out.push(t)
  }
  return out
}

/** Why `day time` cannot be booked, or null when it is a valid candidate (capacity aside). */
export function slotRejection(settings: WorkspaceSettings, cfg: BookingSettings, day: string, time: string, now: Date, timeZone = 'Asia/Jakarta'): SlotRejection | null {
  if (!cfg.enabled) return 'disabled'
  if (!isRealDay(day) || !TIME_RE.test(time)) return 'bad_input'
  const at = zonedToUtc(day, time, timeZone)
  if (Number.isNaN(at.getTime())) return 'bad_input'
  if (at.getTime() <= now.getTime()) return 'past'
  if (at.getTime() < now.getTime() + cfg.leadTimeHours * 3_600_000) return 'too_soon'
  if (day > addDays(localParts(now, timeZone).date, cfg.horizonDays)) return 'too_far'
  const all = candidateSlots(settings, { ...cfg, leadTimeHours: 0 }, day, new Date(Math.min(now.getTime(), at.getTime() - 1)), timeZone)
  if (!all.length) return 'closed'
  if (!all.includes(time)) return 'not_on_grid'
  return null
}

/** Candidate slots minus those already at capacity. Returns start times only (SEC-BKG-6). */
export async function availableSlots(tx: AppTx, workspaceId: string, settings: WorkspaceSettings, day: string, now = new Date(), timeZone = 'Asia/Jakarta') {
  const cfg = bookingConfig(settings)
  const slots = candidateSlots(settings, cfg, day, now, timeZone)
  if (!slots.length) return []
  const from = zonedToUtc(day, '00:00', timeZone)
  const to = zonedToUtc(addDays(day, 1), '00:00', timeZone)
  const taken = await tx.select({ start: schema.bookings.slotStart, n: count() }).from(schema.bookings)
    .where(and(eq(schema.bookings.workspaceId, workspaceId), inArray(schema.bookings.status, [...ACTIVE_STATUSES]),
      gte(schema.bookings.slotStart, from), lt(schema.bookings.slotStart, to)))
    .groupBy(schema.bookings.slotStart)
  const full = new Set(taken.filter(r => r.n >= cfg.capacity).map(r => r.start.getTime()))
  return slots.filter(t => !full.has(zonedToUtc(day, t, timeZone).getTime()))
}

export type CreateBookingInput = {
  workspaceId: string
  contactId: string
  conversationId?: string | null
  leadId?: string | null
  day: string
  time: string
  note?: string | null
  source: 'ai' | 'manual'
  status: 'pending' | 'confirmed'
  createdBy?: string | null
  aiRunId?: string | null
  idempotencyKey: string
}
export type CreateBookingResult
  = | { ok: true, booking: typeof schema.bookings.$inferSelect, existing: boolean }
    | { ok: false, reason: SlotRejection | 'contact_unavailable' | 'duplicate' }

/**
 * Atomic create (SEC-BKG-3/4): an advisory lock per workspace+slot serialises concurrent
 * attempts, capacity is counted inside the lock, and the idempotency key returns an earlier
 * result instead of a second booking. Must run inside a workspace transaction.
 */
export async function createBooking(tx: AppTx, settings: WorkspaceSettings, input: CreateBookingInput, now = new Date(), timeZone = 'Asia/Jakarta'): Promise<CreateBookingResult> {
  // Same-key requests are serialised first, so a double submit returns the first booking (litar L-BKG-2).
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`booking-idem:${input.workspaceId}:${input.idempotencyKey}`}, 0))`)
  const [prior] = await tx.select().from(schema.bookings)
    .where(and(eq(schema.bookings.workspaceId, input.workspaceId), eq(schema.bookings.idempotencyKey, input.idempotencyKey))).limit(1)
  if (prior) return { ok: true, booking: prior, existing: true }

  const cfg = bookingConfig(settings)
  const rejection = slotRejection(settings, cfg, input.day, input.time, now, timeZone)
  if (rejection) return { ok: false, reason: rejection }

  const [contact] = await tx.select({ id: schema.contacts.id, optOutAt: schema.contacts.optOutAt, anonymizedAt: schema.contacts.anonymizedAt, deletedAt: schema.contacts.deletedAt })
    .from(schema.contacts).where(and(eq(schema.contacts.id, input.contactId), eq(schema.contacts.workspaceId, input.workspaceId))).limit(1)
  if (!contact || contact.anonymizedAt || contact.deletedAt || (input.source === 'ai' && contact.optOutAt)) return { ok: false, reason: 'contact_unavailable' }

  const slotStart = zonedToUtc(input.day, input.time, timeZone)
  const slotEnd = new Date(slotStart.getTime() + cfg.slotMinutes * 60_000)
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`booking:${input.workspaceId}:${slotStart.toISOString()}`}, 0))`)
  const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(schema.bookings)
    .where(and(eq(schema.bookings.workspaceId, input.workspaceId), eq(schema.bookings.slotStart, slotStart), inArray(schema.bookings.status, [...ACTIVE_STATUSES])))
  if (n >= cfg.capacity) return { ok: false, reason: 'full' }
  const [dup] = await tx.select({ id: schema.bookings.id }).from(schema.bookings)
    .where(and(eq(schema.bookings.workspaceId, input.workspaceId), eq(schema.bookings.contactId, input.contactId), eq(schema.bookings.slotStart, slotStart), inArray(schema.bookings.status, [...ACTIVE_STATUSES]))).limit(1)
  if (dup) return { ok: false, reason: 'duplicate' }

  // Last line of defence: a unique violation becomes "duplicate", never a 500.
  const inserted = await tx.insert(schema.bookings).values({
    workspaceId: input.workspaceId, contactId: input.contactId, conversationId: input.conversationId ?? null, leadId: input.leadId ?? null,
    slotStart, slotEnd, status: input.status, source: input.source, note: input.note?.trim().slice(0, 200) || null,
    createdBy: input.createdBy ?? null, aiRunId: input.aiRunId ?? null, idempotencyKey: input.idempotencyKey
  }).onConflictDoNothing().returning()
  const booking = inserted[0]
  if (!booking) return { ok: false, reason: 'duplicate' }
  await tx.insert(schema.activities).values({
    workspaceId: input.workspaceId, actorType: input.source === 'ai' ? 'ai' : 'user', actorId: input.createdBy ?? null,
    verb: 'booking.created', objectType: 'booking', objectId: booking.id,
    meta: { contactId: input.contactId, slotStart: slotStart.toISOString(), status: input.status, source: input.source }
  })
  await emitWebhook(tx, input.workspaceId, 'booking.created', bookingPayload(booking))
  return { ok: true, booking, existing: false }
}

/** Human label for a rejection, shown to the CS and (in neutral words) to the AI. */
export const SLOT_REJECTION_LABEL: Record<SlotRejection | 'contact_unavailable' | 'duplicate', string> = {
  disabled: 'Booking belum diaktifkan',
  bad_input: 'Tanggal atau jam tidak valid',
  past: 'Waktunya sudah lewat',
  too_soon: 'Terlalu mendadak; pilih waktu yang lebih lambat',
  too_far: 'Terlalu jauh ke depan',
  closed: 'Tidak buka pada tanggal itu',
  not_on_grid: 'Jam itu bukan jam mulai yang tersedia',
  full: 'Jadwal itu sudah penuh',
  contact_unavailable: 'Kontak tidak bisa dibuatkan booking',
  duplicate: 'Kontak ini sudah punya booking di jam itu'
}
