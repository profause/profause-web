import {
  newsCategories,
  newsStatuses,
  type NewsCategory,
  type NewsItem,
  type NewsSource,
  type NewsStatus,
  type ReviewAction,
  type ReviewEvent,
} from '@profause-web/shared';
import { getFirestoreClient } from './firestore-client';
import { getStorageClient } from './storage-client';
import { uploadCover } from './uploads';
import type { AdminError } from './errors';
import type { AdminSession } from './session';
import {
  listNews,
  listReviewHistory,
  listSources,
  recordReview,
  setSourceEnabled,
  type ReviewEdits,
} from './news-repository';
import { newsListQuery } from './queries';
import { availableActions, hrefFor, isoDay, summaryLine } from './dashboard-model';

/**
 * The review dashboard's DOM layer — P4-06/P4-07.
 *
 * This module is imported dynamically and only after `session.ts` has confirmed the
 * `admin` claim, so a signed-in non-admin never loads the data layer at all; the rules
 * would deny them anyway, which is the part that matters.
 *
 * Nothing here builds markup from data: every value from Firestore goes in through
 * `textContent`, and links are only created for values the contract already limited to
 * http(s).
 */

interface DashboardState {
  status: NewsStatus;
  sourceId: string;
  category: NewsCategory | '';
  items: NewsItem[];
  invalidCount: number;
  sources: NewsSource[];
  openHistoryFor: string | null;
  history: ReviewEvent[];
  editing: { newsId: string; title: string; summary: string; category: NewsCategory; slug: string } | null;
}

const STATUS_LABELS: Record<NewsStatus, string> = {
  pending_review: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
  published: 'Published',
};

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string; attrs?: Record<string, string> } = {},
  children: readonly (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className !== undefined) {
    node.className = props.className;
  }
  if (props.text !== undefined) {
    node.textContent = props.text;
  }
  for (const [name, value] of Object.entries(props.attrs ?? {})) {
    node.setAttribute(name, value);
  }
  for (const child of children) {
    node.append(child);
  }
  return node;
}

function button(label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const node = element('button', {
    className:
      'rounded border border-slate-300 px-2 py-1 text-xs font-medium disabled:opacity-50 dark:border-slate-700',
    text: label,
    attrs: { type: 'button' },
  });
  node.disabled = disabled;
  node.addEventListener('click', onClick);
  return node;
}

/** Only http(s) links become anchors; the contract already rejects the rest. */
function safeLink(url: string, label: string): HTMLElement {
  const href = hrefFor(url);
  if (href === null) {
    return element('span', { text: label });
  }
  return element('a', {
    className: 'underline underline-offset-2',
    text: label,
    attrs: { href, rel: 'noopener noreferrer', target: '_blank' },
  });
}

export interface MountedDashboard {
  refresh: () => Promise<void>;
  destroy: () => void;
}

