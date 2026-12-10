import { describe, expect, it } from 'vitest';
import { COVER_MAX_BYTES, coverStoragePath, validateCoverFile } from './uploads';

/**
 * P4-05's client half: the pre-flight check that turns a rule denial into a sentence. The
 * server-side half is `storage.rules`, tested in `tests/storage`, and it is the one that
 * decides — these cases mirror it.
 */

describe('validateCoverFile', () => {
  it('accepts an image within the limit', () => {
    expect(validateCoverFile({ name: 'cover.png', type: 'image/png', size: 1024 })).toBeNull();
  });

  it('accepts exactly 5 MB and refuses one byte more', () => {
    expect(
      validateCoverFile({ name: 'cover.jpg', type: 'image/jpeg', size: COVER_MAX_BYTES }),
    ).toBeNull();

    const refused = validateCoverFile({
      name: 'cover.jpg',
      type: 'image/jpeg',
      size: COVER_MAX_BYTES + 1,
    });
    expect(refused?.code).toBe('invalid-argument');
    expect(refused?.message).toContain('5 MB');
  });

  it('refuses a non-image type', () => {
    for (const type of ['text/html', 'application/pdf', '']) {
      const refused = validateCoverFile({ name: 'cover', type, size: 10 });
      expect(refused?.message, type).toContain('must be an image');
    }
  });

  it('refuses an empty file', () => {
    expect(validateCoverFile({ name: 'cover.png', type: 'image/png', size: 0 })?.message).toBe(
      'That file is empty.',
    );
  });
});

describe('coverStoragePath', () => {
  it('builds a path under the only prefix the rules allow', () => {
    expect(coverStoragePath('news-0001', 'cover.png')).toBe('news/covers/news-0001/cover.png');
  });

  it('reduces a path-traversal file name to a safe one inside the prefix', () => {
    expect(coverStoragePath('news-0001', '../../rules.png')).toBe(
      'news/covers/news-0001/rules.png',
    );
    expect(coverStoragePath('../..', 'cover.png')).toBe('news/covers/_____/cover.png');
  });

  it('strips a directory prefix from a browser-supplied file name', () => {
    expect(coverStoragePath('news-0001', '/tmp/screenshots/cover.webp')).toBe(
      'news/covers/news-0001/cover.webp',
    );
  });

  it('never produces a leading dot segment', () => {
    expect(coverStoragePath('news-0001', '.env')).toBe('news/covers/news-0001/_env');
  });
});
