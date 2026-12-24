import { recordEmailLog } from '../src/db/portal.ts';
import type { EmailLog } from '../src/lib/types.ts';

interface SendEmailParams {
  batchId: string | null;
  to: string[];
  subject: string;
  bodyPreview: string;
}

export async function sendPortalEmail(params: SendEmailParams): Promise<EmailLog> {
  const recipients = Array.from(new Set(params.to.filter(Boolean).map((e) => e.toLowerCase())));
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || 'DoC Claims Portal <noreply@christuniversity.in>';

  let mode: 'RESEND' | 'DEV_LOG' = 'DEV_LOG';

  if (apiKey && recipients.length > 0) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: recipients,
          subject: params.subject,
          text: params.bodyPreview,
        }),
      });
      if (response.ok) {
        mode = 'RESEND';
      }
    } catch (err) {
      console.error('Resend API email send failed, falling back to DB log:', err);
    }
  }

  return recordEmailLog({
    batchId: params.batchId,
    recipients,
    subject: params.subject,
    bodyPreview: params.bodyPreview,
    mode,
  });
}
