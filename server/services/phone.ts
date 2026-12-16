import { parsePhoneNumberFromString } from 'libphonenumber-js'

/**
 * Normalize to E.164 (FR-CONT-01): "0812…" / "62812…" / "+62 812-…" → "+62812…".
 * Returns null for anything that is not a valid number.
 */
export function normalizePhone(input: string | null | undefined, defaultCountry: 'ID' = 'ID'): string | null {
  if (!input) return null
  const raw = input.trim()
  if (raw.length > 32) return null
  // WhatsApp sends international numbers as bare digits ("62812…").
  const candidate = /^\d{8,15}$/.test(raw) && !raw.startsWith('0') ? `+${raw}` : raw
  const parsed = parsePhoneNumberFromString(candidate, defaultCountry)
  return parsed?.isValid() ? parsed.number : null
}

/** E.164 without "+", as the WhatsApp API expects in `to`. */
export function waId(e164: string) {
  return e164.replace(/^\+/, '')
}
