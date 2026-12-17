import type { MailMessage, Mailer } from '@offertio/core';

export type { MailMessage, Mailer } from '@offertio/core';

/**
 * @offertio/adapter-resend: the mail port over Resend's HTTP API. Plain fetch, no
 * SDK: one endpoint, one JSON body, and attachments as base64. `fetch` is
 * injectable for tests.
 */
export interface ResendMailerOptions {
	apiKey: string;
	/** Verified sender, e.g. "Offertio <rechnungen@example.ch>". Replies go to the organisation. */
	from: string;
	fetch?: typeof fetch;
	endpoint?: string;
}

export class ResendError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(`Resend ${status}: ${message}`);
		this.name = 'ResendError';
	}
}

function toBase64(bytes: Uint8Array): string {
	return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

export function createResendMailer(options: ResendMailerOptions): Mailer {
	const doFetch = options.fetch ?? fetch;
	const endpoint = options.endpoint ?? 'https://api.resend.com/emails';
	return {
		async send(message: MailMessage) {
			const response = await doFetch(endpoint, {
				method: 'POST',
				headers: {
					authorization: `Bearer ${options.apiKey}`,
					'content-type': 'application/json'
				},
				body: JSON.stringify({
					from: options.from,
					to: [message.to],
					...(message.replyTo ? { reply_to: message.replyTo } : {}),
					subject: message.subject,
					text: message.text,
					attachments: message.attachments.map((a) => ({
						filename: a.filename,
						content: toBase64(a.bytes),
						content_type: a.mime
					}))
				})
			});
			if (!response.ok) {
				const detail = (await response.text().catch(() => '')).slice(0, 300);
				throw new ResendError(response.status, detail || response.statusText);
			}
			const data = (await response.json().catch(() => null)) as { id?: string } | null;
			return { messageId: data?.id ?? null };
		}
	};
}

/** For local development: prints the mail instead of sending it. */
export function createConsoleMailer(log: (line: string) => void = console.log): Mailer {
	let counter = 0;
	return {
		async send(message: MailMessage) {
			counter += 1;
			log(
				`[mail] to=${message.to} subject=${JSON.stringify(message.subject)} attachments=${message.attachments.map((a) => a.filename).join(',')}`
			);
			return { messageId: `console-${counter}` };
		}
	};
}
