import { coverImageSchema } from '@profause-web/shared';

/**
 * Cover images for news items — the Storage half of the editorial path.
 *
 * `storage.rules` allows anyone to read `news/covers/{newsId}/{fileName}` and no client to
 * write anything, and the Admin SDK bypasses rules entirely, so the limits live here: this
 * is the only writer. The 5 MB bound is *one* rule in *one* place (the old dashboard had a
 * pre-flight copy of the rule's limit; the rule no longer carries one).
 *
 * Content is identified by its bytes, never by the file name or an extension: a `.png`
 * full of HTML would otherwise be stored and later served as an image. SVG is refused
 * outright — it is a script-bearing document, and a cover is served from the site's own
 * Storage origin.
 */

export const COVER_MAX_BYTES = 5 * 1024 * 1024;
/** The only path prefix the deployed storage rules expose. */
export const COVER_PREFIX = 'news/covers';

export type ImageKind = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/avif';

const SIGNATURES: ReadonlyArray<{ kind: ImageKind; matches: (bytes: Buffer) => boolean }> = [
  {
    kind: 'image/png',
    matches: (b) =>
      b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  { kind: 'image/jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    kind: 'image/gif',
    matches: (b) =>
      b.subarray(0, 6).toString('latin1') === 'GIF87a' ||
      b.subarray(0, 6).toString('latin1') === 'GIF89a',
  },
  {
    kind: 'image/webp',
    matches: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
  {
    kind: 'image/avif',
    matches: (b) =>
      b.subarray(4, 8).toString('latin1') === 'ftyp' &&
      b.subarray(8, 12).toString('latin1').startsWith('avif'),
  },
];

/** The image kind these bytes are, or `null` for anything that is not one of the five. */
export function detectImageKind(bytes: Buffer): ImageKind | null {
  if (bytes.length < 12) {
    return null;
  }
  return SIGNATURES.find(({ matches }) => matches(bytes))?.kind ?? null;
}

export interface CoverFile {
  /** Only the base name is used; a path is reduced to it, so `../../x` cannot escape the prefix. */
  name: string;
  bytes: Buffer;
}

/** The upload's content type, or a refusal naming what was read instead. */
export function validateCover(file: CoverFile): ImageKind {
  if (file.bytes.length === 0) {
    throw new CoverError(`${JSON.stringify(file.name)} is empty.`);
  }
  if (file.bytes.length > COVER_MAX_BYTES) {
    const megabytes = (file.bytes.length / (1024 * 1024)).toFixed(1);
    throw new CoverError(
      `A cover may be at most ${COVER_MAX_BYTES / (1024 * 1024)} MB; ${JSON.stringify(file.name)} is ${megabytes} MB.`,
    );
  }

  const kind = detectImageKind(file.bytes);
  if (kind === null) {
    throw new CoverError(
      `${JSON.stringify(file.name)} is not an image this CLI accepts (png, jpeg, gif, webp, avif). The bytes, not the extension, decide: SVG is excluded because it can carry script.`,
    );
  }
  return kind;
}

export class CoverError extends Error {
  override name = 'CoverError';
}

/**
 * The object path for a cover. Both segments are reduced to a safe alphabet, so a file
 * named `../../firestore.rules` cannot leave the prefix the rules expose.
 */
export function coverStoragePath(newsId: string, fileName: string): string {
  const safeId = newsId.replace(/[^A-Za-z0-9_-]/g, '_');
  const baseName = fileName.split(/[/\\]/).pop() ?? 'cover';
  const safeName = baseName.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_');
  if (safeId === '' || safeName === '') {
    throw new CoverError('a cover needs a news id and a file name');
  }
  return `${COVER_PREFIX}/${safeId}/${safeName}`;
}

/**
 * The `coverImage` value written on the item — by-name import of the contract's own
 * narrowing (F17: this is the one consumer left), so a value the public site could not
 * resolve is refused here with the schema's sentence rather than a CLI-flavoured one.
 */
export function coverImageRef(value: string): string {
  return coverImageSchema.parse(value);
}
