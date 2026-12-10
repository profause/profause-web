import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { execute } from '../../src/cli.js';
import { COVER_MAX_BYTES } from '../../src/cover.js';
import { coverDownloadUrl } from '../../src/cover-upload.js';
import { listEvents, readItem } from '../../src/repository.js';
import {
  bucket,
  cleanup,
  clock,
  context,
  firestore,
  reset,
  seedItem,
  services,
  target,
} from './harness.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0x00, 0x00, 0x00, 0x0d]),
]);

describe('the cover writer, against the Storage emulator', () => {
  let dir: string;

  beforeEach(async () => {
    dir ??= await mkdtemp(join(tmpdir(), 'editorial-emulator-cover-'));
    await reset();
  });

  afterAll(async () => {
    await cleanup();
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  });

  it('uploads an accepted image, stores its content type, and records the URL on the item', async () => {
    await seedItem('cover-item');
    const file = join(dir, 'cover.png');
    await writeFile(file, PNG);

    const { context: ctx, lines } = context(clock());
    await execute({ kind: 'cover', id: 'cover-item', file }, ctx);

    const objectPath = 'news/covers/cover-item/cover.png';
    const [exists] = await bucket.file(objectPath).exists();
    expect(exists, `${objectPath} was not written`).toBe(true);

    const [metadata] = await bucket.file(objectPath).getMetadata();
    expect(metadata.contentType).toBe('image/png');

    const expectedUrl = coverDownloadUrl(target, services.bucketName, objectPath);
    const item = await readItem(firestore, 'cover-item');
    expect(item.coverImage).toBe(expectedUrl);

    // The URL is what the site renders, so it must actually serve the bytes: this goes
    // through the Storage emulator, which enforces storage.rules (public read under the prefix).
    const response = await fetch(expectedUrl);
    expect(response.status, `${expectedUrl} did not serve the object`).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(PNG)).toBe(true);

    const events = await listEvents(firestore, 'cover-item');
    expect(events).toHaveLength(1);
    expect(events[0]?.action).toBe('edit');
    expect(events[0]?.via).toBe('editorial-cli');
    expect(events[0]?.changes?.coverImage?.after).toBe(expectedUrl);

    // The command says what it uploaded, so a run with no cover link in the item is readable.
    expect(lines.join('\n')).toContain(`uploaded ${objectPath}`);
  });

  it('refuses a non-image and a file over 5 MB, writing no object and no event', async () => {
    await seedItem('cover-refused');

    const html = join(dir, 'cover.png');
    await writeFile(html, Buffer.from('<html><body>not an image</body></html>'));
    const { context: ctx } = context(clock());

    await expect(execute({ kind: 'cover', id: 'cover-refused', file: html }, ctx)).rejects.toThrow(
      /not an image this CLI accepts/,
    );

    const big = join(dir, 'big.png');
    await writeFile(big, Buffer.concat([PNG, Buffer.alloc(COVER_MAX_BYTES)]));
    await expect(execute({ kind: 'cover', id: 'cover-refused', file: big }, ctx)).rejects.toThrow(
      /at most 5 MB/,
    );

    const [files] = await bucket.getFiles({ prefix: 'news/covers/cover-refused/' });
    expect(files).toEqual([]);
    expect(await listEvents(firestore, 'cover-refused')).toEqual([]);
    expect((await readItem(firestore, 'cover-refused')).coverImage).toBeUndefined();
  });
});
