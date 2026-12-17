// Human labels for AI guardrail findings, shared by the server (draft notes) and the reports UI.
export const GUARD_LABEL: Record<string, string> = {
  price_not_in_kb: 'menyebut harga yang tidak ada di Knowledge Base',
  promise: 'menjanjikan diskon/garansi/gratis',
  link_not_allowed: 'berisi link di luar domain yang diizinkan',
  prompt_leak: 'berisi instruksi internal',
  number_not_in_kb: 'berisi nomor telepon/rekening yang tidak ada di Knowledge Base',
  sensitive_request: 'meminta data rahasia (OTP/PIN/password/kartu)',
  empty: 'draf kosong',
  too_long: 'terlalu panjang'
}
