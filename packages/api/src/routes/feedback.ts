import { createRoute, z } from '@hono/zod-openapi';
import { FeedbackKindSchema, sendFeedback } from '@offertio/core';
import { createRouter } from '../lib/app';
import type { ApiDependencies } from '../lib/context';
import { createdResponses } from '../lib/errors';
import { named } from '../lib/schema';
import { respond } from '../lib/respond';

/** 1.3 MB of base64 is under 1 MB of image; three of them fit the host's 4.5 MB body limit. */
const MAX_IMAGE_BASE64 = 1_300_000;

const FeedbackInput = named(
	z.object({
		kind: FeedbackKindSchema,
		message: z.string().trim().min(1).max(5000),
		page: z.string().max(500).optional(),
		images: z.array(z.string().max(MAX_IMAGE_BASE64)).max(3).default([])
	}),
	'FeedbackInput'
);

const sendRoute = createRoute({
	method: 'post',
	path: '/feedback',
	tags: ['feedback'],
	summary: 'Send a message with screenshots to the team',
	request: { body: { content: { 'application/json': { schema: FeedbackInput } } } },
	responses: createdResponses(named(z.object({ sent: z.literal(true) }), 'FeedbackSent'), 'Sent')
});

function decode(base64: string): Uint8Array {
	try {
		return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
	} catch {
		// Not base64: empty bytes are refused by the type check in the use-case.
		return new Uint8Array();
	}
}

export const createFeedbackRouter = (deps: ApiDependencies) =>
	createRouter().openapi(sendRoute, async (c) => {
		const { kind, message, page, images } = c.req.valid('json');
		const result = await sendFeedback(c.var.ctx, c.var.scope, {
			to: deps.feedback?.recipient() ?? null,
			senderEmail: deps.feedback?.senderEmail(c.req.raw) ?? null,
			kind,
			message,
			page: page ?? null,
			userAgent: c.req.header('user-agent')?.slice(0, 300) ?? null,
			images: images.map(decode)
		});
		return respond(c, result, 201);
	});
