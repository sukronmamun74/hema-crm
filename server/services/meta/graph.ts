// Messenger / Instagram Send API, sender profile and Lead Ads retrieval (FR-CHAN-03/06).
// Same client rules as WhatsApp: fixed Graph host, token in the header, error codes only.
import { GraphError, downloadUrl, graph } from '../whatsapp/graph'

const ID_RE = /^\d{3,30}$/
// Attachment URLs from Messenger/Instagram (SEC-WH-7).
export const META_MEDIA_HOSTS = [/^lookaside\.fbsbx\.com$/, /\.fbsbx\.com$/, /\.fbcdn\.net$/, /\.cdninstagram\.com$/]

function id(v: string) {
  if (!ID_RE.test(v)) throw new GraphError(400, 'invalid_id', false)
  return v
}

/** Page token check: the token must open this page (litar M-2: proof of ownership). */
export async function testPage(token: string, v: string, pageId: string) {
  const r = await graph<{ id?: string, name?: string }>(token, v, `${id(pageId)}?fields=id,name`)
  if (r.id !== pageId) throw new GraphError(403, 'page_mismatch', false)
  return { name: r.name ?? null }
}

/** Instagram professional account linked to the page that owns the token. */
export async function testInstagram(token: string, v: string, pageId: string, igId: string) {
  const r = await graph<{ instagram_business_account?: { id?: string } }>(token, v, `${id(pageId)}?fields=instagram_business_account`)
  if (r.instagram_business_account?.id !== id(igId)) throw new GraphError(403, 'ig_mismatch', false)
}

/** Reply inside the 24 h standard messaging window. Works for Messenger PSIDs and Instagram IGSIDs. */
export async function sendPageText(token: string, v: string, pageId: string, recipientId: string, text: string) {
  const r = await graph<{ message_id?: string }>(token, v, `${id(pageId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ recipient: { id: id(recipientId) }, messaging_type: 'RESPONSE', message: { text } })
  })
  if (!r.message_id) throw new GraphError(502, 'no_message_id', true)
  return r.message_id
}

/** Display name of a Messenger/Instagram sender; best effort (privacy settings can hide it). */
export async function fetchSenderName(token: string, v: string, senderId: string, kind: 'psid' | 'ig') {
  const fields = kind === 'ig' ? 'name,username' : 'first_name,last_name'
  const r = await graph<{ name?: string, username?: string, first_name?: string, last_name?: string }>(token, v, `${id(senderId)}?fields=${fields}`)
  const name = kind === 'ig' ? (r.name || r.username) : [r.first_name, r.last_name].filter(Boolean).join(' ')
  return name ? name.slice(0, 120) : null
}

export interface LeadDetails {
  createdTime: string | null
  fields: Record<string, string>
  campaignId: string | null
  campaignName: string | null
  adsetId: string | null
  adId: string | null
  adName: string | null
  formId: string | null
}

export async function fetchLead(token: string, v: string, leadgenId: string): Promise<LeadDetails> {
  const r = await graph<{
    created_time?: string
    field_data?: { name?: string, values?: string[] }[]
    campaign_id?: string
    campaign_name?: string
    adset_id?: string
    ad_id?: string
    ad_name?: string
    form_id?: string
  }>(token, v, `${id(leadgenId)}?fields=created_time,field_data,campaign_id,campaign_name,adset_id,ad_id,ad_name,form_id`)
  const fields: Record<string, string> = {}
  for (const f of (r.field_data ?? []).slice(0, 30)) {
    if (typeof f.name === 'string' && Array.isArray(f.values)) fields[f.name.slice(0, 60)] = f.values.filter(x => typeof x === 'string').join(', ').slice(0, 500)
  }
  const s = (x: string | undefined, n = 32) => (typeof x === 'string' ? x.slice(0, n) : null)
  return {
    createdTime: s(r.created_time), fields, campaignId: s(r.campaign_id), campaignName: s(r.campaign_name, 200),
    adsetId: s(r.adset_id), adId: s(r.ad_id), adName: s(r.ad_name, 200), formId: s(r.form_id)
  }
}

export function downloadAttachment(url: string) {
  return downloadUrl(url, META_MEDIA_HOSTS)
}
