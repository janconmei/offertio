import { describe, expect, it } from 'vitest';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import { seedOrganisation, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { sendFeedback } from './feedback';

const scope = testScope();
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
const base = {
	to: 'team@example.ch',
	senderEmail: 'anna@example.ch',
	kind: 'problem' as const,
	message: 'Der Knopf fehlt.',
	page: '/dokumente',
	userAgent: 'Testbrowser',
	images: []
};

function setup(mail?: null) {
	const ctx = testContext({
		clock: fixedClock('2026-11-10T10:30:00Z'),
		...(mail === null ? { mail: null } : {})
	});
	seedOrganisation(ctx);
	return ctx;
}

describe('sendFeedback()', () => {
	it('tells who wrote it, when and from where, and replies go to the sender', async () => {
		const ctx = setup();
		unwrap(await sendFeedback(ctx, scope, base));
		const mail = ctx.mail!.sent[0]!;
		expect(mail.to).toBe('team@example.ch');
		expect(mail.replyTo).toBe('anna@example.ch');
		expect(mail.subject).toBe('Offertio Feedback: Problem von Studio Muster');
		expect(mail.text).toContain('Der Knopf fehlt.');
		expect(mail.text).toContain('anna@example.ch');
		expect(mail.text).toContain('Studio Muster');
		expect(mail.text).toContain('10.11.2026');
		expect(mail.text).toContain('11:30');
		expect(mail.text).toContain('/dokumente');
	});

	it('attaches images under a name that matches their real type', async () => {
		const ctx = setup();
		unwrap(await sendFeedback(ctx, scope, { ...base, images: [png] }));
		expect(ctx.mail!.sent[0]!.attachments[0]).toMatchObject({
			filename: 'screenshot-1.png',
			mime: 'image/png'
		});
	});

	it('refuses anything that is not an image', async () => {
		const ctx = setup();
		const result = await sendFeedback(ctx, scope, {
			...base,
			images: [new TextEncoder().encode('<script>')]
		});
		expect(result.ok).toBe(false);
		expect(ctx.mail!.sent).toHaveLength(0);
	});

	it('says plainly when sending is not set up yet', async () => {
		for (const [ctx, input] of [
			[setup(null), base],
			[setup(), { ...base, to: null }]
		] as const) {
			const result = await sendFeedback(ctx, scope, input);
			expect(result.ok).toBe(false);
			if (!result.ok) expect(result.error.code).toBe('precondition_failed');
		}
	});
});
