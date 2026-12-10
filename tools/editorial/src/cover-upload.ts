import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { EditorialServices } from './admin.js';
import {
  COVER_MAX_BYTES,
  CoverError,
  coverStoragePath,
  validateCover,
  type CoverFile,
} from './cover.js';
import type { EditorialTarget } from './env.js';

/**
 * Reading a cover from disk and putting it in the bucket — the two steps `editorial cover`
 * performs before it appends the `edit` event that associates the object with its item.
 *
 * The size is checked before the file is read, so a multi-gigabyte path is refused by its
 * `stat` rather than by exhausting memory first; the bytes are then checked by
 * `validateCover`, which is also what decides the `Content-Type` the object is stored with.
 * Nothing here reads the bucket back: the download URL is derived from the path the writer
 * just used, and `storage.rules` is what makes that URL readable without a token.
 */

export async function readCoverFile(
  filePath: string,
  name: string = basename(filePath),
): Promise<CoverFile> {
  let size: number;
  try {
    size = (await stat(filePath)).size;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CoverError(`cannot read ${JSON.stringify(filePath)}: ${reason}`);
  }

  if (size === 0) {
    throw new CoverError(`${JSON.stringify(filePath)} is empty.`);
  }
  if (size > COVER_MAX_BYTES) {
    const megabytes = (size / (1024 * 1024)).toFixed(1);
    throw new CoverError(
      `A cover may be at most ${COVER_MAX_BYTES / (1024 * 1024)} MB; ${JSON.stringify(filePath)} is ${megabytes} MB.`,
    );
  }

  return { name, bytes: await readFile(filePath) };
}

/**
 * The object's public URL. `storage.rules` allows `read` on `news/covers/**`, so the
 * unauthenticated download endpoint serves it without a token — which is why the item stores
 * a URL a page can render rather than a `gs://` path the renderer would have to resolve.
 * The emulator serves the same REST shape on its own host, so the two targets differ in the
 * origin only and the emulator suite can assert the value the CLI writes.
 */
export function coverDownloadUrl(
  target: EditorialTarget,
  bucketName: string,
  objectPath: string,
): string {
  const encoded = encodeURIComponent(objectPath);
  const origin =
    target.kind === 'emulator'
      ? `http://${target.storageHost}`
      : 'https://firebasestorage.googleapis.com';
  return `${origin}/v0/b/${encodeURIComponent(bucketName)}/o/${encoded}?alt=media`;
}

export interface UploadedCover {
  /** The object path under the bucket, for the log line. */
  path: string;
  /** The value written to `NewsItem.coverImage`. */
  url: string;
}

export async function uploadCover(input: {
  services: EditorialServices;
  target: EditorialTarget;
  id: string;
  file: CoverFile;
}): Promise<UploadedCover> {
  // The bytes decide the type; a file named `.png` that is not one never reaches the bucket.
  const contentType = validateCover(input.file);
  const path = coverStoragePath(input.id, input.file.name);

  await input.services.storage
    .bucket(input.services.bucketName)
    .file(path)
    .save(input.file.bytes, { contentType, resumable: false, validation: false });

  return { path, url: coverDownloadUrl(input.target, input.services.bucketName, path) };
}
