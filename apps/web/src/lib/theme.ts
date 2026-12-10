/**
 * Colour-scheme preference (P2-01).
 *
 * The single source of truth for the rendered scheme is `<meta name="color-scheme">`:
 * CSS `color-scheme` follows it (`src/styles/tokens.css`), every token is a
 * `light-dark()` pair, so nothing else has to branch on the theme.
 *
 *   - no stored value  → meta stays `light dark` → the system preference wins
 *   - `light` / `dark` → meta carries that literal → the user's choice wins
 *
 * The inline head script (`themeInitScript`) applies the stored value before the
 * first paint, which is what keeps a reload from flashing the wrong scheme; it is
 * generated here so the key, the selector and the allowed values have one owner.
 */

export type ColorScheme = 'light' | 'dark';

/** Stored key and meta selector — shared by the head script, the toggle and the tests. */
export const THEME_STORAGE_KEY = 'color-scheme';
export const COLOR_SCHEME_META_SELECTOR = 'meta[name="color-scheme"]';
/** The meta value that means "follow the system preference". */
export const SYSTEM_COLOR_SCHEME_CONTENT = 'light dark';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The only part of `Element` this module touches, so tests can stub it. */
export interface ColorSchemeMetaLike {
  setAttribute(name: string, value: string): void;
}

export interface ColorSchemeDocumentLike {
  querySelector(selector: string): ColorSchemeMetaLike | null;
}

/** Anything that is not exactly `light` or `dark` means "no choice stored". */
export function parseColorSchemePreference(value: string | null | undefined): ColorScheme | null {
  return value === 'light' || value === 'dark' ? value : null;
}

/** Meta `content` for a preference; `null` means "follow the system". */
export function colorSchemeMetaContent(preference: ColorScheme | null): string {
  return preference ?? SYSTEM_COLOR_SCHEME_CONTENT;
}

/** The scheme actually rendered for a preference and the current system setting. */
export function resolveColorScheme(
  preference: ColorScheme | null,
  systemPrefersDark: boolean,
): ColorScheme {
  if (preference !== null) {
    return preference;
  }
  return systemPrefersDark ? 'dark' : 'light';
}

/**
 * The preference a toggle click should store, given what is rendered right now.
 *
 * The target is the opposite of the *rendered* scheme, not the opposite of the
 * system setting. When that target equals the system setting the user is undoing
 * their override, so the stored value is cleared (`null`) rather than pinned —
 * otherwise the site would silently stop following the OS. A stored value that
 * the OS later happens to match is left alone; it is never re-evaluated.
 */
export function nextColorSchemePreference(
  preference: ColorScheme | null,
  systemPrefersDark: boolean,
): ColorScheme | null {
  const rendered = resolveColorScheme(preference, systemPrefersDark);
  const target: ColorScheme = rendered === 'dark' ? 'light' : 'dark';
  const system: ColorScheme = systemPrefersDark ? 'dark' : 'light';
  return target === system ? null : target;
}

/** Read the stored preference; returns `null` when storage is blocked or absent. */
export function readStoredPreference(storage: StorageLike | null | undefined): ColorScheme | null {
  try {
    return parseColorSchemePreference(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Persist a preference, clearing the key when `null` ("follow the system"). */
export function persistPreference(
  storage: StorageLike | null | undefined,
  preference: ColorScheme | null,
): void {
  try {
    if (preference === null) {
      storage?.removeItem(THEME_STORAGE_KEY);
    } else {
      storage?.setItem(THEME_STORAGE_KEY, preference);
    }
  } catch {
    // Storage can be blocked (private mode, site data settings). The scheme still
    // applies to this page; only persistence is lost.
  }
}

/** Apply a preference to the document meta and to storage. */
export function applyColorSchemePreference(
  doc: ColorSchemeDocumentLike,
  storage: StorageLike | null | undefined,
  preference: ColorScheme | null,
): void {
  doc
    .querySelector(COLOR_SCHEME_META_SELECTOR)
    ?.setAttribute('content', colorSchemeMetaContent(preference));
  persistPreference(storage, preference);
}

/**
 * The inline head script. Tiny and dependency-free on purpose: it runs before the
 * first paint, so it must not be a module and must not import anything.
 */
export function themeInitScript(): string {
  return [
    'try{',
    `var p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});`,
    'if(p==="light"||p==="dark"){',
    `document.querySelector(${JSON.stringify(COLOR_SCHEME_META_SELECTOR)})?.setAttribute("content",p);`,
    '}',
    '}catch(e){}',
  ].join('');
}
