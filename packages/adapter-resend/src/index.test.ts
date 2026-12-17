import { describe, expect, it } from 'vitest';
import { createConsoleMailer, createResendMailer, ResendError } from './index';

const message = {
	to: 'kunde@example.ch',
	replyTo: 'hallo@example.ch',
	subject: 'Rechnung INV-2026-001 von Studio',
	text: 'Guten Tag',
	attachments: [
		{ filename: 'INV-2026-001.pdf', mime: 'application/pdf', bytes: new Uint8Array([1, 2, 3]) }
	]
};

describe('createResendMailer', () => {
	it('posts the message with base64 attachments and returns the provider id', async () => {
		const calls: { url: string; init: RequestInit }[] = [];
		const mailer = createResendMailer({
			apiKey: 'test-key',
			from: 'Offertio <rechnungen@example.ch>',
			fetch: (async (url: string | URL | Request, init?: RequestInit) => {
				calls.push({ url: String(url), init: init ?? {} });
				return new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 });
			}) as typeof fetch
		});
		const result = await mailer.send(message);
		expect(result).toEqual({ messageId: 'msg_1' });
		expect(calls[0]?.url).toBe('https://api.resend.com/emails');
		const headers = calls[0]?.init.headers as Record<string, string>;
		expect(headers['authorization']).toBe('Bearer test-key');
		const body = JSON.parse(String(calls[0]?.init.body)) as Record<string, unknown>;
		expect(body).toMatchObject({
			from: 'Offertio <rechnungen@example.ch>',
			to: ['kunde@example.ch'],
			reply_to: 'hallo@example.ch',
			subject: message.subject,
			attachments: [
				{ filename: 'INV-2026-001.pdf', content: 'AQID', content_type: 'application/pdf' }
			]
		});
	});

	it('throws a ResendError with the status on failure', async () => {
		const mailer = createResendMailer({
			apiKey: 'k',
			from: 'a@b.ch',
			fetch: (async () =>
				new Response('{"message":"invalid from"}', { status: 422 })) as typeof fetch
		});
		await expect(mailer.send(message)).rejects.toBeInstanceOf(ResendError);
	});

	it('console mailer logs instead of sending', async () => {
		const lines: string[] = [];
		const result = await createConsoleMailer((l) => lines.push(l)).send(message);
		expect(result.messageId).toBe('console-1');
		expect(lines[0]).toContain('kunde@example.ch');
	});
});
