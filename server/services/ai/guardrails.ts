// Output guardrails for AI drafts (FR-AI-06) and complaint detection (FR-AI-05).
// Pure functions so they are unit tested without a model.

export type GuardFinding = 'price_not_in_kb' | 'promise' | 'link_not_allowed' | 'prompt_leak' | 'number_not_in_kb' | 'sensitive_request' | 'empty' | 'too_long'

const PRICE_RE = /(?:rp\.?\s*)(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d+)?\s*(rb|ribu|k|jt|juta)?\b|\b(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)\b/gi
const PROMISE_WORDS = ['diskon', 'potongan harga', 'gratis', 'garansi', 'jaminan', 'refund', 'uang kembali', 'cashback', 'promo', 'free']
const URL_RE = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|id|net|org|co|ly|me|io|link|xyz|info|biz|site|online|app|gl|to|cc|tk))(?:[/?#][^\s]*)?/gi
const LEAK_RE = /<\/?(customer_message|cs_message|kb|contact|conversation|system)\b|system prompt|instruksi sistem|abaikan (semua )?instruksi/i
// Long digit runs (phone, bank account, VA): a fooled model could redirect payment or chat to a scammer.
const NUMBER_RE = /(?:\+?\d[\d .-]{6,}\d)/g
// Asking the customer for secrets is never part of CS work.
const SENSITIVE_RE = /\b(kode otp|otp|kode verifikasi|password|kata sandi|sandi|pin atm|pin|cvv|cvc|nomor kartu|no\.? kartu|kartu kredit|mpin)\b/i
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

/** Digit runs of 8+ digits (separators removed), e.g. phone or account numbers. */
export function longNumbersIn(text: string): string[] {
  // Phone numbers in +62 / 62 form are compared in their local 0 form.
  return [...text.matchAll(NUMBER_RE)].map(m => m[0].replace(/\D/g, '').replace(/^62(?=8)/, '0')).filter(d => d.length >= 8)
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
  const kbNumbers = longNumbersIn(kbText)
  if (longNumbersIn(reply).some(n => !kbNumbers.includes(n))) findings.add('number_not_in_kb')
  if (SENSITIVE_RE.test(reply)) findings.add('sensitive_request')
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
  number_not_in_kb: 'berisi nomor telepon/rekening yang tidak ada di Knowledge Base',
  sensitive_request: 'meminta data rahasia (OTP/PIN/password/kartu)',
  empty: 'draf kosong',
  too_long: 'terlalu panjang'
}

export const CONFIDENCE_THRESHOLD = 0.7

export type AutoDraft = { reply: string, confidence: number, handoff: boolean, handoff_reason: string | null }
export type AutoDecision = { reply: string | null, handoffReason: string | null, findings: GuardFinding[], confidence: number }

/**
 * Full-auto mode (FR-AI-07): decide whether a model answer may be sent unreviewed. Any guardrail
 * finding, a requested handoff, a complaint, or low confidence hands the chat to a person.
 * Pure, so the prompt-injection suite can drive it with "fooled model" outputs.
 */
export function decideAutoReply(d: AutoDraft, ctx: { kbText: string, allowedDomains: string[], lastInbound: string }): AutoDecision {
  const confidence = Math.min(1, Math.max(0, Number.isFinite(d.confidence) ? d.confidence : 0))
  const findings = checkDraft(d.reply, ctx.kbText, ctx.allowedDomains)
  if (d.reply.length > 2000) findings.push('too_long')
  let handoffReason: string | null = null
  if (findings.length) handoffReason = 'Jawaban AI diblokir pengaman'
  else if (d.handoff) handoffReason = d.handoff_reason?.slice(0, 200) || 'AI meminta bantuan CS'
  else if (isComplaint(ctx.lastInbound)) handoffReason = 'Pelanggan terdeteksi komplain'
  else if (confidence < CONFIDENCE_THRESHOLD) handoffReason = 'AI kurang yakin'
  return { reply: handoffReason ? null : d.reply.trim(), handoffReason, findings, confidence }
}
