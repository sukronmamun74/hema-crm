// Single pass, so a contact named "{{cs}}" is inserted literally and never expanded again
// (SEC-INBOX-10). Output is always rendered as text, never as HTML.
export function fillVariables(body: string, vars: { nama?: string | null, cs?: string | null }) {
  return body.replace(/\{\{(nama|cs)\}\}/g, (_, key: 'nama' | 'cs') =>
    key === 'nama' ? (vars.nama?.trim() || 'Kak') : (vars.cs?.trim() || ''))
}
