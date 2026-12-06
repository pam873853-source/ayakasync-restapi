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
    subject: 'Reset your AYAKA API password',
    text: `Hi ${name},\n\nUse the link below to reset your AYAKA API password. It expires in 30 minutes.\n\n${link}\n\nIf you did not request this, you can ignore this email.`,
    html: `<div style="font-family:Inter,Arial,sans-serif;background:#080808;color:#fff;padding:32px"><h2 style="margin:0 0 16px">AYAKA API</h2><p>Hi ${name.replace(/[<>&]/g, '')},</p><p>Use the button below to reset your password. The link expires in 30 minutes.</p><p><a href="${link}" style="display:inline-block;background:#fff;color:#000;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Reset password</a></p><p style="color:#999">If you did not request this, you can ignore this email.</p></div>`
  });
  return { sent: true };
}
