// Messenger, Instagram DM and Lead Ads webhooks (FR-CHAN-03/06). Like the WhatsApp parser:
// called only after the signature check, unknown shapes are skipped, one item per event so
// each has its own idempotency key (SEC-WH-3).
import type { InboundMessageItem, LeadgenItem } from '../whatsapp/payload'

export type MetaItem = (InboundMessageItem | LeadgenItem) & { channelType: 'messenger' | 'instagram' | 'lead_ads' }

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown, max = 4096): string | null => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v).slice(0, max) : null)
const ID_RE = /^\d{3,30}$/

const ATTACHMENT_LABEL: Record<string, string> = { image: 'gambar', video: 'video', audio: 'audio', file: 'file' }

export function parseMetaPayload(payload: unknown): MetaItem[] {
  const items: MetaItem[] = []
  const root = obj(payload)
  if (!root || (root.object !== 'page' && root.object !== 'instagram')) return items
  const channelType = root.object === 'page' ? 'messenger' : 'instagram'

  for (const e of arr(root.entry)) {
    const entry = obj(e)
    const entryId = str(entry?.id, 32)
    if (!entry || !entryId || !ID_RE.test(entryId)) continue

    for (const m of arr(entry.messaging)) {
      const ev = obj(m)
      const message = obj(ev?.message)
      const sender = str(obj(ev?.sender)?.id, 32)
      const recipient = str(obj(ev?.recipient)?.id, 32)
      const mid = str(message?.mid, 256)
      const tsMs = Number(ev?.timestamp)
      // Echoes are our own outbound messages; deletes/edits/reactions are not stored.
      if (!message || message.is_echo || message.is_deleted || !sender || !mid || !Number.isFinite(tsMs)) continue
      if (!ID_RE.test(sender) || (recipient && recipient !== entryId)) continue
      let text = str(message.text)
      let mediaUrl: InboundMessageItem['mediaUrl'] = null
      const att = obj(arr(message.attachments)[0])
      if (att) {
        const type = str(att.type, 20) ?? 'file'
        const url = str(obj(att.payload)?.url, 2048)
        if (url && ['image', 'video', 'audio', 'file'].includes(type)) mediaUrl = { url, type }
        if (!text) text = `[${ATTACHMENT_LABEL[type] ?? 'lampiran'}]`
      }
      const quick = str(obj(message.quick_reply)?.payload, 200)
      if (!text && quick) text = quick
      const ref = obj(ev?.referral) ?? obj(message.referral)
      const referral = ref
        ? Object.fromEntries(['source', 'type', 'ad_id', 'ref', 'ads_context_data'].map(k => [k, str(ref[k], 500)]).filter(([, v]) => v)) as Record<string, string>
        : null
      items.push({
        kind: 'message',
        channelType,
        phoneNumberId: entryId,
        externalId: mid,
        wamid: mid,
        from: sender,
        profileName: null,
        timestamp: Math.floor(tsMs / 1000),
        type: mediaUrl ? mediaUrl.type : 'text',
        text,
        media: null,
        mediaUrl,
        referral,
        identity: { kind: channelType === 'instagram' ? 'ig' : 'psid', value: sender }
      })
    }

    if (channelType !== 'messenger') continue
    for (const c of arr(entry.changes)) {
      const change = obj(c)
      if (change?.field !== 'leadgen') continue
      const v = obj(change.value)
      const leadgenId = str(v?.leadgen_id, 32)
      const pageId: string = str(v?.page_id, 32) ?? entryId
      if (!v || !leadgenId || !ID_RE.test(leadgenId) || pageId !== entryId) continue
      const formId = str(v.form_id, 32)
      const adId = str(v.ad_id, 32)
      items.push({
        kind: 'leadgen',
        channelType: 'lead_ads',
        phoneNumberId: entryId,
        externalId: `leadgen:${leadgenId}`,
        leadgenId,
        formId: formId && ID_RE.test(formId) ? formId : null,
        adId: adId && ID_RE.test(adId) ? adId : null,
        timestamp: Number(v.created_time) || Math.floor(Date.now() / 1000)
      })
    }
  }
  return items
}
