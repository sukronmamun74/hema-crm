import { z } from 'zod'

export const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled', 'done', 'no_show'] as const
export type BookingStatus = typeof BOOKING_STATUSES[number]
export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  pending: 'Menunggu konfirmasi',
  confirmed: 'Terkonfirmasi',
  cancelled: 'Dibatalkan',
  done: 'Selesai',
  no_show: 'Tidak datang'
}
/** Allowed status moves; closed bookings stay closed (SEC-BKG-9). */
export const BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['done', 'no_show', 'cancelled'],
  cancelled: [],
  done: [],
  no_show: []
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD')

export const bookingListQuery = z.object({
  from: day,
  to: day,
  status: z.enum(BOOKING_STATUSES).optional(),
  contactId: z.uuid().optional()
}).strict().refine(q => q.from <= q.to, 'Rentang tanggal tidak valid')

export const bookingSlotsQuery = z.object({ date: day }).strict()

export const bookingCreateSchema = z.object({
  contactId: z.uuid(),
  date: day,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam HH:MM'),
  note: z.string().trim().max(200).optional()
}).strict()

export const bookingUpdateSchema = z.object({
  status: z.enum(BOOKING_STATUSES),
  note: z.string().trim().max(200).optional()
}).strict()
