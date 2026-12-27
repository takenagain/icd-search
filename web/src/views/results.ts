import { h, marked } from '../ui/h';
import { client } from '../client';
import { footer, page, topBar, fmt } from '../ui/shell';
import { href } from '../router';
import { attachPreview } from '../ui/preview';
import { state } from '../state';
import { catalogs, defaultSource, isCatalogId, type SearchSource } from '../catalogs';
import type { Hit, SearchResponse } from '../types';

const sourceName = (id: SearchSource) => id === 'all' ? 'All' : id === 'icd' ? 'ICD-11' : catalogs[id].name;

export async function resultsView(q: string, p: number, requested?: SearchSource): Promise<{ el: HTMLElement; title: string }> {
  const t0 = performance.now();
  const installed = await client.catalogVersions();
  const source = requested ?? defaultSource(installed);
  const ids = installed.map((item) => item.id);
  const groups: Exclude<SearchSource, 'all'>[] = source === 'all'
    ? ['icd', ...ids]
    : [source];
  // Existing unscoped links with a page number still page through ICD-11.
  const combined = groups.length > 1 && p === 1;
  const active = combined ? groups : groups.slice(0, 1);
  const results = q.trim() ? await Promise.all(active.map(async (id) => ({
    id,
    response: id === 'icd'
      ? await client.search(q, p, combined ? 4 : 10)
      : await client.catalogSearch(id, q, p, combined ? 4 : 10),
  }))) : [];
  const secs = ((performance.now() - t0) / 1000).toFixed(2);
  const total = results.reduce((count, item) => count + (item.response?.total ?? 0), 0);

  let body: HTMLElement;
  if (isCatalogId(source) && !ids.includes(source)) {
    body = h('p', { class: 'none' }, `${sourceName(source)} is available from `, h('a', { href: href.catalogs() }, 'Reference catalogs'), '.');
  } else if (!q.trim()) {
    body = h('p', { class: 'none' }, 'Type something to search.');
  } else if (total === 0) {
    body = h('div', { class: 'none' },
      h('p', null, 'No results for ', h('strong', null, q), '.'),
      h('ul', null, h('li', null, 'Check the spelling, or try fewer words.'), h('li', null, 'You can also search by code.')),
    );
  } else {
    body = h('div', null,
      h('p', { class: 'stats', 'aria-live': 'polite' }, `${fmt(total)} result${total === 1 ? '' : 's'} (${secs} seconds)`),
      results.flatMap(({ id, response: r }) => {
        if (!r?.total) return [];
        const label = sourceName(id);
        return h('section', { class: 'result-group', 'aria-label': `${label} results` },
          combined ? h('h2', null, label, ' ', h('span', { class: 'count' }, fmt(r.total))) : null,
          !combined && r.fuzzy.length
            ? h('p', { class: 'fuzzy' }, `No exact match for ${r.fuzzy.map((f) => `“${f}”`).join(', ')}: showing similar spellings.`)
            : null,
          h('div', { class: 'results' }, r.hits.map((hit) => result(hit, id))),
          combined
            ? r.total > r.hits.length ? h('p', null, h('a', { href: href.search(q, 1, id) }, `View all ${label} results`)) : null
            : pager(r, source === 'icd' ? requested : id),
        );
      }),
    );
  }

  const filters: SearchSource[] = ['all', 'icd', ...ids];
  const nav = ids.length || isCatalogId(source) ? h('nav', { class: 'catalog-filters', 'aria-label': 'Search catalog' },
    filters.map((id) => h('a', {
      href: href.search(q, 1, id),
      'aria-current': id === source ? 'page' : undefined,
    }, sourceName(id))),
  ) : null;
  const el = page('results-page', topBar(q, requested), h('main', { id: 'main', class: 'res-main' },
    h('h1', { class: 'sr-only', tabindex: '-1' }, q ? `Results for ${q}` : 'Search'), nav, body), footer(state.manifest));
  return { el, title: q ? `${q} - Icdex` : 'Icdex' };
}

function result(hit: Hit, source: Exclude<SearchSource, 'all'>): HTMLElement {
  const url = (key: string) => source === 'icd' ? href.code(key) : href.catalog(source, key);
  const title = h('a', { href: url(hit.key) }, hit.title);
  if (source === 'icd') attachPreview(title, hit.key);
  const crumbs = hit.crumbs.map((c) => h('a', { href: url(c.key) }, c.kind === 'chapter' && c.code ? `${c.code} ${c.title}` : c.title));
  const chipText = hit.code || (hit.kind === 'chapter' ? 'Chapter' : hit.kind === 'block' ? 'Block' : 'Group');
  return h(
    'article',
    { class: 'result', 'data-key': hit.key },
    h('h3', null, title),
    h(
      'div',
      { class: 'url' },
      hit.code || hit.kind !== 'category' ? h('span', { class: hit.code ? 'chip' : 'chip alt' }, chipText) : null,
      crumbs.length ? crumbs.flatMap((c, i) => (i ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, ' › '), c] : [c])) : null,
    ),
    hit.snippet ? h('p', { class: 'snip' }, h('span', { class: 'lbl' }, hit.snippet.label), ' ', marked(hit.snippet.parts)) : null,
  );
}

/** Playful pagination: Icd + one "e" per page + x, with the page numbers underneath. */
function pager(r: SearchResponse, source?: SearchSource): HTMLElement | string {
  if (r.pages <= 1) return '';
  const first = Math.max(1, Math.min(r.page - 4, r.pages - 9));
  const last = Math.min(r.pages, first + 9);
  const link = (p: number) => href.search(r.query, p, source);
  const items: HTMLElement[] = [h('li', { class: 'cap', 'aria-hidden': 'true' }, 'Icd')];
  for (let p = first; p <= last; p++) {
    const glyph = [h('span', { class: `e e${(p - first) % 5}` }, 'e'), h('span', { class: 'n' }, String(p))];
    items.push(
      p === r.page
        ? h('li', null, h('span', { class: 'pg cur', 'aria-current': 'page', 'aria-label': `Page ${p}, current page` }, glyph))
        : h('li', null, h('a', { class: 'pg', href: link(p), 'aria-label': `Page ${p}` }, glyph)),
    );
  }
  items.push(h('li', { class: 'cap', 'aria-hidden': 'true' }, 'x'));
  return h(
    'nav',
    { class: 'pager', 'aria-label': 'Pagination' },
    r.page > 1 ? h('a', { class: 'pn', href: link(r.page - 1), rel: 'prev' }, '‹ Previous') : h('span', { class: 'pn off' }, ''),
    h('ol', null, items),
    r.page < r.pages ? h('a', { class: 'pn', href: link(r.page + 1), rel: 'next' }, 'Next ›') : h('span', { class: 'pn off' }, ''),
  );
}
