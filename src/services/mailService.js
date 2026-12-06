// Transactional email (password reset). Uses SMTP when configured.
// Without SMTP the reset link is only printed to the server console in development — never exposed in production.
import nodemailer from 'nodemailer';
import config from '../utils/config.js';

let transporter = null;

export const isMailConfigured = () => Boolean(config.smtp.host);

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined
    });
  }
  return transporter;
}

export async function sendPasswordResetEmail(to, name, link) {
  if (!isMailConfigured()) {
    if (!config.isProduction) console.log(`\n[mail:dev] Password reset link for ${to}:\n${link}\n`);
    else console.warn('[mail] SMTP is not configured; password reset email could not be sent.');
    return { sent: false };
  }
  await getTransporter().sendMail({
    from: config.smtp.from, to,
    subject: 'Atur ulang password AYAKA API Anda',
    text: `Halo ${name},\n\nGunakan link di bawah untuk mengatur ulang password AYAKA API Anda. Link berlaku selama 30 menit.\n\n${link}\n\nJika Anda tidak meminta ini, abaikan email ini.`,
    html: `<div style="font-family:Inter,Arial,sans-serif;background:#080808;color:#fff;padding:32px"><h2 style="margin:0 0 16px">AYAKA API</h2><p>Halo ${name.replace(/[<>&]/g, '')},</p><p>Gunakan tombol di bawah untuk mengatur ulang password Anda. Link berlaku selama 30 menit.</p><p><a href="${link}" style="display:inline-block;background:#fff;color:#000;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Atur ulang password</a></p><p style="color:#999">Jika Anda tidak meminta ini, abaikan email ini.</p></div>`
  });
  return { sent: true };
}
