// Transactional email. No provider is wired yet (Resend/Brevo comes with Fase 2).
// Until then: in development the link is logged so flows can be tested; in production nothing
// is logged (the link is a secret) and callers get `false`, so the UI can show the link to an admin
// instead (invites) or explain that reset needs an admin (password reset).
export interface MailMessage { to: string, subject: string, text: string, link?: string }

export async function sendMail(msg: MailMessage): Promise<boolean> {
  if (import.meta.dev) {
    useLogger().info({ to: '[redacted]', subject: msg.subject, devLink: msg.link }, 'mail (dev only, not sent)')
    return true
  }
  useLogger().warn({ subject: msg.subject }, 'mail not sent: no email provider configured')
  return false
}
