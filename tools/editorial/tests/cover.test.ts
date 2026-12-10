import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  COVER_MAX_BYTES,
  COVER_PREFIX,
  CoverError,
  coverImageRef,
  coverStoragePath,
  detectImageKind,
  validateCover,
} from '../src/cover.js';
import { coverDownloadUrl, readCoverFile } from '../src/cover-upload.js';
import type { EditorialTarget } from '../src/env.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0x00, 0x00, 0x00, 0x0d]),
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(8)]);
const GIF = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(6)]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.alloc(4),
  Buffer.from('WEBP', 'latin1'),
]);
const AVIF = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypavif', 'latin1'), Buffer.alloc(4)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

describe('detectImageKind', () => {
  it('names each accepted format by its bytes', () => {
    expect(detectImageKind(PNG)).toBe('image/png');
    expect(detectImageKind(JPEG)).toBe('image/jpeg');
    expect(detectImageKind(GIF)).toBe('image/gif');
    expect(detectImageKind(WEBP)).toBe('image/webp');
    expect(detectImageKind(AVIF)).toBe('image/avif');
  });

  it('returns null for a document, an SVG and a buffer too short to carry a signature', () => {
    expect(detectImageKind(Buffer.from('<html></html>'))).toBeNull();
    expect(detectImageKind(SVG)).toBeNull();
    expect(detectImageKind(Buffer.from([0x89, 0x50]))).toBeNull();
  });
});

describe('validateCover', () => {
  it('returns the content type for an accepted file, whatever its name says', () => {
    expect(validateCover({ name: 'cover.txt', bytes: PNG })).toBe('image/png');
  });

  it('refuses an empty file, naming it', () => {
    expect(() => validateCover({ name: 'empty.png', bytes: Buffer.alloc(0) })).toThrow(
      /"empty\.png" is empty/,
    );
  });

  it('refuses anything over 5 MB by its measured size', () => {
    const tooBig = Buffer.concat([PNG, Buffer.alloc(COVER_MAX_BYTES)]);
    expect(() => validateCover({ name: 'big.png', bytes: tooBig })).toThrow(
      /at most 5 MB; "big\.png" is 5\.0 MB/,
    );
  });

  it('accepts a file exactly at the bound', () => {
    const atBound = Buffer.concat([PNG, Buffer.alloc(COVER_MAX_BYTES - PNG.length)]);
    expect(atBound.length).toBe(COVER_MAX_BYTES);
    expect(validateCover({ name: 'edge.png', bytes: atBound })).toBe('image/png');
  });

  it('refuses an SVG with the reason, rather than storing a script-bearing document', () => {
    expect(() => validateCover({ name: 'cover.svg', bytes: SVG })).toThrow(CoverError);
    expect(() => validateCover({ name: 'cover.svg', bytes: SVG })).toThrow(
      /not an image this CLI accepts/,
    );
    expect(() => validateCover({ name: 'cover.svg', bytes: SVG })).toThrow(/SVG is excluded/);
  });
});

describe('coverStoragePath', () => {
  it('keeps both segments inside the one prefix the storage rules expose', () => {
    expect(coverStoragePath('news-1', 'cover.png')).toBe(`${COVER_PREFIX}/news-1/cover.png`);
  });

  it('reduces a path to its base name, so a traversal cannot leave the prefix', () => {
    const path = coverStoragePath('news-1', '../../firestore.rules');
    expect(path).toBe(`${COVER_PREFIX}/news-1/firestore.rules`);
    expect(path.startsWith(`${COVER_PREFIX}/`)).toBe(true);
    expect(path).not.toContain('..');
  });

  it('replaces characters the rules and a URL would rather not carry', () => {
    const path = coverStoragePath('a/b c', 'my cover?.png');
    expect(path).toBe(`${COVER_PREFIX}/a_b_c/my_cover_.png`);
  });
});

describe('coverImageRef', () => {
  it('accepts the two shapes the contract accepts', () => {
    expect(coverImageRef('/images/news/a.webp')).toBe('/images/news/a.webp');
    expect(coverImageRef('https://firebasestorage.googleapis.com/v0/b/x/o/y?alt=media')).toMatch(
      /^https:/,
    );
  });

  it('refuses a protocol-relative value and a non-http scheme with the contract sentence', () => {
    expect(() => coverImageRef('//host/a.webp')).toThrow(/site-relative path/);
    expect(() => coverImageRef('javascript:alert(1)')).toThrow(/site-relative path/);
  });
});

describe('coverDownloadUrl', () => {
  const emulator: EditorialTarget = {
    kind: 'emulator',
    projectId: 'demo-profause-web',
    firestoreHost: '127.0.0.1:8081',
    storageHost: '127.0.0.1:9200',
    describe: 'emulator',
  };
  const serviceAccount: EditorialTarget = {
    kind: 'service-account',
    projectId: 'profause-web',
    clientEmail: 'ci@example.test',
    credentialsJson: '{}',
    describe: 'service account',
  };

  it('points at the emulator host when that is the target', () => {
    expect(coverDownloadUrl(emulator, 'demo-profause-web.appspot.com', 'news/covers/a/b.png')).toBe(
      'http://127.0.0.1:9200/v0/b/demo-profause-web.appspot.com/o/news%2Fcovers%2Fa%2Fb.png?alt=media',
    );
  });

  it('points at the public download endpoint otherwise, with an encoded path', () => {
    expect(
      coverDownloadUrl(serviceAccount, 'profause-web.appspot.com', 'news/covers/a/b.png'),
    ).toBe(
      'https://firebasestorage.googleapis.com/v0/b/profause-web.appspot.com/o/news%2Fcovers%2Fa%2Fb.png?alt=media',
    );
  });
});

describe('readCoverFile', () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'editorial-cover-'));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reads a small image and keeps only its base name', async () => {
    const file = join(dir, 'cover.png');
    await writeFile(file, PNG);
    const read = await readCoverFile(file);
    expect(read.name).toBe('cover.png');
    expect(read.bytes.length).toBe(PNG.length);
  });

  it('refuses an empty file before reading it', async () => {
    const file = join(dir, 'empty.png');
    await writeFile(file, '');
    await expect(readCoverFile(file)).rejects.toThrow(/is empty/);
  });

  it('refuses a large file from its size, without reading the bytes', async () => {
    const file = join(dir, 'big.png');
    await writeFile(file, Buffer.alloc(COVER_MAX_BYTES + 1));
    await expect(readCoverFile(file)).rejects.toThrow(/at most 5 MB; .* is 5\.0 MB/);
  });

  it('names a path that does not exist', async () => {
    await expect(readCoverFile(join(dir, 'nope.png'))).rejects.toThrow(/cannot read .*nope\.png/);
  });
});
