import type { Uuid } from '../shared/ids';
import type { FileKind, StoredFile } from '../crosscutting/files';
import type { Scope } from './index';

/**
 * Binary storage for logos, receipts and frozen PDFs. The adapter owns the bucket
 * layout; the core only sees ids and bytes.
 */
export interface FileStorage {
	put(
		scope: Scope,
		input: { kind: FileKind; bytes: Uint8Array; mime: string; name: string }
	): Promise<StoredFile>;
	get(scope: Scope, fileId: Uuid): Promise<{ file: StoredFile; bytes: Uint8Array } | null>;
	/** Removes bytes and row; used to clean up after a failed write. */
	delete(scope: Scope, fileId: Uuid): Promise<void>;
}
