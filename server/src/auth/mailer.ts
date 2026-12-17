import nodemailer from 'nodemailer';
import { config } from '../config';

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(email: Email): Promise<void>;
}

/** Development fallback: prints emails to the server console instead of sending them. */
export const consoleMailer: Mailer = {
  async send(email) {
    console.log(`\n--- Email to ${email.to} ---\nSubject: ${email.subject}\n\n${email.text}\n----------------------\n`);
  },
};

export function smtpMailer(smtpUrl: string, from: string): Mailer {
  const transport = nodemailer.createTransport(smtpUrl);
  return {
    async send(email) {
      await transport.sendMail({ from, ...email });
    },
  };
}

export function createMailer(): Mailer {
  if (config.smtpUrl) return smtpMailer(config.smtpUrl, config.emailFrom);
  if (config.isProduction) {
    console.warn('SMTP_URL is not set: sign-in codes will only be logged, not emailed.');
  }
  return consoleMailer;
}

export function verifyEmailEmail(to: string, code: string, ttlMinutes: number): Email {
  return {
    to,
    subject: `Confirm your Steamlo email: ${code}`,
    text: `Welcome to Steamlo! Enter this code to confirm your email and finish creating your account:\n\n${code}\n\nIt expires in ${ttlMinutes} minutes. If you didn't sign up, you can ignore this email.`,
    html: `<p>Welcome to Steamlo! Enter this code to confirm your email and finish creating your account:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px;font-family:monospace">${code}</p>
<p>It expires in ${ttlMinutes} minutes. If you didn't sign up, you can ignore this email.</p>`,
  };
}

export function signInCodeEmail(to: string, code: string, ttlMinutes: number): Email {
  return {
    to,
    subject: `Your Steamlo sign-in code: ${code}`,
    text: `Your Steamlo sign-in code is ${code}\n\nIt expires in ${ttlMinutes} minutes. If you didn't request it, you can ignore this email.`,
    html: `<p>Your Steamlo sign-in code is</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px;font-family:monospace">${code}</p>
<p>It expires in ${ttlMinutes} minutes. If you didn't request it, you can ignore this email.</p>`,
  };
}
