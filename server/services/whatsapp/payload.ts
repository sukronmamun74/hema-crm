// Turns a (signature-verified) WhatsApp webhook payload into flat items, one per message or
// status, so each gets its own idempotency key (SEC-WH-3). Unknown shapes are skipped.

/** How the sender is identified on non-WhatsApp channels (WhatsApp uses `from` as the phone). */
export interface SenderIdentity {
  kind: 'ig' | 'psid' | 'visitor'
  value: string
}

export interface InboundMessageItem {
  kind: 'message'
  /** Routing key of the receiving channel (WhatsApp phone_number_id, page id, IG account id, widget key). */
  phoneNumberId: string
  externalId: string
  wamid: string
  from: string
  profileName: string | null
  timestamp: number
  type: string
  text: string | null
  media: { id: string, mime: string | null, filename: string | null } | null
  referral: Record<string, string> | null
  identity?: SenderIdentity
  /** Messenger/Instagram attachments arrive as a URL instead of a media id. */
  mediaUrl?: { url: string, type: string } | null
}

/** Meta Lead Ads submission (FR-CHAN-06); details are fetched from Graph when processed. */
export interface LeadgenItem {
  kind: 'leadgen'
  phoneNumberId: string
  externalId: string
  leadgenId: string
  formId: string | null
  adId: string | null
  timestamp: number
}

export interface StatusItem {
  kind: 'status'
  phoneNumberId: string
  externalId: string
  wamid: string
  status: 'sent' | 'delivered' | 'read' | 'failed'
  timestamp: number
  errorCode: string | null
}

export type WebhookItem = InboundMessageItem | StatusItem | LeadgenItem

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown, max = 4096): string | null => (typeof v === 'string' ? v.slice(0, max) : null)

const MEDIA_TYPES = ['image', 'document', 'audio', 'video', 'sticker'] as const
const STATUSES = new Set(['sent', 'delivered', 'read', 'failed'])

export function parseWhatsAppPayload(payload: unknown): WebhookItem[] {
  const items: WebhookItem[] = []
  const root = obj(payload)
  if (!root || root.object !== 'whatsapp_business_account') return items
  for (const entry of arr(root.entry)) {
    for (const change of arr(obj(entry)?.changes)) {
      const c = obj(change)
      if (!c || c.field !== 'messages') continue
      const value = obj(c.value)
      const phoneNumberId = str(obj(value?.metadata)?.phone_number_id, 32)
      if (!value || !phoneNumberId) continue
      const names = new Map<string, string>()
      for (const ct of arr(value.contacts)) {
        const waId = str(obj(ct)?.wa_id, 32)
        const name = str(obj(obj(ct)?.profile)?.name, 120)
        if (waId && name) names.set(waId, name)
      }
      for (const m of arr(value.messages)) {
        const msg = obj(m)
        const wamid = str(msg?.id, 256)
        const from = str(msg?.from, 32)
        const ts = Number(str(msg?.timestamp, 16))
        const type = str(msg?.type, 32) ?? 'unknown'
        if (!msg || !wamid || !from || !Number.isFinite(ts)) continue
        let text: string | null = null
        let media: InboundMessageItem['media'] = null
        if (type === 'text') text = str(obj(msg.text)?.body)
        else if (type === 'button') text = str(obj(msg.button)?.text)
        else if (type === 'interactive') {
          const i = obj(msg.interactive)
          text = str(obj(i?.button_reply)?.title) ?? str(obj(i?.list_reply)?.title)
        } else if ((MEDIA_TYPES as readonly string[]).includes(type)) {
          const md = obj(msg[type])
          const id = str(md?.id, 32)
          if (id) media = { id, mime: str(md?.mime_type, 128), filename: str(md?.filename, 200) }
          text = str(md?.caption)
        }
        const ref = obj(msg.referral)
        const referral = ref
          ? Object.fromEntries(['source_url', 'source_id', 'source_type', 'headline', 'ctwa_clid']
            .map(k => [k, str(ref[k], 500)]).filter(([, v]) => v)) as Record<string, string>
          : null
        items.push({ kind: 'message', phoneNumberId, externalId: wamid, wamid, from, profileName: names.get(from) ?? null, timestamp: ts, type, text, media, referral })
      }
      for (const s of arr(value.statuses)) {
        const st = obj(s)
        const wamid = str(st?.id, 256)
        const status = str(st?.status, 16)
        const ts = Number(str(st?.timestamp, 16))
        if (!st || !wamid || !status || !STATUSES.has(status) || !Number.isFinite(ts)) continue
        const err = obj(arr(st.errors)[0])
        items.push({
          kind: 'status',
          phoneNumberId,
          externalId: `${wamid}:${status}`,
          wamid,
          status: status as StatusItem['status'],
          timestamp: ts,
          errorCode: err ? String(err.code ?? 'unknown').slice(0, 32) : null
        })
      }
    }
  }
  return items
}
