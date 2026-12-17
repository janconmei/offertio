import { describe, expect, it } from 'vitest';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import {
	seedOrganisation,
	testClientInput,
	testMember,
	testOrganisation,
	testScope
} from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from './clients';
import { createPipeline } from './pipelines';
import { createDocument } from './documents/create-document';
import { finalizeDocument } from './documents/finalize-document';
import {
	createCatalogItem,
	createContactPerson,
	deleteCatalogItem,
	deleteClient,
	deleteContactPerson,
	restoreClient,
	updateCatalogItem,
	updateClient,
	updateContactPerson,
	updateMemberProfile,
	updateNumberSequence,
	updateOrganisation,
	upsertTextTemplate
} from './master-data';

const scope = testScope();

function setup() {
	const ctx = testContext({ clock: fixedClock('2026-03-01T10:00:00Z') });
	seedOrganisation(ctx);
	return ctx;
}

describe('updateOrganisation()', () => {
	it('applies settings, normalises the IBAN and clears VAT details when not liable', async () => {
		const ctx = setup();
		const updated = unwrap(
			await updateOrganisation(ctx, scope, {
				name: 'Neues Studio',
				iban: 'ch93 0076 2011 6238 5295 7',
				vatLiable: true,
				vatNumber: 'CHE-123.456.789 MWST',
				vatMethod: 'net_tax_rate',
				netTaxRates: [6.2],
				roundTotalTo5: false
			})
		);
		expect(updated).toMatchObject({
			name: 'Neues Studio',
			iban: 'CH9300762011623852957',
			ibanKind: 'iban',
			roundTotalTo5: false,
			vatMethod: 'net_tax_rate'
		});
		const cleared = unwrap(await updateOrganisation(ctx, scope, { vatLiable: false }));
		expect(cleared).toMatchObject({
			vatLiable: false,
			vatMethod: null,
			netTaxRates: null,
			vatAccountingBasis: null
		});
	});

	it('rejects inconsistent settings and plain members', async () => {
		const ctx = setup();
		const bad = await updateOrganisation(ctx, scope, { vatLiable: true, vatNumber: null });
		expect(bad.ok).toBe(false);
		if (!bad.ok) expect(bad.error.code).toBe('validation');
		const invalidIban = await updateOrganisation(ctx, scope, { iban: 'CH00 1234' });
		expect(invalidIban.ok).toBe(false);

		ctx.repos.seedMember(testMember({ role: 'member' }));
		const forbidden = await updateOrganisation(ctx, scope, { name: 'x' });
		expect(forbidden.ok).toBe(false);
		if (!forbidden.ok) expect(forbidden.error.code).toBe('forbidden');
	});
});

describe('updateNumberSequence()', () => {
	it('changes prefix and pattern, turns yearly on and off, keeps the counter', async () => {
		const ctx = setup();
		const invoice = (await ctx.repos.numberSequences.findByType(scope, 'invoice'))!;
		const yearly = unwrap(
			await updateNumberSequence(ctx, scope, {
				sequenceId: invoice.id,
				prefix: 'RE-',
				yearly: true
			})
		);
		expect(yearly).toMatchObject({ prefix: 'RE-', year: 2026, nextValue: 1 });
		const noYear = await updateNumberSequence(ctx, scope, {
			sequenceId: invoice.id,
			pattern: '{prefix}{n:4}'
		});
		expect(noYear.ok).toBe(false);
		const continuous = unwrap(
			await updateNumberSequence(ctx, scope, {
				sequenceId: invoice.id,
				pattern: '{prefix}{n:4}',
				yearly: false
			})
		);
		expect(continuous.year).toBeNull();
		expect(
			(
				await updateNumberSequence(ctx, scope, {
					sequenceId: '00000000-0000-7000-8000-00000000ffff' as never
				})
			).ok
		).toBe(false);
	});
});

describe('members and templates', () => {
	it('updates the member name and upserts templates per kind and language', async () => {
		const ctx = setup();
		expect(
			unwrap(await updateMemberProfile(ctx, scope, { firstName: 'Lea', lastName: null }))
		).toMatchObject({ firstName: 'Lea', lastName: null });
		const created = unwrap(
			await upsertTextTemplate(ctx, scope, {
				kind: 'terms',
				language: 'de',
				body: 'Zahlbar innert 10 Tagen.'
			})
		);
		const updated = unwrap(
			await upsertTextTemplate(ctx, scope, {
				kind: 'terms',
				language: 'de',
				body: 'Zahlbar innert 30 Tagen.'
			})
		);
		expect(updated.id).toBe(created.id);
		expect((await ctx.repos.textTemplates.find(scope, 'terms', 'de'))?.body).toBe(
			'Zahlbar innert 30 Tagen.'
		);
		expect(await ctx.repos.textTemplates.list(scope)).toHaveLength(1);
	});
});

