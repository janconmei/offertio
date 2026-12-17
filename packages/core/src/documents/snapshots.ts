import { z } from 'zod';
import { clientDisplayName, type Client, type ContactPerson } from '../entities/client';
import {
	SenderNameFormatSchema,
	memberFullName,
	type Member,
	type Organisation
} from '../entities/organisation';

/**
 * Invariante 11: sender and client are copied into the document at finalization.
 * PDFs render from these snapshots only, never from the live organisation or client,
 * so the customer's copy and ours stay identical forever.
 */
export const SenderSnapshotSchema = z.object({
	name: z.string(),
	/** Member name at finalization; shown or used as creditor depending on the formats. */
	personName: z.string().nullable(),
	senderNameFormat: SenderNameFormatSchema,
	qrCreditorFormat: SenderNameFormatSchema,
	street: z.string(),
	postalCode: z.string(),
	city: z.string(),
	country: z.string(),
	email: z.string(),
	phone: z.string().nullable(),
	website: z.string().nullable(),
	iban: z.string().nullable(),
	vatNumber: z.string().nullable(),
	logoFileId: z.string().nullable()
});
export type SenderSnapshot = z.infer<typeof SenderSnapshotSchema>;

export const ClientSnapshotSchema = z.object({
	name: z.string(),
	street: z.string().nullable(),
	postalCode: z.string(),
	city: z.string(),
	country: z.string(),
	email: z.string().nullable(),
	vatNumber: z.string().nullable(),
	/** Contact person addressed on the document, if any. */
	contactName: z.string().nullable()
});
export type ClientSnapshot = z.infer<typeof ClientSnapshotSchema>;

export function buildSenderSnapshot(
	organisation: Organisation,
	member: Pick<Member, 'firstName' | 'lastName'> | null
): SenderSnapshot {
	const personName = member ? memberFullName(member) : '';
	return {
		name: organisation.name,
		personName: personName === '' ? null : personName,
		senderNameFormat: organisation.pdfSenderNameFormat,
		qrCreditorFormat: organisation.pdfQrCreditorFormat,
		street: organisation.street,
		postalCode: organisation.postalCode,
		city: organisation.city,
		country: organisation.country,
		email: organisation.email,
		phone: organisation.phone,
		website: organisation.website,
		iban: organisation.iban,
		vatNumber: organisation.vatLiable ? organisation.vatNumber : null,
		logoFileId: organisation.logoFileId
	};
}

export function buildClientSnapshot(
	client: Client,
	primaryContact: Pick<ContactPerson, 'firstName' | 'lastName'> | null
): ClientSnapshot {
	return {
		name: clientDisplayName(client),
		street: client.street,
		postalCode: client.postalCode,
		city: client.city,
		country: client.country,
		email: client.email,
		vatNumber: client.vatNumber,
		contactName: primaryContact
			? `${primaryContact.firstName} ${primaryContact.lastName}`.trim()
			: null
	};
}

/** Names as the PDF header shows them: primary line plus an optional second line. */
export function senderHeaderNames(snapshot: SenderSnapshot): {
	primary: string;
	secondary: string | null;
} {
	const person = snapshot.personName;
	switch (snapshot.senderNameFormat) {
		case 'company':
			return { primary: snapshot.name, secondary: null };
		case 'name':
			return { primary: person ?? snapshot.name, secondary: null };
		case 'company_and_name':
			return { primary: snapshot.name, secondary: person };
	}
}

/** Creditor name on the QR-bill (one line, limited space). */
export function qrCreditorName(snapshot: SenderSnapshot): string {
	const person = snapshot.personName;
	switch (snapshot.qrCreditorFormat) {
		case 'company':
			return snapshot.name;
		case 'name':
			return person ?? snapshot.name;
		case 'company_and_name':
			return person ? `${snapshot.name}, ${person}` : snapshot.name;
	}
}
