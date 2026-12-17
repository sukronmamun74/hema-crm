import { describe, expect, it } from 'vitest'
import { toCsv } from '../../server/services/export'
import { suppressionHash } from '../../server/services/suppression'
import { isPublicAddress } from '../../server/services/webhooks'

describe('litar Fase 5C fixes', () => {
  it('neutralises formulas in CSV headers too (L-IMP-1)', () => {
    const out = toCsv({ headers: ['Baris', '=HYPERLINK("https://evil")'], rows: [[2, '@SUM(1)']] }).toString('utf8')
    expect(out).toContain('\'=HYPERLINK')
    expect(out).toContain('\'@SUM')
    expect(out).not.toMatch(/(^|,)"?=HYPERLINK/m)
  })
  it('suppression hashes are keyed, scoped and normalised (L-IMP-3)', () => {
    const a = suppressionHash('k1', 'ws1', 'email', 'Budi@Example.com ')
    expect(a).toBe(suppressionHash('k1', 'ws1', 'email', 'budi@example.com'))
    expect(a).not.toBe(suppressionHash('k2', 'ws1', 'email', 'budi@example.com'))
    expect(a).not.toBe(suppressionHash('k1', 'ws2', 'email', 'budi@example.com'))
    expect(suppressionHash('k1', 'ws1', 'phone', '+628123')).not.toContain('628123')
  })
  it('refuses IPv4-compatible and IPv4-translated IPv6 (L-OWH-2)', () => {
    expect(isPublicAddress('::7f00:1')).toBe(false)
    expect(isPublicAddress('::ffff:0:7f00:1')).toBe(false)
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true)
  })
})
