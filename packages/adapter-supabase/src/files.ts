import { createHash } from 'node:crypto';
import {
	StoredFileSchema,
	toIsoDateTime,
	uuidV7,
	type FileKind,
	type FileStorage,
	type Scope,
	type StoredFile,
	type Uuid
} from '@offertio/core';
import type { Db } from './client';
import { fromRow, toRow } from './mappers';

export const FILES_BUCKET = 'files';

const EXTENSIONS: Record<string, string> = {
	'application/pdf': 'pdf',
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/svg+xml': 'svg',
	'image/webp': 'webp'
};

/**
 * Supabase Storage plus the v2.files table. Objects live under
 * <organisation_id>/<kind>/<file_id>.<ext>, so bucket policies can key on the prefix.
 */
export function createFileStorage(db: Db): FileStorage {
	return {
		async put(
			scope: Scope,
			input: { kind: FileKind; bytes: Uint8Array; mime: string; name: string }
		): Promise<StoredFile> {
			const id = uuidV7();
			const ext = EXTENSIONS[input.mime] ?? 'bin';
			const path = `${scope.organisationId}/${input.kind}/${id}.${ext}`;
			const upload = await db.storage
				.from(FILES_BUCKET)
				.upload(path, input.bytes, { contentType: input.mime, upsert: false });
			if (upload.error) throw new Error(`storage upload failed: ${upload.error.message}`);
			const now = toIsoDateTime(new Date());
			const file: StoredFile = {
				id,
				organisationId: scope.organisationId,
				createdAt: now,
				updatedAt: now,
				kind: input.kind,
				storagePath: path,
				mime: input.mime,
				sizeBytes: input.bytes.byteLength,
				sha256: await sha256Hex(input.bytes)
			};
			const insert = await db.from('files').insert(toRow(file));
			if (insert.error) {
				await db.storage.from(FILES_BUCKET).remove([path]);
				throw new Error(`files insert failed: ${insert.error.message}`);
			}
			return file;
		},

		async get(scope: Scope, fileId: Uuid) {
			const { data, error } = await db
				.from('files')
				.select('*')
				.eq('organisation_id', scope.organisationId)
				.eq('id', fileId)
				.maybeSingle();
			if (error) throw new Error(`files lookup failed: ${error.message}`);
			if (!data) return null;
			const file = fromRow(StoredFileSchema, data as Record<string, unknown>);
			const download = await db.storage.from(FILES_BUCKET).download(file.storagePath);
			if (download.error || !download.data)
				throw new Error(`storage download failed: ${download.error?.message ?? 'no data'}`);
			return { file, bytes: new Uint8Array(await download.data.arrayBuffer()) };
		},

		async delete(scope: Scope, fileId: Uuid) {
			const { data, error } = await db
				.from('files')
				.select('storage_path')
				.eq('organisation_id', scope.organisationId)
				.eq('id', fileId)
				.maybeSingle();
			if (error) throw new Error(`files lookup failed: ${error.message}`);
			if (!data) return;
			await db.storage.from(FILES_BUCKET).remove([(data as { storage_path: string }).storage_path]);
			const del = await db
				.from('files')
				.delete()
				.eq('organisation_id', scope.organisationId)
				.eq('id', fileId);
			if (del.error) throw new Error(`files delete failed: ${del.error.message}`);
		}
	};
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
	return createHash('sha256').update(bytes).digest('hex');
}
