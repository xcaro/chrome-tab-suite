import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '@core/filters';

void test('filter state normalizes and dedupes added tokens', () => {
  const filter = createFilterState();
  filter.add('https://www.GitHub.com/foo, Actions, github.com');

  assert.deepEqual(filter.filters, ['https://www.github.com/foo', 'actions', 'github.com']);
  assert.equal(filter.hasFilters(), true);
});

void test('filter state supports remove and clear', () => {
  const filter = createFilterState(['github.com', 'actions']);
  filter.removeAt(1);
  assert.deepEqual(filter.filters, ['github.com']);
  filter.clear();
  assert.deepEqual(filter.filters, []);
});

void test('filter state filters tabs through processable URLs and domain rules', () => {
  const filter = createFilterState(['github.com', 'actions']);
  const tabs = [
    { id: 1, url: 'https://docs.github.com/actions' },
    { id: 2, url: 'https://docs.github.com/billing' },
    { id: 3, url: 'chrome://extensions' },
  ];

  assert.deepEqual(
    filter.filterTabs(tabs).map((tab) => tab.id),
    [1],
  );
});

void test('a domain and partial path find channel tabs with or without www', () => {
  const filter = createFilterState();
  filter.add('youtube.com/@');
  const tabs = [
    { id: 1, url: 'https://www.youtube.com/@OpenAI/videos' },
    { id: 2, url: 'https://youtube.com/@AnotherChannel' },
    { id: 3, url: 'https://www.youtube.com/watch?v=123&channel=@OpenAI' },
    { id: 4, url: 'https://youtube.com.example.org/@OpenAI' },
    { id: 5, url: 'https://example.org/youtube.com/@OpenAI' },
  ];

  assert.deepEqual(
    filter.filterTabs(tabs).map((tab) => tab.id),
    [1, 2],
  );
  assert.deepEqual(
    tabs.filter((tab) => filter.shouldProcess(tab.url)).map((tab) => tab.id),
    [1, 2],
  );
});

void test('an explicit URL still filters by origin and exact page path', () => {
  const filter = createFilterState();
  filter.add('https://youtube.com/@OpenAI');

  assert.equal(filter.shouldProcess('https://youtube.com/@OpenAI'), true);
  assert.equal(filter.shouldProcess('https://youtube.com/@OpenAIclips'), false);
  assert.equal(filter.shouldProcess('https://www.youtube.com/@OpenAI'), false);
});
