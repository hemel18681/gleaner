import { Inject, Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { Clock, CLOCK } from '../common/clock';
import { AppConfig, CONFIG } from '../config';
import { DB, Db } from '../db/db';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export type MailResult = { status: 'sent' } | { status: 'failed'; error: string } | { status: 'not_configured' };

/**
 * Sends email through SMTP_URL when it is set. Without it, nothing leaves the server:
 * the mail is recorded in the mail log and, outside production, its text goes to the
 * API's own log so a developer can follow a reset or invite link.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');
  private readonly transport?: Transporter;
  /** The last messages, kept only in tests so they can follow links. */
  readonly testOutbox: Mail[] = [];

  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    if (config.mail.smtpUrl) this.transport = createTransport(config.mail.smtpUrl);
  }

  get configured() {
    return this.transport !== undefined;
  }

  async send(mail: Mail): Promise<MailResult> {
    if (this.config.env === 'test') this.testOutbox.push(mail);
    let result: MailResult;
    if (!this.transport) {
      result = { status: 'not_configured' };
      if (!this.config.isProd) this.logger.log(`No SMTP_URL, so this email was not sent.\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}`);
      else this.logger.warn(`No SMTP_URL, so an email to ${mail.to} was not sent: ${mail.subject}`);
    } else {
      try {
        await this.transport.sendMail({ from: this.config.mail.from, to: mail.to, subject: mail.subject, text: mail.text });
        result = { status: 'sent' };
      } catch (err) {
        result = { status: 'failed', error: friendlyMailError(err) };
        this.logger.error(`Email to ${mail.to} failed: ${result.error}`);
      }
    }
    await this.db.query('insert into mail_log (at, to_address, subject, status, error) values ($1, $2, $3, $4, $5)', [
      this.clock.now(),
      mail.to,
      mail.subject.slice(0, 200),
      result.status,
      result.status === 'failed' ? result.error : null,
    ]);
    return result;
  }

  /** What Settings shows: whether email works, and the sender. Never the server's password. */
  status() {
    let server: string | null = null;
    if (this.config.mail.smtpUrl) {
      try {
        server = new URL(this.config.mail.smtpUrl).host;
      } catch {
        server = 'set';
      }
    }
    return { configured: this.configured, from: this.config.mail.from, server };
  }
}

function friendlyMailError(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  if (e.code === 'EAUTH') return 'The mail server refused the user name or password in SMTP_URL.';
  if (e.code === 'ECONNECTION' || e.code === 'ECONNREFUSED') return 'Could not connect to the mail server in SMTP_URL.';
  if (e.code === 'ETIMEDOUT') return 'The mail server did not answer in time.';
  if (e.responseCode) return `The mail server answered ${e.responseCode}.`;
  return e.message?.slice(0, 200) ?? 'The email could not be sent.';
}
