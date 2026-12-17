import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { unwrap } from '../shared/result';
import { isFollowUpOverdue } from '../crosscutting/crm';
import { seedOrganisation, testClientInput, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from './clients';
import { deleteClient } from './master-data';
import { addActivity, createFollowUp, updateFollowUp } from './crm';

const scope = testScope();

describe('crm', () => {
	it('adds notes to the timeline and manages follow-ups', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const note = unwrap(
			await addActivity(ctx, scope, {
				clientId: client.id,
				type: 'call',
				content: 'Rückruf wegen Offerte'
			})
		);
		expect(note.occurredAt).toBe('2026-03-01T10:00:00.000Z');
		expect(note.createdBy).toBe(scope.memberId);
		expect((await ctx.repos.activities.listByClient(scope, client.id)).map((a) => a.type)).toEqual([
			'call'
		]);

		const followUp = unwrap(
			await createFollowUp(ctx, scope, {
				clientId: client.id,
				dueOn: isoDate('2026-03-10'),
				description: 'Nachfassen'
			})
		);
		expect(followUp.status).toBe('pending');
		expect(isFollowUpOverdue(followUp, isoDate('2026-03-11'))).toBe(true);
		expect((await ctx.repos.followUps.listPending(scope)).map((f) => f.id)).toEqual([followUp.id]);
		const done = unwrap(
			await updateFollowUp(ctx, scope, { followUpId: followUp.id, status: 'done' })
		);
		expect(done.status).toBe('done');
		expect(await ctx.repos.followUps.listPending(scope)).toEqual([]);
		expect(isFollowUpOverdue(done, isoDate('2026-03-11'))).toBe(false);

		// Unknown documents and trashed clients are refused.
		expect(
			(
				await addActivity(ctx, scope, {
					clientId: client.id,
					type: 'note',
					content: 'x',
					documentId: '00000000-0000-7000-8000-00000000ffff' as never
				})
			).ok
		).toBe(false);
		unwrap(await deleteClient(ctx, scope, { clientId: client.id }));
		expect(
			(await addActivity(ctx, scope, { clientId: client.id, type: 'note', content: 'x' })).ok
		).toBe(false);
	});
});
