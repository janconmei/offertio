import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createSmtpMailer } from './index';

const message = {
	to: 'kunde@example.ch',
	replyTo: 'hallo@example.ch',
	subject: 'Rechnung INV-2026-001 über CHF 100',
	text: 'Guten Tag',
	attachments: [
		{ filename: 'INV-2026-001.pdf', mime: 'application/pdf', bytes: new Uint8Array([1, 2, 3]) }
	]
};

let server: Server | null = null;
afterEach(() => server?.close());

/** A mail server of a few lines: says yes to everything and keeps what it was told. */
async function fakeServer(options: { refuseRecipient?: boolean } = {}) {
	const commands: string[] = [];
	let body = '';
	server = createServer((socket) => {
		let inData = false;
		socket.setEncoding('utf8');
		socket.write('220 test ready\r\n');
		socket.on('error', () => undefined);
		socket.on('data', (chunk: string) => {
			if (inData) {
				body += chunk;
				if (body.endsWith('\r\n.\r\n')) {
					inData = false;
					socket.write('250 queued\r\n');
				}
				return;
			}
			const line = chunk.trim();
			commands.push(line);
			if (/^EHLO/.test(line)) socket.write('250 test\r\n');
			else if (/^RCPT/.test(line) && options.refuseRecipient) socket.write('550 unknown user\r\n');
			else if (/^DATA/.test(line)) {
				inData = true;
				socket.write('354 go ahead\r\n');
			} else if (/^QUIT/.test(line)) socket.end('221 bye\r\n');
			else socket.write('250 ok\r\n');
		});
	});
	await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('no port');
	return { port: address.port, commands, body: () => body };
}

describe('createSmtpMailer', () => {
	it('sends text and attachment with the instance as sender and the organisation as reply-to', async () => {
		const smtp = await fakeServer();
		const mailer = createSmtpMailer({
			host: '127.0.0.1',
			port: smtp.port,
			from: 'Offertio <noreply@example.ch>',
			allowPlaintext: true
		});
		const result = await mailer.send(message);
		expect(result.messageId).toMatch(/@example\.ch>$/);
		expect(smtp.commands).toContain('MAIL FROM:<noreply@example.ch>');
		expect(smtp.commands).toContain('RCPT TO:<kunde@example.ch>');
		expect(smtp.body()).toContain('Reply-To: hallo@example.ch');
		expect(smtp.body()).toContain('filename=INV-2026-001.pdf');
		expect(smtp.body()).toContain('AQID');
	});

	it('does not send over an unencrypted connection unless told to', async () => {
		const smtp = await fakeServer();
		const mailer = createSmtpMailer({ host: '127.0.0.1', port: smtp.port, from: 'a@b.ch' });
		await expect(mailer.send(message)).rejects.toThrow();
		expect(smtp.body()).toBe('');
	});

	it('passes on a refusal', async () => {
		const smtp = await fakeServer({ refuseRecipient: true });
		const mailer = createSmtpMailer({
			host: '127.0.0.1',
			port: smtp.port,
			from: 'a@b.ch',
			allowPlaintext: true
		});
		await expect(mailer.send(message)).rejects.toThrow(/550/);
	});

	it('cannot be made to add headers or recipients', async () => {
		const smtp = await fakeServer();
		const mailer = createSmtpMailer({
			host: '127.0.0.1',
			port: smtp.port,
			from: 'a@b.ch',
			allowPlaintext: true
		});
		await mailer.send({ ...message, subject: 'Hallo\r\nBcc: opfer@example.ch' });
		expect(smtp.body()).not.toMatch(/^Bcc:/m);
		expect(smtp.commands.filter((c) => c.startsWith('RCPT'))).toHaveLength(1);
	});
});
