// History-API routing with clean URLs. The static server must answer unknown paths
// with index.html (404 fallback); see docs/DEPLOY.md.

import { isCatalogId, type CatalogId, type SearchSource } from './catalogs';

export type Route =
  | { name: 'home' }
  | { name: 'search'; q: string; p: number; source?: SearchSource } // no source: defaultSource()
  | { name: 'catalogs' }
  | { name: 'catalog'; id: CatalogId; key: string }
  | { name: 'code'; key: string }
  | { name: 'graph'; key: string }
  | { name: 'about' }
  | { name: 'missing'; path: string };

export function parse(loc: { pathname: string; search: string }): Route {
  const path = loc.pathname.replace(/\/+$/, '') || '/';
  const qs = new URLSearchParams(loc.search);
  if (path === '/') return { name: 'home' };
  if (path === '/search') {
    const source = qs.get('source') ?? '';
    return {
      name: 'search', q: qs.get('q') ?? '', p: Math.max(1, parseInt(qs.get('p') ?? '1', 10) || 1),
      source: source === 'all' || source === 'icd' || isCatalogId(source) ? source : undefined,
    };
  }
  if (path === '/catalogs') return { name: 'catalogs' };
  const entry = /^\/catalog\/([^/]+)\/(.+)$/.exec(path);
  if (entry && isCatalogId(entry[1])) {
    try {
      return { name: 'catalog', id: entry[1], key: decodeURIComponent(entry[2]) };
    } catch {
      return { name: 'missing', path };
    }
  }
  if (path === '/about') return { name: 'about' };
  const m = /^\/(code|graph)\/(.+)$/.exec(path);
  if (m) return { name: m[1] as 'code' | 'graph', key: decodeURIComponent(m[2]) };
  return { name: 'missing', path };
}

export const href = {
  home: () => '/',
  search: (q: string, p = 1, source?: SearchSource) =>
    `/search?q=${encodeURIComponent(q)}${p > 1 ? `&p=${p}` : ''}${source ? `&source=${source}` : ''}`,
  catalogs: () => '/catalogs',
  catalog: (id: CatalogId, key: string) => `/catalog/${id}/${encodeURIComponent(key)}`,
  code: (key: string) => `/code/${encodeURIComponent(key)}`,
  graph: (key: string) => `/graph/${encodeURIComponent(key)}`,
  about: () => '/about',
};

let handler: () => void = () => {};

export function onNavigate(fn: () => void): void {
  handler = fn;
  window.addEventListener('popstate', () => handler());
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a');
    if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return;
    e.preventDefault();
    navigate(a.pathname + a.search + a.hash);
  });
}

export function navigate(url: string, replace = false): void {
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  handler();
}
