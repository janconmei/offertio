import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { isFollowUpOverdue } from './crm';

describe('isFollowUpOverdue()', () => {
	const today = isoDate('2026-03-01');

	it('only pending follow-ups with a past due date are overdue', () => {
		expect(isFollowUpOverdue({ status: 'pending', dueOn: isoDate('2026-02-28') }, today)).toBe(
			true
		);
		expect(isFollowUpOverdue({ status: 'pending', dueOn: isoDate('2026-03-01') }, today)).toBe(
			false
		);
		expect(isFollowUpOverdue({ status: 'done', dueOn: isoDate('2026-01-01') }, today)).toBe(false);
		expect(isFollowUpOverdue({ status: 'skipped', dueOn: isoDate('2026-01-01') }, today)).toBe(
			false
		);
	});
});