export function mountDashboard(session: Extract<AdminSession, { status: 'admin' }>): MountedDashboard {
  const container = document.getElementById('admin-dashboard-panel');
  if (container === null) {
    throw new Error('the admin dashboard container is missing from the page');
  }
  const panel: HTMLElement = container;

  const db = getFirestoreClient();
  const state: DashboardState = {
    status: 'pending_review',
    sourceId: '',
    category: '',
    items: [],
    invalidCount: 0,
    sources: [],
    openHistoryFor: null,
    history: [],
    editing: null,
  };

  const notice = element('p', {
    className: 'text-sm text-red-700 dark:text-red-400',
    attrs: { role: 'alert' },
  });
  notice.hidden = true;
  const body = element('div', { className: 'mt-4' });
  panel.replaceChildren();

  function showError(error: AdminError): void {
    notice.textContent = error.message;
    notice.hidden = false;
  }

  function clearError(): void {
    notice.hidden = true;
    notice.textContent = '';
  }

  async function loadSources(): Promise<void> {
    const result = await listSources(db);
    if (result.ok) {
      state.sources = result.data;
      return;
    }
    showError(result.error);
  }

  async function loadQueue(): Promise<void> {
    clearError();
    const result = await listNews(
      db,
      newsListQuery({
        status: state.status,
        sourceId: state.sourceId === '' ? undefined : state.sourceId,
        category: state.category === '' ? undefined : state.category,
      }),
    );

    if (!result.ok) {
      showError(result.error);
      state.items = [];
      state.invalidCount = 0;
      render();
      return;
    }

    state.items = result.data.items;
    state.invalidCount = result.data.invalidCount;
    render();
  }

  async function loadHistory(newsId: string): Promise<void> {
    const result = await listReviewHistory(db, newsId);
    if (!result.ok) {
      showError(result.error);
      return;
    }
    state.openHistoryFor = newsId;
    state.history = result.data;
    render();
  }

  async function review(
    item: NewsItem,
    action: ReviewAction,
    edits?: ReviewEdits,
    note?: string,
  ): Promise<void> {
    const result = await recordReview(db, {
      item,
      action,
      actor: { uid: session.user.uid, email: session.user.email ?? '' },
      ...(edits === undefined ? {} : { edits }),
      ...(note === undefined ? {} : { note }),
    });

    if (!result.ok) {
      showError(result.error);
      return;
    }

    state.editing = null;
    await loadQueue();
    if (state.openHistoryFor === item.id) {
      await loadHistory(item.id);
    }
  }

  function filterBar(): HTMLElement {
    const statusSelect = element('select', {
      className: 'rounded border border-slate-300 bg-transparent px-2 py-1 text-sm dark:border-slate-700',
      attrs: { 'aria-label': 'Filter by status' },
    });
    for (const status of newsStatuses) {
      const option = element('option', { text: STATUS_LABELS[status], attrs: { value: status } });
      option.selected = status === state.status;
      statusSelect.append(option);
    }
    statusSelect.addEventListener('change', () => {
      state.status = statusSelect.value as NewsStatus;
      void loadQueue();
    });

    const sourceSelect = element('select', {
      className: 'rounded border border-slate-300 bg-transparent px-2 py-1 text-sm dark:border-slate-700',
      attrs: { 'aria-label': 'Filter by source' },
    });
    sourceSelect.append(element('option', { text: 'All sources', attrs: { value: '' } }));
    for (const source of state.sources) {
      const option = element('option', { text: source.name, attrs: { value: source.id } });
      option.selected = source.id === state.sourceId;
      sourceSelect.append(option);
    }
    sourceSelect.addEventListener('change', () => {
      state.sourceId = sourceSelect.value;
      void loadQueue();
    });

    const categorySelect = element('select', {
      className: 'rounded border border-slate-300 bg-transparent px-2 py-1 text-sm dark:border-slate-700',
      attrs: { 'aria-label': 'Filter by category' },
    });
    categorySelect.append(element('option', { text: 'All categories', attrs: { value: '' } }));
    for (const category of newsCategories) {
      const option = element('option', { text: category, attrs: { value: category } });
      option.selected = category === state.category;
      categorySelect.append(option);
    }
    categorySelect.addEventListener('change', () => {
      state.category = categorySelect.value as NewsCategory | '';
      void loadQueue();
    });

    return element('div', { className: 'flex flex-wrap items-center gap-2' }, [
      statusSelect,
      sourceSelect,
      categorySelect,
      button('Refresh', () => void loadQueue()),
    ]);
  }

  /**
   * Cover upload (P4-05). The object path contains the news id, which is how the stored
   * object is found again: `news/covers/{newsId}/{file}`. The download URL is then written
   * to the item as `coverImage` through `recordReview`, so the public site renders the cover
   * from the Firestore snapshot instead of guessing a bucket path — the association the
   * contract asks for (`NewsItem.coverImage`, docs/ARCHITECTURE.md §5). Each upload is an
   * `edit` event in the review history, so a replaced cover is not silently lost.
   */
  function coverUpload(item: NewsItem): HTMLElement {
    const result = element('p', { className: 'text-xs text-slate-600 dark:text-slate-400' });
    const input = element('input', {
      className: 'text-xs',
      attrs: { type: 'file', accept: 'image/*', 'aria-label': 'Cover image' },
    });

    const upload = button('Upload cover', () => {
      const file = input.files?.[0];
      if (file === undefined) {
        result.textContent = 'Choose an image first.';
        return;
      }

      upload.disabled = true;
      result.replaceChildren(element('span', { text: 'Uploading…' }));
      void uploadCover(getStorageClient(), item.id, file).then(
        async (outcome) => {
          upload.disabled = false;
          if (!outcome.ok) {
            showError(outcome.error);
            result.textContent = '';
            return;
          }
          clearError();
          const link = safeLink(outcome.data.downloadUrl, outcome.data.downloadUrl);
          result.replaceChildren(element('span', { text: 'Cover uploaded, saving on the item: ' }), link);
          // Second step, and the one that matters: the object alone associates nothing.
          await review(item, 'edit', { coverImage: outcome.data.downloadUrl }, 'Cover image replaced');
        },
        () => {
          upload.disabled = false;
          result.textContent = 'The upload failed.';
        },
      );
    });

    return element('div', { className: 'mt-2' }, [
      element('span', { className: 'block text-sm', text: 'Cover image (max 5 MB, image only)' }),
      input,
      element('span', { className: 'ml-2' }, [upload]),
      result,
    ]);
  }

  function editForm(item: NewsItem): HTMLElement {
    const editing = state.editing;
    if (editing === null || editing.newsId !== item.id) {
      return element('div');
    }

    const field = (
      label: string,
      value: string,
      onChange: (next: string) => void,
      multiline = false,
    ): HTMLElement => {
      const input = multiline
        ? element('textarea', {
            className:
              'mt-1 w-full rounded border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-700',
            attrs: { rows: '3' },
          })
        : element('input', {
            className:
              'mt-1 w-full rounded border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-700',
            attrs: { type: 'text' },
          });
      input.value = value;
      input.addEventListener('input', () => onChange(input.value));
      return element('label', { className: 'block text-sm' }, [element('span', { text: label }), input]);
    };

    const categorySelect = element('select', {
      className:
        'mt-1 w-full rounded border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-700',
      attrs: { 'aria-label': 'Category' },
    });
    for (const category of newsCategories) {
      const option = element('option', { text: category, attrs: { value: category } });
      option.selected = category === editing.category;
      categorySelect.append(option);
    }
    categorySelect.addEventListener('change', () => {
      editing.category = categorySelect.value as NewsCategory;
    });

    return element('div', { className: 'mt-3 space-y-2 rounded border border-slate-200 p-3 dark:border-slate-800' }, [
      field('Title', editing.title, (next) => {
        editing.title = next;
      }),
      field(
        'Summary (shown instead of the feed description)',
        editing.summary,
        (next) => {
          editing.summary = next;
        },
        true,
      ),
      field('Slug (required to publish)', editing.slug, (next) => {
        editing.slug = next;
      }),
      element('label', { className: 'block text-sm' }, [
        element('span', { text: 'Category' }),
        categorySelect,
      ]),
      coverUpload(item),
      element('div', { className: 'flex gap-2' }, [
        button('Save edit', () => {
          void review(
            item,
            'edit',
            {
              title: editing.title,
              summary: editing.summary,
              category: editing.category,
              slug: editing.slug === '' ? undefined : editing.slug,
            },
            'Edited from the dashboard',
          );
        }),
        button('Cancel', () => {
          state.editing = null;
          render();
        }),
      ]),
    ]);
  }

  function itemRow(item: NewsItem): HTMLElement {
    const actions = element('div', { className: 'flex flex-wrap gap-1' });
    const offered = availableActions(item.status);

    const ACTION_LABELS: Record<Exclude<ReviewAction, 'edit'>, string> = {
      approve: 'Approve',
      reject: 'Reject',
      publish: 'Publish',
      unpublish: 'Unpublish',
    };

    for (const action of offered) {
      if (action === 'edit') {
        continue;
      }
      actions.append(
        button(ACTION_LABELS[action], () =>
          void review(
            item,
            action,
            undefined,
            action === 'reject' ? 'Rejected from the dashboard' : undefined,
          ),
        ),
      );
    }

    actions.append(
      button('Edit', () => {
        state.editing = {
          newsId: item.id,
          title: item.title,
          summary: item.summary ?? '',
          category: item.category,
          slug: item.slug ?? '',
        };
        render();
      }),
      button('History', () => void loadHistory(item.id)),
    );

    const history =
      state.openHistoryFor === item.id
        ? element(
            'ul',
            { className: 'mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-400' },
            state.history.map((event) =>
              element('li', {
                text: `${event.at} — ${event.action} by ${event.actorEmail}${event.note === undefined ? '' : ` — ${event.note}`}`,
              }),
            ),
          )
        : element('div');

    return element('li', { className: 'border-t border-slate-200 py-3 dark:border-slate-800' }, [
      element('div', { className: 'flex flex-wrap items-baseline gap-2' }, [
        element('span', { className: 'font-medium', text: item.title }),
        element('span', {
          className: 'text-xs uppercase tracking-wide text-slate-500',
          text: STATUS_LABELS[item.status],
        }),
      ]),
      element('div', { className: 'mt-1 text-sm text-slate-600 dark:text-slate-400' }, [
        element('span', { text: `${item.sourceName} · ${item.category} · ${isoDay(item.collectedAt)} · ` }),
        safeLink(item.originalUrl, 'source'),
        ...(item.coverImage === undefined
          ? []
          : [element('span', { text: ' · cover: ' }), safeLink(item.coverImage, 'stored cover')]),
      ]),
      element('p', {
        className: 'mt-1 text-sm text-slate-700 dark:text-slate-300',
        text: item.summary ?? item.description,
      }),
      element('div', { className: 'mt-2' }, [actions]),
      history,
      editForm(item),
    ]);
  }

  function sourcePanel(): HTMLElement {
    const rows = state.sources.map((source) =>
      element('li', { className: 'flex flex-wrap items-center gap-2 py-1 text-sm' }, [
        element('span', { className: 'font-medium', text: source.name }),
        element('span', {
          className: 'text-xs text-slate-500',
          text: `${source.enabled ? 'enabled' : 'disabled'} · ${source.lastStatus ?? 'never fetched'}${source.lastFetchedAt === undefined ? '' : ` · ${isoDay(source.lastFetchedAt)}`}`,
        }),
        element('span', {}, [
          button(source.enabled ? 'Disable' : 'Enable', () => {
            void setSourceEnabled(db, source.id, !source.enabled).then(async (result) => {
              if (!result.ok) {
                showError(result.error);
                return;
              }
              await loadSources();
              render();
            });
          }),
        ]),
      ]),
    );

    return element('section', { className: 'mt-10' }, [
      element('h2', { className: 'text-lg font-semibold', text: 'Source health' }),
      element('ul', { className: 'mt-2' }, rows),
    ]);
  }

  function render(): void {
    const summary = summaryLine(state.status, state.items.length, state.invalidCount);

    body.replaceChildren(
      filterBar(),
      element('p', { className: 'mt-3 text-sm text-slate-600 dark:text-slate-400', text: summary }),
      element(
        'ul',
        { className: 'mt-2' },
        state.items.map(itemRow),
      ),
      state.items.length === 0
        ? element('p', { className: 'mt-4 text-sm text-slate-600 dark:text-slate-400', text: 'Nothing here.' })
        : element('div'),
      sourcePanel(),
    );

    panel.replaceChildren(notice, body);
  }

  const mounted: MountedDashboard = {
    refresh: loadQueue,
    destroy: () => {
      panel.replaceChildren();
    },
  };

  render();
  void loadSources().then(render);

  return mounted;
}
