// Display helpers. Everything is shown in Asia/Jakarta (WIB); data is stored in UTC.
const TZ = 'Asia/Jakarta'
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TZ })
const day = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })
const short = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: TZ })
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ })
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ })
const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })

const toDate = (v: string | Date) => (v instanceof Date ? v : new Date(v))

export const fmtTime = (v: string | Date) => time.format(toDate(v))
export const fmtDay = (v: string | Date) => day.format(toDate(v))
export const fmtDateTime = (v: string | Date | null | undefined) => (v ? dateTime.format(toDate(v)) : '—')
export const dayKey = (v: string | Date) => dayKeyFmt.format(toDate(v))
export const fmtIdr = (v: number | null | undefined) => (v == null ? '—' : idr.format(v))

/** "14.05" today, "Kemarin", or "12 Des". */
export function fmtListTime(v: string | Date | null | undefined) {
  if (!v) return ''
  const d = toDate(v)
  const today = dayKey(new Date())
  if (dayKey(d) === today) return fmtTime(d)
  if (dayKey(d) === dayKey(new Date(Date.now() - 86_400_000))) return 'Kemarin'
  return short.format(d)
}

/** Phone for display: +62 812-3456-7890. */
export function fmtPhone(e164: string | null | undefined) {
  if (!e164) return ''
  const m = e164.match(/^\+62(\d{3})(\d{3,4})(\d{3,4})$/)
  return m ? `+62 ${m[1]}-${m[2]}-${m[3]}` : e164
}

export const contactLabel = (c: { name?: string | null, phone?: string | null }) => c.name || fmtPhone(c.phone) || 'Tanpa nama'

/** SLA state for a conversation waiting on us (FR-INBOX-12): default 5 minutes. */
export function slaState(lastInboundAt: string | null, lastMessageAt: string | null, now = Date.now(), slaMs = 5 * 60_000) {
  if (!lastInboundAt || (lastMessageAt && new Date(lastMessageAt) > new Date(lastInboundAt))) return null
  const waited = now - new Date(lastInboundAt).getTime()
  if (waited >= slaMs) return 'late' as const
  if (waited >= slaMs * 0.8) return 'warn' as const
  return 'ok' as const
}

export function waitedLabel(lastInboundAt: string, now = Date.now()) {
  const m = Math.floor((now - new Date(lastInboundAt).getTime()) / 60_000)
  if (m < 1) return 'baru saja'
  if (m < 60) return `${m} mnt`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h} jam` : `${Math.floor(h / 24)} hr`
}

const SOURCE_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp', webform: 'Form website', manual: 'Manual', import: 'Impor', instagram: 'Instagram', facebook: 'Facebook',
  messenger: 'Messenger', lead_ads: 'Lead Ads', webchat: 'Chat website'
}
const CHANNEL_ICONS: Record<string, string> = {
  whatsapp: 'i-simple-icons-whatsapp', instagram: 'i-simple-icons-instagram', messenger: 'i-simple-icons-messenger',
  lead_ads: 'i-simple-icons-meta', webchat: 'i-lucide-message-square-text', webform: 'i-lucide-globe', manual: 'i-lucide-pencil'
}
/** Icon per channel. Brand glyphs use text tokens; colour is never the only signal (label beside/aria). */
export const channelIcon = (channel?: string | null) => (channel && CHANNEL_ICONS[channel]) || 'i-lucide-message-circle'
export function sourceLabel(channel?: string | null) {
  if (!channel) return '—'
  return SOURCE_LABELS[channel] ?? channel
}

/** "12 mnt", "5 jam", "3 hari" — compact duration. */
export function durationLabel(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000))
  if (m < 60) return `${m} mnt`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} jam`
  return `${Math.round(h / 24)} hari`
}

/** "dalam 2 jam" / "terlambat 3 hari". */
export function dueLabel(v: string | Date, now = Date.now()) {
  const diff = toDate(v).getTime() - now
  return diff >= 0 ? `dalam ${durationLabel(diff)}` : `terlambat ${durationLabel(-diff)}`
}

/** Value for <input type="datetime-local"> in WIB. */
export function toWibInput(v: string | Date) {
  const d = new Date(toDate(v).getTime() + 7 * 3_600_000)
  return d.toISOString().slice(0, 16)
}

/** Parse a datetime-local value as WIB → ISO string (UTC). */
export function fromWibInput(v: string) {
  return new Date(`${v}:00+07:00`).toISOString()
}

const ACTIVITY_LABELS: Record<string, string> = {
  'lead.created': 'Lead dibuat',
  'lead.stage_changed': 'Pindah tahap',
  'lead.updated': 'Lead diubah',
  'lead.assigned': 'Penanggung jawab diganti',
  'lead.tagged': 'Tag ditambahkan',
  'contact.created': 'Kontak dibuat',
  'contact.updated': 'Kontak diubah',
  'contact.opted_out': 'Berhenti berlangganan (opt-out)',
  'conversation.assigned': 'Percakapan dipindah',
  'conversation.closed': 'Percakapan diselesaikan',
  'conversation.reopened': 'Percakapan dibuka lagi',
  'conversation.mode_changed': 'Mode percakapan diganti',
  'message.received': 'Pesan masuk',
  'form.submitted': 'Mengisi form website',
  'followup.created': 'Follow-up dibuat',
  'followup.done': 'Follow-up selesai',
  'followup.cancelled': 'Follow-up dibatalkan',
  'followup.rescheduled': 'Follow-up dijadwal ulang',
  'webchat.started': 'Mulai chat di website',
  'contact.merged': 'Kontak digabung',
  'contact.anonymized': 'Data pribadi dihapus',
  'lead.form_submitted': 'Mengisi form',
  'followup.personalized': 'Pesan follow-up dipersonalisasi AI'
}
export const activityLabel = (verb: string) => ACTIVITY_LABELS[verb] ?? verb

export const FOLLOWUP_STATUS: Record<string, { label: string, color: 'neutral' | 'info' | 'success' | 'warning' | 'error' | 'primary' }> = {
  scheduled: { label: 'Terjadwal', color: 'info' },
  sent: { label: 'Terkirim', color: 'primary' },
  replied: { label: 'Dibalas', color: 'success' },
  done: { label: 'Selesai', color: 'success' },
  cancelled: { label: 'Dibatalkan', color: 'neutral' },
  failed: { label: 'Gagal', color: 'error' }
}

const CANCEL_REASONS: Record<string, string> = {
  replied: 'pelanggan sudah membalas',
  opt_out: 'pelanggan opt-out',
  lead_closed: 'lead sudah ditutup',
  lead_won: 'lead closing',
  lead_lost: 'lead gagal',
  stage_changed: 'lead pindah tahap',
  contact_gone: 'kontak dihapus',
  manual: 'dibatalkan manual',
  no_conversation: 'belum ada percakapan WhatsApp'
}
export const cancelReasonLabel = (r: string | null | undefined) => (r ? CANCEL_REASONS[r] ?? r : '')
