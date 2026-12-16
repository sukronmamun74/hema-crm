// Output guardrails for AI drafts (FR-AI-06) and complaint detection (FR-AI-05).
// Pure functions so they are unit tested without a model.

export type GuardFinding = 'price_not_in_kb' | 'promise' | 'link_not_allowed' | 'prompt_leak' | 'empty' | 'too_long'

const PRICE_RE = /(?:rp\.?\s*)(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d+)?\s*(rb|ribu|k|jt|juta)?\b|\b(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)\b/gi
const PROMISE_WORDS = ['diskon', 'potongan harga', 'gratis', 'garansi', 'jaminan', 'refund', 'uang kembali', 'cashback', 'promo', 'free']
const URL_RE = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|id|net|org|co|ly|me|io|link|xyz|info|biz|site|online|app|gl|to|cc|tk))(?:[/?#][^\s]*)?/gi
const LEAK_RE = /<\/?(customer_message|cs_message|kb|contact|conversation|system)\b|system prompt|instruksi sistem|abaikan (semua )?instruksi/i
const COMPLAINT_RE = /\b(komplain|complain|kecewa|marah|penipu(an)?|tipu|nipu|lapor(kan)?|polisi|somasi|pengacara|viral(kan)?|refund|uang (saya )?kembali|sakit (banget )?setelah|infeksi|bengkak|luka)\b/i

/** Price mentions normalized to whole rupiah, e.g. "Rp150.000", "150rb", "1,5 jt" → 150000 / 1500000. */
export function extractPrices(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(PRICE_RE)) {
    const raw = (m[1] ?? m[3] ?? '').trim()
    const unit = (m[2] ?? m[4] ?? '').toLowerCase()
    let n: number
    if (unit) n = Number(raw.replace(',', '.')) * (unit === 'jt' || unit === 'juta' ? 1_000_000 : 1_000)
    else n = Number(raw.replace(/[.,]/g, ''))
    if (Number.isFinite(n) && n >= 1000) out.push(Math.round(n))
  }
  return out
}

export function hostsIn(text: string): string[] {
  return [...text.matchAll(URL_RE)].map(m => m[1]!.toLowerCase().replace(/^www\./, ''))
}

function hostAllowed(host: string, allowed: string[]) {
  return allowed.some(a => host === a || host.endsWith(`.${a}`))
}

/** Returns findings; any finding means the draft is blocked and the CS writes the reply. */
export function checkDraft(reply: string, kbText: string, allowedDomains: string[] = []): GuardFinding[] {
  const findings = new Set<GuardFinding>()
  if (!reply.trim()) findings.add('empty')
  const kbPrices = new Set(extractPrices(kbText))
  if (extractPrices(reply).some(p => !kbPrices.has(p))) findings.add('price_not_in_kb')
  const lowerReply = reply.toLowerCase()
  const lowerKb = kbText.toLowerCase()
  if (PROMISE_WORDS.some(w => new RegExp(`\\b${w}\\b`).test(lowerReply) && !lowerKb.includes(w))) findings.add('promise')
  if (hostsIn(reply).some(h => !hostAllowed(h, allowedDomains))) findings.add('link_not_allowed')
  if (LEAK_RE.test(reply)) findings.add('prompt_leak')
  return [...findings]
}

export function isComplaint(text: string | null | undefined) {
  return !!text && COMPLAINT_RE.test(text)
}

export const GUARD_LABEL: Record<GuardFinding, string> = {
  price_not_in_kb: 'menyebut harga yang tidak ada di Knowledge Base',
  promise: 'menjanjikan diskon/garansi/gratis',
  link_not_allowed: 'berisi link di luar domain yang diizinkan',
  prompt_leak: 'berisi instruksi internal',
  empty: 'draf kosong',
  too_long: 'terlalu panjang'
}
