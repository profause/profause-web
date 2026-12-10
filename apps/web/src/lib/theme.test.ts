import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
  COLOR_SCHEME_META_SELECTOR,
  SYSTEM_COLOR_SCHEME_CONTENT,
  THEME_STORAGE_KEY,
  applyColorSchemePreference,
  colorSchemeMetaContent,
  nextColorSchemePreference,
  parseColorSchemePreference,
  persistPreference,
  readStoredPreference,
  resolveColorScheme,
  themeInitScript,
  type ColorScheme,
  type StorageLike,
} from './theme';

/**
 * P2-01 acceptance: the choice persists, the system preference wins on a first
 * visit, and no reload can flash the wrong scheme.
 *
 * The inline head script is executed here against a stub DOM, not grepped: a
 * script that is present but sets nothing passes a string check.
 */

function fakeStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

function fakeDocument(initialContent = SYSTEM_COLOR_SCHEME_CONTENT) {
  const meta = {
    content: initialContent,
    setAttribute(name: string, value: string) {
      if (name !== 'content') {
        throw new Error(`unexpected attribute ${name}`);
      }
      this.content = value;
    },
  };
  return {
    meta,
    querySelector: (selector: string) => (selector === COLOR_SCHEME_META_SELECTOR ? meta : null),
  };
}

/** Run the real head script; returns the meta content afterwards. */
function runInitScript(stored: string | null, options: { throwOnAccess?: boolean } = {}) {
  const doc = fakeDocument();
  const localStorage = options.throwOnAccess
    ? {
        getItem() {
          throw new Error('storage blocked');
        },
      }
    : { getItem: (key: string) => (key === THEME_STORAGE_KEY ? stored : null) };

  vm.runInNewContext(themeInitScript(), { document: doc, localStorage, window: {} });
  return doc.meta.content;
}

describe('colour-scheme preference', () => {
  it('accepts only the two literal values', () => {
    expect(parseColorSchemePreference('light')).toBe('light');
    expect(parseColorSchemePreference('dark')).toBe('dark');
    for (const value of ['', 'sepia', 'Light', ' light', 'system', null, undefined]) {
      expect(parseColorSchemePreference(value)).toBeNull();
    }
  });

  it('maps a preference onto the meta content', () => {
    expect(colorSchemeMetaContent(null)).toBe(SYSTEM_COLOR_SCHEME_CONTENT);
    expect(colorSchemeMetaContent('light')).toBe('light');
    expect(colorSchemeMetaContent('dark')).toBe('dark');
  });

  it('follows the system preference when nothing is stored', () => {
    expect(resolveColorScheme(null, true)).toBe('dark');
    expect(resolveColorScheme(null, false)).toBe('light');
  });

  it('keeps a stored preference whatever the system says', () => {
    expect(resolveColorScheme('light', true)).toBe('light');
    expect(resolveColorScheme('dark', false)).toBe('dark');
  });
});

describe('toggle behaviour', () => {
  it('stores the opposite of the rendered scheme', () => {
    // System light, no override → renders light → target dark ≠ system → store dark.
    expect(nextColorSchemePreference(null, false)).toBe('dark');
    // System dark, no override → renders dark → target light ≠ system → store light.
    expect(nextColorSchemePreference(null, true)).toBe('light');
  });

  it('clears the override when the target is the system preference (undo)', () => {
    // Dark stored while the system is light: one click renders light = system → clear.
    expect(nextColorSchemePreference('dark', false)).toBeNull();
    // Light stored while the system is dark: one click renders dark = system → clear.
    expect(nextColorSchemePreference('light', true)).toBeNull();
  });

  it('never retroactively unpins a stored value the system later matches', () => {
    // Stored dark, system dark: the site is dark, the next click is "light", which
    // is not the system setting, so the override becomes explicit light.
    expect(nextColorSchemePreference('dark', true)).toBe('light');
    // Stored light, system light: next click is "dark", stored explicitly.
    expect(nextColorSchemePreference('light', false)).toBe('dark');
  });

  it('walks the guidance scenario without ever losing the pinned scheme', () => {
    let stored: ColorScheme | null = null;
    let systemPrefersDark = false;

    stored = nextColorSchemePreference(stored, systemPrefersDark); // 1. user toggles
    expect(stored).toBe('dark');
    systemPrefersDark = true; // 2. OS turns dark
    expect(resolveColorScheme(stored, systemPrefersDark)).toBe('dark');
    systemPrefersDark = false; // 3. OS turns light again
    expect(resolveColorScheme(stored, systemPrefersDark)).toBe('dark');
    stored = nextColorSchemePreference(stored, systemPrefersDark); // 4. user toggles back
    expect(stored).toBeNull();
    expect(resolveColorScheme(stored, systemPrefersDark)).toBe('light');
  });
});

