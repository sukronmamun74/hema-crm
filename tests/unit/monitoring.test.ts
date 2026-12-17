import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildEvent, configureMonitoring, heartbeat, parseDsn, reportError, scrub } from '../../server/services/monitoring'

describe('monitoring', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    configureMonitoring({ service: 'app' })
  })

  it('parses Sentry/GlitchTip DSNs and rejects others', () => {
    expect(parseDsn('https://abc123@glitchtip.example.com/7')).toEqual({ envelopeUrl: 'https://glitchtip.example.com/api/7/envelope/', auth: 'Sentry sentry_version=7, sentry_key=abc123, sentry_client=hema-crm/1.0' })
    expect(parseDsn('http://abc@host/7')).toBeNull()
    expect(parseDsn('https://host/7')).toBeNull()
    expect(parseDsn('not a url')).toBeNull()
    expect(parseDsn('')).toBeNull()
  })

  it('scrubs personal data and secrets from messages', () => {
    const s = scrub('send to +62 812-3456-7890 / budi@mail.com failed, key sk-ant-api03-abcdefghijklmnop, token AbCdEfGhIjKlMnOpQrStUvWxYz0123456789')
    expect(s).not.toMatch(/812|budi@|sk-ant|AbCdEf/)
    expect(s).toContain('[number]')
    expect(s).toContain('[email]')
  })

  it('builds an event with a scrubbed exception and no request data', () => {
    configureMonitoring({ dsn: 'https://k@h.example.com/1', environment: 'staging', release: 'v1', service: 'worker' })
    const e = buildEvent('error', { error: new Error('contact 6281234567890 not found') }, { queue: 'inbound' }) as { exception: { values: { value: string }[] }, tags: Record<string, string>, environment: string }
    expect(e.exception.values[0].value).toBe('contact [number] not found')
    expect(e.tags).toEqual({ service: 'worker', queue: 'inbound' })
    expect(e.environment).toBe('staging')
    expect(JSON.stringify(e)).not.toMatch(/cookie|authorization|request/i)
  })

  it('sends the same error at most once a minute and nothing when unconfigured', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetchMock)
    reportError(new Error('x'))
    expect(fetchMock).not.toHaveBeenCalled()
    configureMonitoring({ dsn: 'https://k@h.example.com/1', service: 'app' })
    reportError(new Error('dup-test'))
    reportError(new Error('dup-test'))
    await new Promise(r => setTimeout(r, 0))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://h.example.com/api/1/envelope/')
    expect(String(init.body).split('\n')).toHaveLength(3)
  })

  it('heartbeat only calls https URLs', async () => {
    const fetchMock = vi.fn(async () => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    expect(await heartbeat(undefined)).toBe(false)
    expect(await heartbeat('http://kuma/api/push/x')).toBe(false)
    expect(await heartbeat('https://kuma.example.com/api/push/abc')).toBe(true)
    expect(String((fetchMock.mock.calls[0] as unknown as [URL])[0])).toBe('https://kuma.example.com/api/push/abc?status=up&msg=OK')
  })

  it('sends only the type for errors that quote their input (litar 4 L-7)', () => {
    let syn = new Error('unset')
    try {
      JSON.parse('{"phone":"081234567890","name":"Budi Santoso"')
    } catch (e) {
      syn = e as Error
    }
    const ev1 = buildEvent('error', { error: syn }) as { exception: { values: { value: string }[] } }
    expect(ev1.exception.values[0]!.value).toBe('syntax error in input')
    const pg = Object.assign(new Error('duplicate key value violates unique constraint, Key (email)=(budi@contoh.id)'), { code: '23505' })
    const ev2 = buildEvent('error', { error: pg }) as { exception: { values: { value: string }[] } }
    expect(ev2.exception.values[0]!.value).toBe('database error (SQLSTATE 23505)')
    expect(JSON.stringify(ev2)).not.toContain('budi@')
  })
})
