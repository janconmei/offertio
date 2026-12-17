import type { MailMessage, Mailer } from '@offertio/core';
import { createTransport } from 'nodemailer';

/**
 * @offertio/adapter-smtp: the mail port over any SMTP server, so an instance can send
 * through the mailbox it already has. The connection must be encrypted: directly on port
 * 465, with STARTTLS on every other port.
 */
export interface SmtpMailerOptions {
	host: string;
	port: number;
	user?: string | undefined;
	password?: string | undefined;
	/** Sender, e.g. "Offertio <noreply@example.ch>". Replies go to the organisation. */
	from: string;
	/** Only for a mail catcher in the local network, never for a real server. */
	allowPlaintext?: boolean;
}

const TIMEOUT_MS = 20_000;

export function createSmtpMailer(options: SmtpMailerOptions): Mailer {
	const direct = options.port === 465;
	const transport = createTransport({
		host: options.host,
		port: options.port,
		secure: direct,
		requireTLS: !direct && !options.allowPlaintext,
		ignoreTLS: options.allowPlaintext ?? false,
		...(options.user ? { auth: { user: options.user, pass: options.password ?? '' } } : {}),
		// A wrong host must fail while the user is still looking at the dialog.
		connectionTimeout: TIMEOUT_MS,
		greetingTimeout: TIMEOUT_MS,
		socketTimeout: TIMEOUT_MS,
		// Attachments are bytes only; nothing may make the server read files or addresses.
		disableFileAccess: true,
		disableUrlAccess: true
	});
	return {
		async send(message: MailMessage) {
			const info = await transport.sendMail({
				from: options.from,
				to: message.to,
				...(message.replyTo ? { replyTo: message.replyTo } : {}),
				subject: message.subject,
				text: message.text,
				attachments: message.attachments.map((a) => ({
					filename: a.filename,
					content: Buffer.from(a.bytes.buffer, a.bytes.byteOffset, a.bytes.byteLength),
					contentType: a.mime
				}))
			});
			return { messageId: info.messageId ?? null };
		}
	};
}