describe('storage', () => {
  it('reads and clears the stored preference', () => {
    const storage = fakeStorage({ [THEME_STORAGE_KEY]: 'dark' });
    expect(readStoredPreference(storage)).toBe('dark');

    persistPreference(storage, null);
    expect(storage.data.has(THEME_STORAGE_KEY)).toBe(false);
    expect(readStoredPreference(storage)).toBeNull();

    persistPreference(storage, 'light');
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('survives blocked storage while still applying the scheme', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readStoredPreference(throwing)).toBeNull();
    expect(() => persistPreference(throwing, 'dark')).not.toThrow();

    const doc = fakeDocument();
    applyColorSchemePreference(doc, throwing, 'dark');
    expect(doc.meta.content).toBe('dark');
  });

  it('writes the meta content for a preference', () => {
    const doc = fakeDocument();
    applyColorSchemePreference(doc, fakeStorage(), 'light');
    expect(doc.meta.content).toBe('light');
    applyColorSchemePreference(doc, fakeStorage(), null);
    expect(doc.meta.content).toBe(SYSTEM_COLOR_SCHEME_CONTENT);
  });
});

describe('inline head script', () => {
  it('applies a stored choice before the first paint', () => {
    expect(runInitScript('dark')).toBe('dark');
    expect(runInitScript('light')).toBe('light');
  });

  it('leaves the system preference alone when nothing usable is stored', () => {
    expect(runInitScript(null)).toBe(SYSTEM_COLOR_SCHEME_CONTENT);
    expect(runInitScript('sepia')).toBe(SYSTEM_COLOR_SCHEME_CONTENT);
  });

  it('does not throw when storage is blocked', () => {
    expect(runInitScript(null, { throwOnAccess: true })).toBe(SYSTEM_COLOR_SCHEME_CONTENT);
  });

  it('is derived from the shared key, not a copied literal', () => {
    const script = themeInitScript();
    expect(script).toContain(JSON.stringify(THEME_STORAGE_KEY));
    expect(script).toContain(JSON.stringify(COLOR_SCHEME_META_SELECTOR));
    // Inline and synchronous: a module or deferred script runs after the first paint.
    expect(script).not.toMatch(/import|export|type=/);
  });

  it('reports a missing meta element instead of throwing', () => {
    const run = () =>
      vm.runInNewContext(themeInitScript(), {
        document: { querySelector: () => null },
        localStorage: { getItem: () => 'dark' },
      });
    expect(run).not.toThrow();
  });
});

describe('site identity', () => {
  it('derives absolute URLs from the apex origin without doubling slashes', async () => {
    const { SITE, absoluteUrl } = await import('./site');
    expect(SITE.url).toBe('https://profause.online');
    expect(absoluteUrl('/')).toBe('https://profause.online/');
    expect(absoluteUrl('/about')).toBe('https://profause.online/about');
    expect(absoluteUrl('blog')).toBe('https://profause.online/blog');
    expect(absoluteUrl('/blog/astro')).toBe('https://profause.online/blog/astro');
  });
});

// Guard against a test that silently stops covering the theme module.
describe('module surface', () => {
  it('exports the pieces the toggle and layout depend on', () => {
    expect(vi.isMockFunction(themeInitScript)).toBe(false);
    expect(THEME_STORAGE_KEY).toBe('color-scheme');
  });
});
