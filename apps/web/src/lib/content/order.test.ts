import { describe, expect, it } from 'vitest';
import { compareText } from './order';

describe('compareText', () => {
  it('orders by UTF-16 code unit, so the result cannot depend on the machine', () => {
    // `localeCompare` would put `apple` before `Zebra` and could order `déjà` and
    // `deja` differently depending on LANG/LC_ALL and the ICU build, which makes a
    // listing page's order depend on who ran the build.
    expect(compareText('Zebra', 'apple')).toBe(-1);
    expect(compareText('apple', 'Zebra')).toBe(1);
    expect(compareText('deja', 'déjà')).toBe(-1);
  });

  it('reports equality for identical strings', () => {
    expect(compareText('astro', 'astro')).toBe(0);
    expect(compareText('', '')).toBe(0);
  });

  it('is a total order, so sort results are stable', () => {
    const terms = ['typescript', 'Astro', 'astro', 'content-pipeline', 'C#'];

    expect([...terms].sort(compareText)).toEqual([
      'Astro',
      'C#',
      'astro',
      'content-pipeline',
      'typescript',
    ]);
  });
});