describe('clients and contacts', () => {
	it('updates, trashes and restores clients', async () => {
		const ctx = setup();
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const updated = unwrap(
			await updateClient(ctx, scope, {
				clientId: client.id,
				tags: ['a', 'a', 'b'],
				email: 'neu@kunde.example'
			})
		);
		expect(updated.tags).toEqual(['a', 'b']);
		expect(updated.email).toBe('neu@kunde.example');
		const trashed = unwrap(await deleteClient(ctx, scope, { clientId: client.id }));
		expect(trashed.deletedAt).not.toBeNull();
		expect((await updateClient(ctx, scope, { clientId: client.id, name: 'x' })).ok).toBe(false);
		expect(unwrap(await restoreClient(ctx, scope, { clientId: client.id })).deletedAt).toBeNull();
	});

	it('keeps exactly one primary contact', async () => {
		const ctx = setup();
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const first = unwrap(
			await createContactPerson(ctx, scope, {
				clientId: client.id,
				firstName: 'Lea',
				lastName: 'Keller'
			})
		);
		expect(first.isPrimary).toBe(true);
		const second = unwrap(
			await createContactPerson(ctx, scope, {
				clientId: client.id,
				firstName: 'Max',
				lastName: 'Muster',
				isPrimary: true
			})
		);
		expect(second.isPrimary).toBe(true);
		const list = await ctx.repos.contactPersons.listByClient(scope, client.id);
		expect(list.filter((c) => c.isPrimary).map((c) => c.id)).toEqual([second.id]);

		unwrap(
			await updateContactPerson(ctx, scope, { contactId: first.id, isPrimary: true, role: 'CEO' })
		);
		const afterUpdate = await ctx.repos.contactPersons.listByClient(scope, client.id);
		expect(afterUpdate.find((c) => c.id === first.id)).toMatchObject({
			isPrimary: true,
			role: 'CEO'
		});
		expect(afterUpdate.find((c) => c.id === second.id)?.isPrimary).toBe(false);

		unwrap(await deleteContactPerson(ctx, scope, { contactId: first.id }));
		const afterDelete = await ctx.repos.contactPersons.listByClient(scope, client.id);
		expect(afterDelete.map((c) => [c.id, c.isPrimary])).toEqual([[second.id, true]]);
	});
});

describe('catalog items', () => {
	it('creates and updates items', async () => {
		const ctx = setup();
		const item = unwrap(
			await createCatalogItem(ctx, scope, {
				name: 'Beratung',
				type: 'service',
				unit: 'hour',
				unitPrice: rappen(15000),
				vatRate: 8.1
			})
		);
		expect(item.isActive).toBe(true);
		const updated = unwrap(
			await updateCatalogItem(ctx, scope, { itemId: item.id, unitPrice: rappen(16000), sku: 'B-1' })
		);
		expect(updated).toMatchObject({ unitPrice: 16000, sku: 'B-1' });
	});

	it('deactivates items used on finalized documents instead of trashing them', async () => {
		const ctx = setup();
		const item = unwrap(
			await createCatalogItem(ctx, scope, {
				name: 'Beratung',
				type: 'service',
				unit: 'hour',
				unitPrice: rappen(15000),
				vatRate: 8.1
			})
		);
		const unused = unwrap(
			await createCatalogItem(ctx, scope, {
				name: 'Alt',
				type: 'product',
				unit: 'piece',
				unitPrice: rappen(100),
				vatRate: 8.1
			})
		);
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const draft = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'offer',
				lines: [
					{
						name: item.name,
						quantity: 1,
						unit: 'hour',
						unitPrice: item.unitPrice,
						catalogItemId: item.id
					}
				]
			})
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: draft.document.id }));

		const deactivated = unwrap(await deleteCatalogItem(ctx, scope, { itemId: item.id }));
		expect(deactivated.isActive).toBe(false);
		expect(deactivated.deletedAt).toBeNull();
		const trashed = unwrap(await deleteCatalogItem(ctx, scope, { itemId: unused.id }));
		expect(trashed.deletedAt).not.toBeNull();
	});
});
