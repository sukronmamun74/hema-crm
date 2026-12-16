import { describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { decryptString, encryptString, randomToken, safeEqual, sha256 } from '../../server/utils/crypto'
import { isSameOriginRequest } from '../../server/utils/csrf'
import { safeRedirect } from '../../app/utils/errors'
import { passwordProblem } from '../../shared/utils/password-policy'
import { assignableRoles, can, requires2fa } from '../../shared/utils/permissions'

const key = randomBytes(32).toString('base64')

describe('crypto', () => {
  it('round-trips AES-GCM and uses a fresh IV each time', () => {
    const a = encryptString('JBSWY3DPEHPK3PXP', key)
    const b = encryptString('JBSWY3DPEHPK3PXP', key)
    expect(a).not.toBe(b)
    expect(decryptString(a, key)).toBe('JBSWY3DPEHPK3PXP')
  })

  it('rejects tampered ciphertext and wrong keys', () => {
    const enc = encryptString('rahasia', key)
    const parts = enc.split('.')
    const ct = Buffer.from(parts[3]!, 'base64url')
    ct[0] = ct[0]! ^ 1
    parts[3] = ct.toString('base64url')
    expect(() => decryptString(parts.join('.'), key)).toThrow()
    expect(() => decryptString(enc, randomBytes(32).toString('base64'))).toThrow()
  })

  it('rejects keys that are not 32 bytes', () => {
    expect(() => encryptString('x', randomBytes(16).toString('base64'))).toThrow()
  })

  it('creates unique tokens and stable hashes', () => {
    expect(randomToken()).not.toBe(randomToken())
    expect(randomToken().length).toBeGreaterThanOrEqual(43)
    expect(sha256('a')).toBe(sha256('a'))
    expect(safeEqual('abc', 'abc')).toBe(true)
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('csrf', () => {
  it('trusts Sec-Fetch-Site when present', () => {
    expect(isSameOriginRequest({ secFetchSite: 'same-origin' })).toBe(true)
    expect(isSameOriginRequest({ secFetchSite: 'cross-site', origin: 'http://app.test', host: 'app.test' })).toBe(false)
    expect(isSameOriginRequest({ secFetchSite: 'same-site' })).toBe(false)
  })

  it('falls back to comparing Origin with Host', () => {
    expect(isSameOriginRequest({ origin: 'https://crm.hema.id', host: 'crm.hema.id' })).toBe(true)
    expect(isSameOriginRequest({ origin: 'https://evil.example', host: 'crm.hema.id' })).toBe(false)
    expect(isSameOriginRequest({ host: 'crm.hema.id' })).toBe(false)
    expect(isSameOriginRequest({ origin: 'null', host: 'crm.hema.id' })).toBe(false)
  })
})

describe('safeRedirect', () => {
  it.each(['/', '/settings/team', '/inbox?x=1'])('allows %s', v => expect(safeRedirect(v)).toBe(v))
  it.each(['//evil.com', '/\\evil.com', '/\t/evil.com', '/\n/evil.com', 'https://evil.com', 'javascript:alert(1)', 42, undefined])(
    'blocks %s', v => expect(safeRedirect(v)).toBe('/')
  )
})

describe('password policy', () => {
  it('enforces length, common passwords and personal info', () => {
    expect(passwordProblem('pendek')).toBeTruthy()
    expect(passwordProblem('password123')).toBeTruthy()
    expect(passwordProblem('rina.cs@hema-2026', { email: 'rina.cs@hema.test' })).toBeTruthy()
    expect(passwordProblem('Kopi-Susu-Gula-Aren-9')).toBeNull()
    expect(passwordProblem('a'.repeat(129))).toBeTruthy()
  })
})

describe('permissions', () => {
  it('matches the RBAC matrix for team management', () => {
    expect(can('owner', 'team:manage')).toBe(true)
    expect(can('admin', 'team:manage')).toBe(true)
    expect(can('supervisor', 'team:manage')).toBe(false)
    expect(can('agent', 'team:view')).toBe(false)
    expect(can('viewer', 'audit:view')).toBe(false)
    expect(can(undefined, 'team:view')).toBe(false)
  })

  it('requires 2FA for privileged roles only', () => {
    expect(requires2fa('owner')).toBe(true)
    expect(requires2fa('admin')).toBe(true)
    expect(requires2fa('agent')).toBe(false)
  })

  it('never lets admins grant owner, and lower roles grant nothing', () => {
    expect(assignableRoles('owner')).toContain('owner')
    expect(assignableRoles('admin')).not.toContain('owner')
    expect(assignableRoles('supervisor')).toEqual([])
    expect(assignableRoles(undefined)).toEqual([])
  })
})
