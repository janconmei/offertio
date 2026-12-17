interface TimelineSource {
	type: string;
	status: string;
	createdAt: string;
	finalizedAt: string | null;
	sentAt: string | null;
	acceptedAt?: string | null;
	rejectedAt?: string | null;
	deliveredAt?: string | null;
}

/**
 * The stamps of one document, oldest first. Finalizing also stamps sent and, on a
 * delivery note, delivered (Entscheidung 5): those are shown only if they differ.
 */
export function documentTimeline(document: TimelineSource): { label: string; at: string }[] {
	const { createdAt, finalizedAt, sentAt, acceptedAt, rejectedAt, deliveredAt } = document;
	const later = (at: string | null | undefined) => (at && at !== finalizedAt ? at : null);
	return [
		{ label: 'Erstellt', at: createdAt },
		{ label: 'Finalisiert', at: finalizedAt },
		{ label: 'Gesendet', at: later(sentAt) },
		{ label: 'Angenommen', at: acceptedAt },
		{ label: 'Abgelehnt', at: rejectedAt },
		{ label: 'Ausgeliefert', at: later(deliveredAt) }
	].filter((item): item is { label: string; at: string } => Boolean(item.at));
}
