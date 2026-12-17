import { z } from 'zod';
import { domainError, err, ok, type Result } from '../shared/result';
import { memberFullName } from '../entities/organisation';
import type { MailAttachment } from '../ports/mail';
import type { Scope, UseCaseContext } from '../ports';
import { detectMime } from './uploads';

export const FEEDBACK_KINDS = ['problem', 'idea', 'question'] as const;
export const FeedbackKindSchema = z.enum(FEEDBACK_KINDS);
export type FeedbackKind = z.infer<typeof FeedbackKindSchema>;

const KIND_LABELS: Record<FeedbackKind, string> = {
	problem: 'Problem',
	idea: 'Idee',
	question: 'Frage'
};

const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };

export interface SendFeedbackInput {
	/** The team's address from the deployment; null until it is set up. */
	to: string | null;
	senderEmail: string | null;
	kind: FeedbackKind;
	message: string;
	page: string | null;
	userAgent: string | null;
	images: readonly Uint8Array[];
}

const zurichTime = new Intl.DateTimeFormat('de-CH', {
	timeZone: 'Europe/Zurich',
	day: '2-digit',
	month: '2-digit',
	year: 'numeric',
	hour: '2-digit',
	minute: '2-digit'
});

/** Mails a user's message to the team: who, when, from where, with their screenshots. */
export async function sendFeedback(
	ctx: UseCaseContext,
	scope: Scope,
	input: SendFeedbackInput
): Promise<Result<{ sent: true }>> {
	if (!ctx.mail || !input.to) {
		return err(
			domainError('precondition_failed', 'Feedback delivery is not configured', {
				hint: 'Das Feedback-Formular ist noch nicht aktiv. Bitte schreib uns vorerst direkt.'
			})
		);
	}

	const attachments: MailAttachment[] = [];
	for (const [index, bytes] of input.images.entries()) {
		const mime = detectMime(bytes);
		const extension = mime ? EXTENSIONS[mime] : undefined;
		if (!mime || !extension) {
			return err(
				domainError('precondition_failed', 'Only PNG and JPEG images are accepted', {
					hint: 'Bitte nur Bilder im Format PNG oder JPEG anhängen.'
				})
			);
		}
		attachments.push({ filename: `screenshot-${index + 1}.${extension}`, mime, bytes });
	}

	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));
	const member = await ctx.repos.members.findById(scope, scope.memberId);
	const name = member ? memberFullName(member) : '';

	const details = [
		`Art: ${KIND_LABELS[input.kind]}`,
		`Von: ${[name, input.senderEmail].filter(Boolean).join(', ') || 'unbekannt'}`,
		`Firma: ${organisation.name}`,
		`Zeit: ${zurichTime.format(ctx.clock.now())}`,
		`Seite: ${input.page ?? 'unbekannt'}`,
		`Browser: ${input.userAgent ?? 'unbekannt'}`
	];

	try {
		await ctx.mail.send({
			to: input.to,
			replyTo: input.senderEmail,
			subject: `Offertio Feedback: ${KIND_LABELS[input.kind]} von ${organisation.name}`,
			text: `${input.message}\n\n---\n${details.join('\n')}`,
			attachments
		});
	} catch (error) {
		// Only the error class reaches the log: provider bodies can echo addresses.
		console.error('[mail] feedback failed', error instanceof Error ? error.name : 'unknown');
		return err(
			domainError('precondition_failed', 'Mail provider rejected the message', {
				hint: 'Das Feedback konnte nicht gesendet werden. Bitte später nochmals versuchen.'
			})
		);
	}
	return ok({ sent: true });
}
