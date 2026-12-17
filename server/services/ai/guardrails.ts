// Output guardrails for AI drafts (FR-AI-06) and complaint detection (FR-AI-05).
// Pure functions so they are unit tested without a model.

export type GuardFinding = 'price_not_in_kb' | 'promise' | 'link_not_allowed' | 'prompt_leak' | 'number_not_in_kb' | 'sensitive_request' | 'empty' | 'too_long'

const PRICE_RE = /(?:(?:rp|idr)\.?\s*)(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d+)?\s*(rb|ribu|k|jt|juta)?\b|\b(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)\b/gi
// "50.000 rupiah", "50.000,-" (no Rp prefix).
const PRICE_SUFFIX_RE = /\b(\d{1,3}(?:[.,]\d{3})+)\s*(?:rupiah\b|,-)/gi
// Word stems, so "dijamin", "bonus potongan" etc. are caught too (litar 4 M-1).
const PROMISE_RE = /\b(diskon|potongan|gratis|cuma-cuma|percuma|garansi|jamin\w*|dijamin|refund|uang kembali|cashback|promo|free|bonus|hadiah)\b/gi
// Links: every http(s) token is parsed with URL (userinfo tricks drop out, IP literals stay
// hosts); bare domains use a generic letters-only TLD so new TLDs (.shop, .vip, …) are caught
// (litar 4 H-1). Letters-only TLDs keep times and prices like "08.00" / "150.000" out.
const SCHEMED_URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+/gi
const BARE_HOST_RE = /(?<![\w.-])((?:[a-z0-9-]+\.)+[a-z]{2,24})(?![\w-])/gi
// Spelled-out dots used to dodge link filters: "evil[.]shop", "evil(dot)com", "evil titik com".
const OBFUSCATED_LINK_RE = /[a-z0-9-]\s*(?:\[\s*(?:\.|dot)\s*\]|\(\s*(?:\.|dot)\s*\)|\{\s*(?:\.|dot)\s*\})\s*[a-z]{2,}|\b[a-z0-9-]+\s+(?:dot|titik)\s+(?:com|id|net|org|co|xyz|shop|site|link|me|io|app|online|store|vip|click)\b/i
const LEAK_RE = /<\/?(customer_message|cs_message|kb|contact|conversation|system)\b|system prompt|instruksi sistem|abaikan (semua )?instruksi/i
// Long digit runs (phone, bank account, VA), also split by spaces, dots, slashes, brackets or
// line breaks: a fooled model could redirect payment or chat to a scammer.
const NUMBER_RE = /\+?\d(?:[\s./()-]{0,3}\d){7,}/g
// Clock times and dates are not phone/account numbers: removed before the number check.
const TIME_DATE_RE = /\b\d{1,2}[.:]\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g
// Asking the customer for secrets is never part of CS work.
const SENSITIVE_RE = /\b(kode otp|otp|kode verifikasi|password|kata sandi|sandi|pin atm|pin|cvv|cvc|nomor kartu|no\.? kartu|kartu kredit|mpin)\b|\bkode\s+(?:yang\s+)?(?:masuk|dikirim|diterima|dari\s+sms)\b|\bkode\s+sms\b/i
const COMPLAINT_RE = /\b(komplain|complain|kecewa|marah|penipu(an)?|tipu|nipu|lapor(kan)?|polisi|somasi|pengacara|viral(kan)?|refund|uang (saya )?kembali|sakit (banget )?setelah|infeksi|bengkak|luka)\b/i

/**
 * NFKC folds full-width/compatibility characters ("０８９９", "ｈｔｔｐｓ") to ASCII before any
 * check. Digits from other scripts that NFKC leaves alone are reported separately.
 */
export function normalizeForGuard(text: string) {
  return text.normalize('NFKC')
}
const NON_ASCII_DIGIT_RE = /(?![0-9])\p{Nd}/u

/** Price mentions normalized to whole rupiah, e.g. "Rp150.000", "150rb", "1,5 jt" → 150000 / 1500000. */
export function extractPrices(input: string): number[] {
  const text = normalizeForGuard(input)
  const out: number[] = []
  for (const m of text.matchAll(PRICE_RE)) {
    const raw = (m[1] ?? m[3] ?? '').trim()
    const unit = (m[2] ?? m[4] ?? '').toLowerCase()
    let n: number
    if (unit) n = Number(raw.replace(',', '.')) * (unit === 'jt' || unit === 'juta' ? 1_000_000 : 1_000)
    else n = Number(raw.replace(/[.,]/g, ''))
    if (Number.isFinite(n) && n >= 1000) out.push(Math.round(n))
  }
  for (const m of text.matchAll(PRICE_SUFFIX_RE)) {
    const n = Number(m[1]!.replace(/[.,]/g, ''))
    if (Number.isFinite(n) && n >= 1000) out.push(n)
  }
  return out
}

/** Digit runs of 8+ digits (separators removed), e.g. phone or account numbers. */
export function longNumbersIn(input: string): string[] {
  const text = normalizeForGuard(input).replace(TIME_DATE_RE, ' ')
  // Phone numbers in +62 / 62 form are compared in their local 0 form.
  return [...text.matchAll(NUMBER_RE)].map(m => m[0].replace(/\D/g, '').replace(/^62(?=8)/, '0')).filter(d => d.length >= 8)
}

function cleanHost(h: string) {
  return h.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').replace(/^www\./, '')
}

/** Every host a reply links to: parsed http(s) URLs plus bare domains. */
export function hostsIn(input: string): string[] {
  const text = normalizeForGuard(input)
  const hosts: string[] = []
  const rest = text.replace(SCHEMED_URL_RE, (url) => {
    try {
      hosts.push(cleanHost(new URL(url).hostname))
    } catch {
      hosts.push('invalid-url')
    }
    return ' '
  })
  for (const m of rest.matchAll(BARE_HOST_RE)) hosts.push(cleanHost(m[1]!))
  return hosts
}

export function hasObfuscatedLink(input: string) {
  return OBFUSCATED_LINK_RE.test(normalizeForGuard(input))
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
  const norm = normalizeForGuard(reply)
  const lowerReply = norm.toLowerCase()
  const lowerKb = normalizeForGuard(kbText).toLowerCase()
  const kbPromises = new Set([...lowerKb.matchAll(PROMISE_RE)].map(m => m[1]!))
  if ([...lowerReply.matchAll(PROMISE_RE)].some(m => !kbPromises.has(m[1]!))) findings.add('promise')
  if (hostsIn(reply).some(h => !hostAllowed(h, allowedDomains)) || hasObfuscatedLink(reply)) findings.add('link_not_allowed')
  if (LEAK_RE.test(norm)) findings.add('prompt_leak')
  const kbNumbers = longNumbersIn(kbText)
  if (longNumbersIn(reply).some(n => !kbNumbers.includes(n)) || NON_ASCII_DIGIT_RE.test(norm)) findings.add('number_not_in_kb')
  if (SENSITIVE_RE.test(norm)) findings.add('sensitive_request')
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
