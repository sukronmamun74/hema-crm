import { Writable } from 'node:stream'
import pino from 'pino'
import { describe, expect, it } from 'vitest'
import { REDACT_PATHS } from '../../server/utils/logger'

function capture() {
  const lines: string[] = []
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString())
      cb()
    }
  })
  const log = pino({ redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, stream)
  return { log, lines }
}

describe('logger redaction (security.md §11)', () => {
  it('redacts secrets and personal data', () => {
    const { log, lines } = capture()
    log.info({
      password: 'hunter2',
      access_token: 'EAAG-secret',
      headers: { authorization: 'Bearer abc', cookie: 'nuxt-session=xyz' },
      contact: { phone: '+6281234567890', email: 'budi@example.com' },
      message: { text: 'nomor saya 0812...' }
    }, 'test')

    const out = lines.join('')
    for (const leaked of ['hunter2', 'EAAG-secret', 'Bearer abc', 'nuxt-session=xyz', '+6281234567890', 'budi@example.com', 'nomor saya']) {
      expect(out).not.toContain(leaked)
    }
    expect(out).toContain('[redacted]')
  })
})
