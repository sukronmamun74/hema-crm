/** WhatsApp customer-service window: free-form messages only within 24 h of the last inbound. */
export const WINDOW_MS = 24 * 60 * 60 * 1000

export function isWindowOpen(lastInboundAt: Date | null | undefined, now = new Date()): boolean {
  return !!lastInboundAt && now.getTime() - lastInboundAt.getTime() < WINDOW_MS
}

/** Free text allowed? Website chat has no provider window; Meta channels allow 24 h (FR-INBOX-05). */
export function canSendFreeText(channel: string, lastInboundAt: Date | null | undefined, now = new Date()) {
  return channel === 'webchat' || isWindowOpen(lastInboundAt, now)
}

/** Only WhatsApp has approved message templates. */
export const supportsTemplates = (channel: string) => channel === 'whatsapp'

/** Whole-message opt-out keywords (SEC-CONT-5): " Stop " opts out, "tolong stop dulu" does not. */
const OPT_OUT = new Set(['stop', 'berhenti', 'unsubscribe'])

export function isOptOutMessage(text: string | null | undefined): boolean {
  if (!text) return false
  return OPT_OUT.has(text.trim().toLowerCase().replace(/[.!]+$/, ''))
}

export { fillVariables } from '../../shared/utils/variables'
