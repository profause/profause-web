import type { NewsCategory } from './news.js';

/** News source contracts — docs/ARCHITECTURE.md §5. */

export interface NewsSource {
  id: string;
  name: string;
  feedUrl: string;
  enabled: boolean;
  categories: NewsCategory[];
  /** ISO 8601. */
  lastFetchedAt?: string | undefined;
  lastStatus?: 'ok' | 'error' | undefined;
  lastError?: string | undefined;
}
