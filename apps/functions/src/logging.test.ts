import { afterEach, describe, expect, it, vi } from 'vitest';
import { log, logger } from './logging.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('logging', () => {
  it('writes one JSON line with a Cloud Logging severity and the context', () => {
    const info = vi.spyOn(console, 'log').mockImplementation(() => {});

    logger.info('collected feed', { sourceId: 'src_1', items: 3 });

    expect(info).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(info.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(entry).toEqual({
      severity: 'INFO',
      message: 'collected feed',
      sourceId: 'src_1',
      items: 3,
    });
  });

  it('routes warn and error to their console methods with the right severity', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    log('warn', 'slow feed');
    log('error', 'feed failed');

    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({ severity: 'WARNING' });
    expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toMatchObject({ severity: 'ERROR' });
  });
});
