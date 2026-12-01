import { randomUUID } from 'node:crypto';
import { type Queryable, timestamp } from '../../db/db.js';
import { unseal } from './crypto.js';

/**
 * One way to send an email, for every caller: the platform's configured provider (SendGrid or Resend, over HTTPS),
 * attachments included, and one row in email_delivery_logs per recipient with what the provider said. A message is
 * SENT only when the provider accepted it; with no usable provider the result is NOT_CONFIGURED and nothing is logged
 * as sent. SMTP and SES need a mail library this build does not include, so they are reported as not configured.
 */
export interface Attachment { filename: string; contentType: string; content: Buffer }
export interface Mail {
  to: string[];
  subject: string;
  html: string;
  attachments?: Attachment[];
  templateCode: string;
  tenantId?: string | null;
  /** A specific provider; otherwise the default enabled one. */
  providerId?: string;
}
export interface MailResult { status: 'SENT' | 'FAILED' | 'NOT_CONFIGURED'; detail: string | null; providerId: string | null; logIds: string[] }

const ADAPTERS = ['sendgrid', 'resend'];

export async function sendEmail(db: Queryable, mail: Mail): Promise<MailResult> {
  const [provider] = mail.providerId
    ? await db.query('SELECT * FROM platform_email_providers WHERE id = ? AND is_enabled = 1', [mail.providerId])
    : await db.query('SELECT * FROM platform_email_providers WHERE is_enabled = 1 ORDER BY is_default DESC, created_at LIMIT 1');
  if (!provider) return { status: 'NOT_CONFIGURED', detail: 'No email provider is configured (Super Admin → Email).', providerId: null, logIds: [] };
  if (!ADAPTERS.includes(provider.adapter)) {
    return { status: 'NOT_CONFIGURED', detail: `Email through ${provider.adapter} is not available in this build; use a SendGrid or Resend provider.`, providerId: provider.id, logIds: [] };
  }
  const key = provider.password_enc ? unseal(provider.password_enc) : '';
  if (!key) return { status: 'NOT_CONFIGURED', detail: `Email provider ${provider.label} has no API key saved.`, providerId: provider.id, logIds: [] };

  const files = mail.attachments ?? [];
  const request = provider.adapter === 'sendgrid'
    ? fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST', signal: AbortSignal.timeout(30_000), headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        personalizations: [{ to: mail.to.map((email) => ({ email })) }], from: { email: provider.from_address, name: provider.from_name },
        subject: mail.subject, content: [{ type: 'text/html', value: mail.html }],
        ...(files.length ? { attachments: files.map((f) => ({ content: f.content.toString('base64'), filename: f.filename, type: f.contentType, disposition: 'attachment' })) } : {}),
      }),
    })
    : fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(30_000), headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: `${provider.from_name} <${provider.from_address}>`, to: mail.to, subject: mail.subject, html: mail.html,
        ...(files.length ? { attachments: files.map((f) => ({ filename: f.filename, content: f.content.toString('base64') })) } : {}),
      }),
    });

  let status: 'SENT' | 'FAILED' = 'FAILED';
  let detail: string | null = null;
  try {
    const res = await request;
    status = res.ok ? 'SENT' : 'FAILED';
    if (!res.ok) detail = `${provider.adapter} answered ${res.status}`;
  } catch (e: any) {
    detail = String(e?.message ?? e).slice(0, 200);
  }
  const logIds: string[] = [];
  for (const to of mail.to) {
    const id = randomUUID();
    logIds.push(id);
    await db.run(
      'INSERT INTO email_delivery_logs (id, tenant_id, recipient_email, template_code, subject, status, error_message, provider_code, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, mail.tenantId ?? null, to.slice(0, 190), mail.templateCode, mail.subject.slice(0, 255), status, detail, provider.id, timestamp()],
    );
  }
  return { status, detail, providerId: provider.id, logIds };
}
