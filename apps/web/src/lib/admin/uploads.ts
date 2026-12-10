import { getDownloadURL, ref, uploadBytes, type FirebaseStorage } from 'firebase/storage';
import { fail, succeed, toAdminError, validationError, type AdminError, type AdminResult } from './errors';

/**
 * Cover-image uploads for the admin dashboard — P4-05.
 *
 * The limits here mirror `storage.rules`, deliberately: this is a pre-flight check that
 * gives the editor a sentence instead of a failed upload, and the rule is what actually
 * enforces it. If the two ever disagree, the rule wins and the upload fails.
 */

export const COVER_MAX_BYTES = 5 * 1024 * 1024;
export const COVER_CONTENT_TYPE_PREFIX = 'image/';
/** The only path prefix the deployed storage rules allow anyone to write into. */
export const COVER_PREFIX = 'news/covers';

export interface CoverFileLike {
  name: string;
  type: string;
  size: number;
}

/** Null when the file may be uploaded; otherwise the reason it may not. */
export function validateCoverFile(file: CoverFileLike): AdminError | null {
  if (!file.type.startsWith(COVER_CONTENT_TYPE_PREFIX)) {
    return validationError(`A cover must be an image. This file is "${file.type || 'unknown'}".`);
  }
  if (file.size <= 0) {
    return validationError('That file is empty.');
  }
  if (file.size > COVER_MAX_BYTES) {
    return validationError(
      `A cover may be at most ${Math.floor(COVER_MAX_BYTES / (1024 * 1024))} MB. This file is ${(file.size / (1024 * 1024)).toFixed(1)} MB.`,
    );
  }
  return null;
}

/**
 * The object path for a cover. Both segments are reduced to a safe alphabet, so a file
 * named `../../rules` cannot escape the prefix the rules allow — and the rules would deny
 * it anyway, which is why the test asserts the sanitised path.
 */
export function coverStoragePath(newsId: string, fileName: string): string {
  const safeNewsId = newsId.replace(/[^A-Za-z0-9_-]/g, '_');
  const baseName = fileName.split(/[/\\]/).pop() ?? 'cover';
  const safeFileName = baseName.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_');

  if (safeNewsId === '' || safeFileName === '') {
    throw new Error('a cover needs a news id and a file name');
  }

  return `${COVER_PREFIX}/${safeNewsId}/${safeFileName}`;
}

export interface UploadedCover {
  path: string;
  downloadUrl: string;
}

/** Uploads one cover and returns its storage path and download URL. */
export async function uploadCover(
  storage: FirebaseStorage,
  newsId: string,
  file: File,
): Promise<AdminResult<UploadedCover>> {
  const invalid = validateCoverFile(file);
  if (invalid !== null) {
    return fail(invalid);
  }

  const path = coverStoragePath(newsId, file.name);

  try {
    const target = ref(storage, path);
    await uploadBytes(target, file, { contentType: file.type, cacheControl: 'public,max-age=300' });
    return succeed({ path, downloadUrl: await getDownloadURL(target) });
  } catch (error) {
    return fail(toAdminError(error));
  }
}
