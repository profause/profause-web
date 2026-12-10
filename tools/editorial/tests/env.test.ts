import { describe, expect, it } from 'vitest';
import {
  CREDENTIAL_VARIABLES,
  EMULATOR_VARIABLES,
  emulatorTarget,
  isEmulator,
  parseEditorialEnv,
  requireOperator,
  serviceAccountTarget,
} from '../src/env.js';

const OPERATOR = 'Ada Lovelace <ada@example.com>';

const EMULATOR_ENV = {
  EDITORIAL_OPERATOR: OPERATOR,
  [EMULATOR_VARIABLES.firestore]: '127.0.0.1:8080',
  [EMULATOR_VARIABLES.storage]: '127.0.0.1:9199',
  GCLOUD_PROJECT: 'demo-profause-web',
};

const ACCOUNT = {
  project_id: 'profause-web',
  client_email: 'editorial@profause-web.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nnot-a-key\n-----END PRIVATE KEY-----\n',
};

describe('the operator refusal', () => {
  it('names the variable when it is absent', () => {
    expect(() => requireOperator({})).toThrow(/EDITORIAL_OPERATOR is not set/);
  });

  it('names the variable when it is only whitespace', () => {
    expect(() => requireOperator({ EDITORIAL_OPERATOR: '   ' })).toThrow(
      /EDITORIAL_OPERATOR is not set/,
    );
  });
});

describe('the emulator guard', () => {
  it('refuses when one emulator variable is missing, naming that variable', () => {
    const env = { ...EMULATOR_ENV };
    delete (env as Record<string, string | undefined>)[EMULATOR_VARIABLES.storage];
    expect(() => emulatorTarget(env)).toThrow(/FIREBASE_STORAGE_EMULATOR_HOST not set/);
  });

  it('refuses a run that holds real credentials, naming them', () => {
    expect(() =>
      emulatorTarget({ ...EMULATOR_ENV, GOOGLE_APPLICATION_CREDENTIALS: '/tmp/key.json' }),
    ).toThrow(/real credentials in the environment: GOOGLE_APPLICATION_CREDENTIALS/);
    expect(() => emulatorTarget({ ...EMULATOR_ENV, FIREBASE_SERVICE_ACCOUNT_JSON: '{}' })).toThrow(
      /real credentials in the environment: FIREBASE_SERVICE_ACCOUNT_JSON/,
    );
  });

  it('refuses a host that is not loopback, so an emulator run cannot reach the network', () => {
    expect(() =>
      emulatorTarget({
        ...EMULATOR_ENV,
        [EMULATOR_VARIABLES.firestore]: 'firestore.googleapis.com:443',
      }),
    ).toThrow(
      /FIRESTORE_EMULATOR_HOST is "firestore\.googleapis\.com:443", which is not a loopback address/,
    );
    expect(() =>
      emulatorTarget({ ...EMULATOR_ENV, [EMULATOR_VARIABLES.storage]: '10.0.0.7:9199' }),
    ).toThrow(/not a loopback address/);
  });

  it('accepts the loopback spellings the Firebase CLI and a browser use', () => {
    for (const host of [
      '127.0.0.1:8081',
      'localhost:8081',
      '[::1]:8081',
      'http://127.0.0.1:9200',
    ]) {
      expect(
        emulatorTarget({ ...EMULATOR_ENV, [EMULATOR_VARIABLES.firestore]: host }).firestoreHost,
      ).toBe(host);
    }
  });

  it('lists both credential spellings it knows about', () => {
    expect(CREDENTIAL_VARIABLES).toEqual([
      'GOOGLE_APPLICATION_CREDENTIALS',
      'FIREBASE_SERVICE_ACCOUNT_JSON',
    ]);
  });

  it('refuses a project id that is not a demo project', () => {
    expect(() => emulatorTarget({ ...EMULATOR_ENV, GCLOUD_PROJECT: 'profause-web' })).toThrow(
      /does not start with "demo-"/,
    );
  });

  it('says what it checked, so a green run carries its subject', () => {
    const target = emulatorTarget(EMULATOR_ENV);
    expect(target.describe).toBe(
      'emulator: firestore 127.0.0.1:8080, storage 127.0.0.1:9199, project demo-profause-web, no service account',
    );
  });
});

describe('the service-account target', () => {
  it('refuses when nothing is set, naming both ways to run', () => {
    expect(() => serviceAccountTarget({})).toThrow(
      /Neither an emulator host nor FIREBASE_SERVICE_ACCOUNT_JSON is set/,
    );
  });

  it('refuses a value that is not JSON', () => {
    expect(() => serviceAccountTarget({ FIREBASE_SERVICE_ACCOUNT_JSON: '/tmp/key.json' })).toThrow(
      /is not valid JSON/,
    );
  });

  it('refuses JSON that is not a service account, naming every missing field', () => {
    expect(() =>
      serviceAccountTarget({ FIREBASE_SERVICE_ACCOUNT_JSON: '{"project_id":"p"}' }),
    ).toThrow(/is invalid: client_email .*; private_key/s);
  });

  it('takes the project id and the account from the JSON value', () => {
    const target = serviceAccountTarget({ FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(ACCOUNT) });
    expect(target.projectId).toBe('profause-web');
    expect(target.describe).toBe(
      'project profause-web, service account editorial@profause-web.iam.gserviceaccount.com',
    );
  });
});

describe('choosing a target', () => {
  it('treats a half-set emulator pair as an emulator run, so it refuses instead of falling through', () => {
    expect(isEmulator({ [EMULATOR_VARIABLES.firestore]: '127.0.0.1:8080' })).toBe(true);
    expect(() =>
      parseEditorialEnv({
        EDITORIAL_OPERATOR: OPERATOR,
        [EMULATOR_VARIABLES.firestore]: '127.0.0.1:8080',
      }),
    ).toThrow(/FIREBASE_STORAGE_EMULATOR_HOST not set/);
  });

  it('picks the emulator when both hosts are set', () => {
    expect(parseEditorialEnv(EMULATOR_ENV).target.kind).toBe('emulator');
  });

  it('picks the service account when no host is set', () => {
    const env = {
      EDITORIAL_OPERATOR: OPERATOR,
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(ACCOUNT),
    };
    expect(parseEditorialEnv(env).target.kind).toBe('service-account');
  });

  it('checks the operator before the target, so a missing operator is the refusal a reader sees', () => {
    expect(() => parseEditorialEnv({})).toThrow(/EDITORIAL_OPERATOR is not set/);
  });
});
