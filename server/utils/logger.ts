import pino from 'pino'

// Structured JSON logs with automatic redaction of secrets and personal data (security.md §11).
export const REDACT_PATHS = [
  'password', '*.password',
  'token', '*.token', 'access_token', '*.access_token',
  'authorization', '*.authorization', 'headers.authorization', 'headers.cookie',
  'cookie', '*.cookie',
  'phone', '*.phone', 'email', '*.email',
  'text', '*.text', 'body', '*.body',
  'from', '*.from', 'wa_id', '*.wa_id', 'phoneE164', '*.phoneE164', 'profileName', '*.profileName',
  'accessToken', '*.accessToken', 'accessTokenEnc', '*.accessTokenEnc'
]

let logger: pino.Logger | undefined

export function useLogger() {
  logger ??= pino({
    level: process.env.LOG_LEVEL ?? (import.meta.dev ? 'debug' : 'info'),
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    base: { service: 'hema-crm' }
  })
  return logger
}
