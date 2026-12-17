/**
 * Does the dropped file match an `accept` list of mime types? The server decides by the
 * bytes anyway; this only spares a pointless upload and gives a clear message.
 */
export function matchesAccept(file: { type: string }, accept: string): boolean {
	return accept
		.split(',')
		.map((type) => type.trim())
		.includes(file.type);
}
