/** Human-readable message from a $fetch / createError failure. */
export function errorMessage(err: unknown, fallback = 'Terjadi kesalahan. Coba lagi.'): string {
  const e = err as { data?: { statusMessage?: string, message?: string, data?: { issues?: { message: string }[] } }, statusMessage?: string }
  const issue = e?.data?.data?.issues?.[0]?.message
  return issue || e?.data?.statusMessage || e?.statusMessage || fallback
}

/** Only allow same-site relative redirects (no open redirect via ?redirect=). */
// Browsers strip tabs/newlines and treat "\\" like "/", so "/\t/evil.com" or "/\\evil.com" would
// become protocol-relative; reject control characters and backslashes outright.
export function safeRedirect(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback
  return value
}
