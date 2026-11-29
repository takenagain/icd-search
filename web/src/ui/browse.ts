import { client } from '../client';
import { href } from '../router';
import type { BrowseEntry } from '../types';
import { h } from './h';
import { fmt } from './shell';

/** One browser panel is kept across page navigations so the open folders stay in place. */
export function browseSidebar() {
  const el = h('aside', { class: 'browse', 'aria-label': 'Browse ICD-11' });
  const narrow = window.matchMedia('(max-width: 860px)');
  const listeners = new AbortController();
  let desktopOpen = true;
  let mobileOpen = false;
  let scrollTop = 0;
  const filter = h('input', {
    class: 'browse-filter', type: 'search', 'aria-label': 'Filter by title or code',
    placeholder: 'Filter by title or code', autocomplete: 'off', maxlength: '120',
  });
  const folders = h('input', { type: 'checkbox' });
  const tree = h('ul', { class: 'browse-list browse-tree', 'aria-label': 'Chapters' });
  const matches = h('ul', { class: 'browse-list browse-matches', 'aria-label': 'Filter results', hidden: true });
  const scroll = h('div', { class: 'browse-scroll' }, tree, matches);
  const status = h('p', { class: 'browse-status', role: 'status' }, 'Loading chapters…');
  const toggle = h(
    'button',
    { class: 'browse-toggle', type: 'button', 'aria-controls': 'browse-body' },
    h('span', { class: 'browse-toggle-label' }, 'Browse ICD-11'),
    h('span', { class: 'browse-chevron', 'aria-hidden': 'true' }),
  );
  const body = h('div', { id: 'browse-body', class: 'browse-body' },
    h('div', { class: 'browse-controls' }, filter, h('label', { class: 'browse-folders' }, folders, 'Folders only')),
    status,
    scroll,
  );
  el.append(toggle, body, resizeHandle(el, listeners.signal));

  function rememberScroll() {
    if (el.isConnected && !body.hidden) scrollTop = scroll.scrollTop;
  }

  function restoreScroll() {
    if (el.isConnected && !body.hidden) scroll.scrollTop = scrollTop;
  }

  function drawDisclosure() {
    const open = narrow.matches ? mobileOpen : desktopOpen;
    const label = narrow.matches ? 'Browse ICD-11' : open ? 'Browse ICD-11 (collapse sidebar)' : 'Expand ICD-11 sidebar';
    if (!open) rememberScroll();
    body.hidden = !open;
    el.toggleAttribute('data-collapsed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    if (open) restoreScroll();
  }

  toggle.addEventListener('click', () => {
    if (narrow.matches) mobileOpen = !mobileOpen;
    else desktopOpen = !desktopOpen;
    drawDisclosure();
  });
  narrow.addEventListener('change', drawDisclosure, { signal: listeners.signal });
  drawDisclosure();

  let rootStatus = 'Loading chapters…';
  let currentPath: string | null = null;
  let branchId = 0;
  let filterSeq = 0;
  let filterTimer = 0;

  function entryLink(entry: BrowseEntry): HTMLAnchorElement {
    const path = href.code(entry.key);
    return h('a', { class: 'browse-entry', href: path, 'aria-current': path === currentPath ? 'page' : null },
      h('span', { class: 'browse-label' }, entry.code ? h('span', { class: 'browse-code' }, entry.code) : null, entry.code ? ' ' : null, entry.title),
    );
  }

  function treeRow(entry: BrowseEntry): HTMLLIElement {
    const link = entryLink(entry);
    if (!entry.hasChildren) {
      return h('li', { class: 'browse-leaf' }, h('div', { class: 'browse-row' }, h('span', { 'aria-hidden': 'true' }), link));
    }

    const children = h('ul', { class: 'browse-list browse-children', id: `browse-branch-${++branchId}`, hidden: true });
    const disclosure = h('button', {
      class: 'browse-disclosure', type: 'button', 'aria-label': `Expand ${entry.title}`,
      'aria-expanded': 'false', 'aria-controls': children.id,
    }, h('span', { class: 'browse-chevron', 'aria-hidden': 'true' }));
    let loaded = false;
    let loading = false;
    disclosure.addEventListener('click', async () => {
      const open = children.hidden;
      children.hidden = !open;
      disclosure.setAttribute('aria-expanded', String(open));
      disclosure.setAttribute('aria-label', `${open ? 'Collapse' : 'Expand'} ${entry.title}`);
      if (!open || loaded || loading) return;
      loading = true;
      children.setAttribute('aria-busy', 'true');
      children.replaceChildren(h('li', { class: 'browse-caption' }, 'Loading…'));
      try {
        const entries = await client.browseChildren(entry.key);
        children.replaceChildren(...entries.map(treeRow));
        loaded = true;
      } catch {
        children.replaceChildren(h('li', { class: 'browse-caption' }, 'Could not open this folder. Close it and try again.'));
      } finally {
        loading = false;
        children.removeAttribute('aria-busy');
      }
    });
    return h('li', null, h('div', { class: 'browse-row' }, disclosure, link), children);
  }

  function updateFilter() {
    const query = filter.value.trim();
    const foldersOnly = folders.checked;
    const seq = ++filterSeq;
    window.clearTimeout(filterTimer);
    el.classList.toggle('folders-only', foldersOnly);
    tree.hidden = Boolean(query);
    matches.hidden = !query;
    matches.replaceChildren();
    scrollTop = 0;
    scroll.scrollTop = 0;
    status.textContent = query ? 'Filtering…' : rootStatus;
    if (!query) return;

    filterTimer = window.setTimeout(async () => {
      try {
        const { items, total } = await client.filterBrowse(query, foldersOnly);
        if (seq !== filterSeq) return;
        status.textContent = total === 0 ? 'No matching entries' : total > items.length
          ? `Showing ${fmt(items.length)} of ${fmt(total)} matches`
          : `${fmt(total)} ${total === 1 ? 'match' : 'matches'}`;
        matches.replaceChildren(...items.map((entry) => h('li', null, entryLink(entry),
          entry.chapter ? h('p', { class: 'browse-caption' }, entry.chapter) : null,
        )));
      } catch {
        if (seq === filterSeq) status.textContent = 'Could not filter the entries. Try again.';
      }
    }, 100);
  }

  filter.addEventListener('input', updateFilter);
  folders.addEventListener('change', updateFilter);
  void client.browseChildren().then((entries) => {
    tree.replaceChildren(...entries.map(treeRow));
    rootStatus = `${fmt(entries.length)} chapters`;
  }).catch(() => {
    rootStatus = 'Could not open the chapter list.';
  }).finally(() => {
    if (!tree.hidden) status.textContent = rootStatus;
  });

  return {
    el,
    rememberScroll,
    restoreScroll,
    dispose: () => listeners.abort(),
    select(key?: string) {
      currentPath = key === undefined ? null : href.code(key);
      if (key !== undefined && narrow.matches) {
        mobileOpen = false;
        drawDisclosure();
      }
      for (const link of el.querySelectorAll('a')) {
        if (link.getAttribute('href') === currentPath) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    },
  };
}

function resizeHandle(panel: HTMLElement, signal: AbortSignal) {
  const minWidth = 220;
  const maxWidth = () => Math.max(minWidth, Math.min(520, Math.floor(window.innerWidth * 0.45)));
  const clamp = (width: number) => Math.max(minWidth, Math.min(maxWidth(), width));
  let width = 288;
  let drag: { id: number; x: number; width: number } | undefined;
  const handle = h('div', {
    class: 'browse-resize', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical',
    'aria-label': 'Resize ICD-11 sidebar', 'aria-controls': 'browse-body', 'aria-valuemin': String(minWidth),
  });

  function drawWidth() {
    const current = clamp(width);
    panel.style.setProperty('--browse-width', `${current}px`);
    handle.setAttribute('aria-valuemax', String(maxWidth()));
    handle.setAttribute('aria-valuenow', String(current));
    handle.setAttribute('aria-valuetext', `${current} pixels`);
  }

  function resize(next: number) {
    width = clamp(next);
    drawWidth();
  }

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, width: clamp(width) };
    handle.setPointerCapture(event.pointerId);
    handle.setAttribute('data-dragging', '');
    handle.focus({ preventScroll: true });
    event.preventDefault();
  });
  handle.addEventListener('pointermove', (event) => {
    if (drag?.id === event.pointerId) resize(drag.width + Math.round(event.clientX - drag.x));
  });
  handle.addEventListener('lostpointercapture', () => {
    drag = undefined;
    handle.removeAttribute('data-dragging');
  });
  handle.addEventListener('keydown', (event) => {
    const current = clamp(width);
    switch (event.key) {
      case 'ArrowLeft': resize(current - 16); break;
      case 'ArrowRight': resize(current + 16); break;
      case 'Home': resize(minWidth); break;
      case 'End': resize(maxWidth()); break;
      default: return;
    }
    event.preventDefault();
  });
  window.addEventListener('resize', drawWidth, { signal });
  drawWidth();
  return handle;
}
