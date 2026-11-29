import {
  resolveBrandConfig,
  resolveSmtpEnv,
  type SmtpEnvResult,
} from '@jobcraft/shared';
import nodemailer from 'nodemailer';
import { ensureEnvLoaded } from './env';

export type SmtpConfig = SmtpEnvResult;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getSmtpConfig(): SmtpConfig {
  ensureEnvLoaded();
  return resolveSmtpEnv(process.env);
}

export async function sendEmailOtpMail(options: {
  to: string;
  code: string;
  expiresInMinutes: number;
}): Promise<void> {
  const cfg = getSmtpConfig();
  if (!cfg.smtpConfigured) {
    const details = [
      cfg.missingEnvVars.length > 0
        ? `missing: ${cfg.missingEnvVars.join(', ')}`
        : '',
      cfg.invalidEnvVars.length > 0
        ? `invalid: ${cfg.invalidEnvVars.join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('; ');
    throw new Error(`SMTP is not configured (${details}).`);
  }

  const brand = resolveBrandConfig(process.env);
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const subject = `${brand.productName} verification code: ${options.code}`;
  const text = [
    `Your ${brand.productName} sign-in verification code is:`,
    '',
    `  ${options.code}`,
    '',
    `This code expires in ${options.expiresInMinutes} minutes. If you did not request this sign-in code, you can ignore this email.`,
    '',
    `— ${brand.productName}${brand.companyName !== brand.productName ? ` (${brand.companyName})` : ''}`,
  ].join('\n');

  const safeProduct = escapeHtml(brand.productName);
  const safeCompany = escapeHtml(brand.companyName);
  const safeCode = escapeHtml(options.code);

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #DCE1E7;border-radius:12px;padding:28px;">
      <tr>
        <td>
          <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#1D4ED8;letter-spacing:0.02em;">${safeProduct}</p>
          <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#111827;">Your sign-in verification code</h1>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.55;color:#374151;">
            Enter the 6-digit code below to sign in to your workspace. This code remains valid for ${options.expiresInMinutes} minutes.
          </p>
          <div style="margin:0 0 20px;padding:16px 20px;background:#EEF1F4;border:1px solid #DCE1E7;border-radius:10px;text-align:center;">
            <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:0.25em;color:#111827;">${safeCode}</span>
          </div>
          <p style="margin:0;font-size:12px;line-height:1.5;color:#4B5563;">
            If you did not request this verification code, no action is needed.
          </p>
          <hr style="margin:20px 0;border:none;border-top:1px solid #DCE1E7;" />
          <p style="margin:0;font-size:12px;color:#4B5563;">${safeProduct} — ${safeCompany}</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  await transporter.sendMail({
    from: cfg.from,
    to: options.to,
    subject,
    text,
    html,
  });
}
