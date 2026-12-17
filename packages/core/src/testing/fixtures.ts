import type { Uuid } from '../shared/ids';
import {
	DEFAULT_NUMBER_PREFIXES,
	NUMBER_PATTERN_DEFAULT,
	type NumberSequence
} from '../entities/numbering';
import { ORGANISATION_DEFAULTS, type Member, type Organisation } from '../entities/organisation';
import { DOCUMENT_TYPES } from '../entities/base';
import type { Scope, UseCaseContext } from '../ports';
import type { InMemoryRepositories } from './in-memory';
import type { CreateClientInput } from '../use-cases/clients';

/** Stable ids so test output reads well. Not real customer data. */
export const TEST_ORGANISATION_ID = '00000000-0000-7000-8000-0000000000a1' as Uuid;
export const TEST_MEMBER_ID = '00000000-0000-7000-8000-0000000000b1' as Uuid;
export const TEST_USER_ID = '00000000-0000-7000-8000-0000000000c1' as Uuid;

/** Public example QR-IBAN from the SIX specification. */
export const TEST_QR_IBAN = 'CH4431999123000889012';
export const TEST_PLAIN_IBAN = 'CH9300762011623852957';

const T0 = '2026-01-01T00:00:00Z';

export function testScope(): Scope {
	return { organisationId: TEST_ORGANISATION_ID, memberId: TEST_MEMBER_ID };
}

export function testOrganisation(overrides: Partial<Organisation> = {}): Organisation {
	return {
		id: TEST_ORGANISATION_ID,
		createdAt: T0,
		updatedAt: T0,
		name: 'Studio Muster',
		street: 'Bahnhofstrasse 1',
		postalCode: '8001',
		city: 'Zürich',
		email: 'hallo@example.ch',
		...ORGANISATION_DEFAULTS,
		iban: TEST_QR_IBAN,
		ibanKind: 'qr_iban',
		...overrides
	} as Organisation;
}

export function testMember(overrides: Partial<Member> = {}): Member {
	return {
		id: TEST_MEMBER_ID,
		organisationId: TEST_ORGANISATION_ID,
		createdAt: T0,
		updatedAt: T0,
		userId: TEST_USER_ID,
		role: 'owner',
		firstName: 'Anna',
		lastName: 'Muster',
		invitedAt: null,
		acceptedAt: T0,
		...overrides
	} as Member;
}

export function testSequences(): NumberSequence[] {
	return DOCUMENT_TYPES.map(
		(type, i) =>
			({
				id: `00000000-0000-7000-8000-0000000000d${i}` as Uuid,
				organisationId: TEST_ORGANISATION_ID,
				createdAt: T0,
				updatedAt: T0,
				documentType: type,
				prefix: DEFAULT_NUMBER_PREFIXES[type],
				pattern: NUMBER_PATTERN_DEFAULT,
				year: null,
				nextValue: 1
			}) as NumberSequence
	);
}

export function testClientInput(overrides: Partial<CreateClientInput> = {}): CreateClientInput {
	return {
		type: 'company',
		name: 'Beispiel AG',
		postalCode: '3000',
		city: 'Bern',
		country: 'CH',
		street: 'Musterweg 5',
		tags: [],
		...overrides
	};
}

/** Seeds organisation, owner and number sequences into an in-memory context. */
export function seedOrganisation(
	ctx: UseCaseContext & { repos: InMemoryRepositories },
	organisation: Organisation = testOrganisation()
): void {
	ctx.repos.seedOrganisation(organisation);
	ctx.repos.seedMember(testMember());
	for (const sequence of testSequences()) ctx.repos.seedSequence(sequence);
}

export function testPlainIbanOrganisation(): Organisation {
	return testOrganisation({ iban: TEST_PLAIN_IBAN, ibanKind: 'iban' });
}
