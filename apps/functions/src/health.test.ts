import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleHealth, REGION } from './health.js';

interface FakeResponse {
  statusCode: number;
  body: unknown;
  status(code: number): FakeResponse;
  json(payload: unknown): FakeResponse;
}

function createResponse(): FakeResponse {
  const response: FakeResponse = {
    statusCode: 0,
    body: undefined,
    status(code) {
      response.statusCode = code;
      return response;
    },
    json(payload) {
      response.body = payload;
      return response;
    },
  };
  return response;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('health handler', () => {
  it('answers GET with 200 and a JSON body', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const response = createResponse();

    handleHealth({ method: 'GET', path: '/health' }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ ok: true, service: 'profause-web-functions' });
    expect(response.body).toHaveProperty('time');
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ severity: 'INFO' });
  });

  it('rejects other methods with 405', () => {
    const response = createResponse();

    handleHealth({ method: 'POST', path: '/health' }, response);

    expect(response.statusCode).toBe(405);
    expect(response.body).toEqual({ ok: false, error: 'method_not_allowed' });
  });

  it('declares its region explicitly', () => {
    expect(REGION).toBe('europe-west1');
  });
});
