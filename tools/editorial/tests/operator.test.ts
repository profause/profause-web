import { describe, expect, it } from 'vitest';
import { parseOperator } from '../src/operator.js';

describe('EDITORIAL_OPERATOR', () => {
  it('reads "name <email>"', () => {
    expect(parseOperator('Ada Lovelace <ada@example.com>')).toEqual({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
    });
  });

  it('tolerates surrounding whitespace and a single-word name', () => {
    expect(parseOperator('  profause <profause@gmail.com>  ')).toEqual({
      name: 'profause',
      email: 'profause@gmail.com',
    });
  });

  it('refuses a bare address, so an event cannot be attributed to an email with no name', () => {
    expect(() => parseOperator('ada@example.com')).toThrow(
      /EDITORIAL_OPERATOR must read "name <email>"/,
    );
  });

  it('refuses a name with no address', () => {
    expect(() => parseOperator('Ada Lovelace')).toThrow(
      /EDITORIAL_OPERATOR must read "name <email>"/,
    );
  });

  it('refuses an address that is not an address, naming the field', () => {
    expect(() => parseOperator('Ada <not-an-email>')).toThrow(
      /EDITORIAL_OPERATOR is invalid: email/,
    );
  });

  it('refuses an empty name', () => {
    expect(() => parseOperator(' <ada@example.com>')).toThrow(
      /EDITORIAL_OPERATOR is invalid: name/,
    );
  });
});
