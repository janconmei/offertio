/**
 * Outgoing e-mail. The adapter (SMTP or Resend) owns transport and the sender address;
 * the core decides recipient, subject, text and attachments, and logs every send.
 */
export interface MailAttachment {
	filename: string;
	mime: string;
	bytes: Uint8Array;
}

export interface MailMessage {
	to: string;
	/** The organisation's address, so customer replies reach the freelancer. */
	replyTo: string | null;
	subject: string;
	text: string;
	attachments: MailAttachment[];
}

export interface Mailer {
	send(message: MailMessage): Promise<{ messageId: string | null }>;
}
