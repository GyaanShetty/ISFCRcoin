import { createTransport } from 'nodemailer'

export type Mailer = (m: { to: string; subject: string; text: string }) => Promise<void>

/** Null until the instructor sets SMTP_URL and MAIL_FROM. */
export function makeMailer(url?: string, from?: string): Mailer | null {
  if (!url || !from) return null
  const transport = createTransport(url)
  return async (m) => { await transport.sendMail({ from, ...m }) }
}
