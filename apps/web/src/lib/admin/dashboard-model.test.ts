import { describe, expect, it } from 'vitest';
import { availableActions, hrefFor, isoDay, statusAfter, summaryLine } from './dashboard-model';

/**
 * P4-06: the dashboard's decisions, tested without a browser. The DOM wiring around these
 * is thin; the rules about which action is offered, and about what may become a link, are
 * not.
 */

describe('availableActions', () => {
  it('offers the review ladder for an undecided item', () => {
    expect(availableActions('pending_review')).toEqual(['approve', 'reject', 'edit']);
  });

  it('offers publish only once an item is approved', () => {
    expect(availableActions('approved')).toEqual(['reject', 'publish', 'edit']);
    expect(availableActions('pending_review')).not.toContain('publish');
    expect(availableActions('rejected')).not.toContain('publish');
  });

  it('offers unpublish, and no second publish, for a published item', () => {
    expect(availableActions('published')).toEqual(['unpublish', 'edit']);
    expect(availableActions('published')).not.toContain('publish');
  });

  it('lets a rejected item be approved again', () => {
    expect(availableActions('rejected')).toContain('approve');
  });
});

describe('statusAfter', () => {
  it('maps each action to the status it produces', () => {
    expect(statusAfter('approve')).toBe('approved');
    expect(statusAfter('reject')).toBe('rejected');
    expect(statusAfter('publish')).toBe('published');
    expect(statusAfter('unpublish')).toBe('approved');
    expect(statusAfter('edit')).toBeNull();
  });
});

describe('hrefFor', () => {
  it('passes http(s) through unchanged', () => {
    expect(hrefFor('https://example.test/article')).toBe('https://example.test/article');
    expect(hrefFor('HTTP://example.test/article')).toBe('HTTP://example.test/article');
  });

  it('refuses every other scheme, so nothing else can reach an href', () => {
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'ftp://example.test/x',
      '//example.test/x',
      'not a url',
    ]) {
      expect(hrefFor(url), url).toBeNull();
    }
  });
});

describe('isoDay', () => {
  it('renders the day part of an ISO 8601 timestamp', () => {
    expect(isoDay('2026-12-09T12:34:56Z')).toBe('2026-12-09');
  });

  it('leaves an unparsable value alone instead of printing "Invalid Date"', () => {
    expect(isoDay('yesterday')).toBe('yesterday');
  });
});

describe('summaryLine', () => {
  it('counts items and says nothing about invalid documents when there are none', () => {
    expect(summaryLine('pending_review', 1, 0)).toBe('1 item in pending review.');
    expect(summaryLine('published', 3, 0)).toBe('3 items in published.');
  });

  it('says when documents were rejected by the contract', () => {
    expect(summaryLine('pending_review', 2, 1)).toBe(
      '2 items in pending review. 1 document hidden: not readable as a news item.',
    );
    expect(summaryLine('pending_review', 0, 2)).toBe(
      '0 items in pending review. 2 documents hidden: not readable as a news item.',
    );
  });
});
